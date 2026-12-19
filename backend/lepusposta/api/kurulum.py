"""İlk kurulum sihirbazı: veritabanında firma yokken bir kez çalışır.

Güvenlik: kurulum, sunucu açılırken günlüğe yazılan tek kullanımlık kodla yapılır
(ya da LEPUSPOSTA_KURULUM_KODU ortam değişkeniyle). Böylece kurulumu bitmemiş
bir sunucuyu internetten başkası ele geçiremez."""
import hmac
import logging
import os
import secrets
import socket
import ssl
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from .. import ayar, db
from ..posta import istemci
from . import giris as giris_api

r = APIRouter(prefix="/api/kurulum", tags=["kurulum"])
log = logging.getLogger("lepusposta.kurulum")
KOD_DOSYA = "kurulum.kod"


def kurulu() -> bool:
    return bool(db.tek("SELECT 1 AS v FROM firmalar LIMIT 1"))


def kod() -> str:
    """Kurulum kodu: ortamdan ya da VERI'deki dosyadan; yoksa üretilir."""
    if v := os.environ.get("LEPUSPOSTA_KURULUM_KODU", "").strip():
        return v
    yol = ayar.VERI / KOD_DOSYA
    if not yol.exists():
        ayar.VERI.mkdir(parents=True, exist_ok=True)
        yol.write_text("-".join(secrets.token_hex(2).upper() for _ in range(3)))
        yol.chmod(0o600)
    return yol.read_text().strip()


def acilista_duyur():
    """Uygulama açılırken: kurulum yapılmamışsa kodu günlüğe yaz."""
    if kurulu():
        (ayar.VERI / KOD_DOSYA).unlink(missing_ok=True)
        return
    k = kod()
    satir = "=" * 64
    log.warning("\n%s\n LepusPosta is not set up yet. Open it in your browser and enter\n setup code: %s\n%s", satir,
                "(LEPUSPOSTA_KURULUM_KODU)" if os.environ.get("LEPUSPOSTA_KURULUM_KODU") else k, satir)


def _kod_denetle(verilen: str):
    if kurulu():
        raise HTTPException(409, "LepusPosta zaten kurulu.")
    if not hmac.compare_digest(verilen.strip().upper().encode(), kod().upper().encode()):
        raise HTTPException(403, "Kurulum kodu yanlış. Kod, sunucu açılırken günlüğe yazılır.")


@r.get("")
def durum():
    return {"kurulu": kurulu()}


# ---------------------------------------------------------------- sunucu bulma
def _dene(host: str, port: int) -> dict | None:
    """Bağlanabiliyor mu; sertifika adı eşleşiyor mu."""
    try:
        with socket.create_connection((host, port), timeout=4) as s:
            if port in (993, 465):
                for ad_denetimi in (True, False):
                    ctx = ssl.create_default_context()
                    ctx.check_hostname = ad_denetimi
                    try:
                        with socket.create_connection((host, port), timeout=4) as s2, ctx.wrap_socket(s2, server_hostname=host):
                            return {"host": host, "port": port, "ad_denetimi": ad_denetimi}
                    except ssl.SSLCertVerificationError:
                        continue
                return None
            s.settimeout(4)
            return {"host": host, "port": port, "ad_denetimi": True}
    except OSError:
        return None


def _mx(alan: str) -> list[str]:
    try:
        import dns.resolver  # isteğe bağlı
        return [str(x.exchange).rstrip(".") for x in sorted(dns.resolver.resolve(alan, "MX"), key=lambda x: x.preference)]
    except Exception:
        return []


def sunucu_bul(alan: str) -> dict:
    adaylar = list(dict.fromkeys([f"mail.{alan}", f"imap.{alan}", alan, *_mx(alan)]))
    smtp_adaylar = list(dict.fromkeys([f"mail.{alan}", f"smtp.{alan}", alan, *_mx(alan)]))
    isler = [(h, p) for h in adaylar for p in (993,)] + [(h, p) for h in smtp_adaylar for p in (465, 587)]
    with ThreadPoolExecutor(8) as ex:
        sonuc = dict(zip(isler, ex.map(lambda x: _dene(*x), isler)))
    imap = next((sonuc[(h, 993)] for h in adaylar if sonuc[(h, 993)]), None)
    smtp = next((sonuc[(h, p)] for h in smtp_adaylar for p in (465, 587) if sonuc[(h, p)]), None)
    return {"alan": alan, "imap": imap, "smtp": smtp}


class BulGiris(BaseModel):
    kod: str
    alan: str = Field(min_length=3, max_length=253, pattern=r"^[a-z0-9.-]+\.[a-z]{2,}$")


@r.post("/bul")
def bul(v: BulGiris):
    _kod_denetle(v.kod)
    return sunucu_bul(v.alan.lower())


# ---------------------------------------------------------------- kurulum
class AlanGiris(BaseModel):
    alan: str = Field(min_length=3, max_length=253, pattern=r"^[a-z0-9.-]+\.[a-z]{2,}$")
    imap_host: str = Field(min_length=3, max_length=253)
    imap_port: int = Field(993, ge=1, le=65535)
    smtp_host: str = Field(min_length=3, max_length=253)
    smtp_port: int = Field(465, ge=1, le=65535)
    ad_denetimi: bool = True


class KurulumGiris(BaseModel):
    kod: str
    firma: str = Field(min_length=1, max_length=200)
    alanlar: list[AlanGiris] = Field(min_length=1, max_length=50)
    email: str = Field(min_length=3, max_length=320)
    sifre: str = Field(min_length=1, max_length=1000)


@r.post("")
def kur(v: KurulumGiris, request: Request, response: Response):
    _kod_denetle(v.kod)
    email = v.email.strip().lower()
    alanlar = {a.alan.lower(): a for a in v.alanlar}
    aa = alanlar.get(email.rsplit("@", 1)[-1])
    if not aa:
        raise HTTPException(400, "Yöneticinin e-posta adresi eklenen alan adlarından birinde olmalı.")
    # Yöneticinin posta şifresiyle IMAP girişi: sunucu ayarları doğru mu
    try:
        with istemci.imap({"email": email, "kullanici": email, "sifre": v.sifre, "imap_host": aa.imap_host,
                           "imap_port": aa.imap_port, "ad_denetimi": aa.ad_denetimi}):
            pass
    except istemci.PostaHatasi as e:
        raise HTTPException(400, f"Posta sunucusuna giriş yapılamadı: {e}")
    with db.baglanti() as c:
        c.execute("SELECT pg_advisory_xact_lock(724201)")
        if c.execute("SELECT 1 FROM firmalar").fetchone():
            raise HTTPException(409, "LepusPosta zaten kurulu.")
        fid = c.execute("INSERT INTO firmalar (ad) VALUES (%s) RETURNING id", (v.firma.strip(),)).fetchone()["id"]
        for a in alanlar.values():
            c.execute("INSERT INTO alan_adlari (firma_id, alan, imap_host, imap_port, smtp_host, smtp_port, ad_denetimi) "
                      "VALUES (%s,%s,%s,%s,%s,%s,%s)", (fid, a.alan.lower(), a.imap_host.strip(), a.imap_port,
                                                        a.smtp_host.strip(), a.smtp_port, a.ad_denetimi))
        ad = email.split("@")[0].replace(".", " ").title()
        c.execute("INSERT INTO kullanicilar (firma_id, email, ad, rol) VALUES (%s,%s,%s,'yonetici')", (fid, email, ad))
    (ayar.VERI / KOD_DOSYA).unlink(missing_ok=True)
    log.info("Kurulum tamamlandı: %s, yönetici %s", v.firma, email)
    return giris_api.giris(giris_api.GirisIstek(email=email, sifre=v.sifre, hatirla=True), request, response)
