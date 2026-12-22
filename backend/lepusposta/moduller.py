"""Ek modüller: ana koddan ayrı kurulan, lisans anahtarıyla açılan paketler.

Ana kod hiçbir ek modülün adını bilmez. Kurulum:
  1) Modül klasörü modül dizinine kopyalanır (varsayılan VERI/moduller, ör. Docker'da /data/moduller;
     LEPUSPOSTA_MODUL_DIZINI ile değişir). Klasörde modul.json {"paket": "python_paketi"} ve paketin kendisi durur.
     Ya da modül aynı Python ortamına kurulur ve "lepusposta.moduller" giriş noktasını (entry point) bildirir.
  2) Uygulama yeniden başlatılır; modül Yönetim › Ek modüller'de "kurulu, kapalı" görünür.
  3) Yönetici lisans anahtarını girer; anahtar doğrulanınca modülün göçleri uygulanır ve modül açılır.

Bir modül paketi MODUL adında bir Modul nesnesi verir. Modül kapalıyken API uçları 404 döner,
işçi görevi çalışmaz, menüde görünmez."""
from __future__ import annotations

import base64
import importlib
import json
import logging
import re
import sys
import time
from dataclasses import dataclass, field
from datetime import date
from importlib.metadata import entry_points
from pathlib import Path
from typing import Callable

from fastapi import APIRouter, Depends, FastAPI, HTTPException

from . import ayar, db

log = logging.getLogger("moduller")
GIRIS_NOKTASI = "lepusposta.moduller"
AD_RE = re.compile(r"^[a-z][a-z0-9-]{1,30}$")
ON_EK = "LPL1"

# Lepus Teknoloji lisans imza anahtarlarının açık kısmı (Ed25519, 32 bayt, base64).
# Boşken hiçbir lisans doğrulanmaz, yani ücretli modül açılamaz. Anahtar çifti modül
# deposundaki araçla üretilir; gizli anahtar bu depoya hiç girmez.
LISANS_ACIK_ANAHTARLARI: list[str] = ["FDEpcWpJRYEMxhDCg+GeWES0Vy4WmgvWJAyLezwlVYg="]


@dataclass
class Modul:
    ad: str                                     # küçük harf, ör. "crm"; API yolu /api/m/<ad>
    baslik: str                                 # menüde ve yönetimde görünen ad
    surum: str = "1.0.0"
    aciklama: str = ""
    router: APIRouter | None = None             # /api/m/<ad> altında; modül kapalıyken 404
    gocler: Path | None = None                  # numaralı .sql dosyaları; ana göçlerden ayrı izlenir
    isci: Callable[[], int | None] | None = None  # işçinin her turunda (yaklaşık dakikada bir) çağrılır
    on_yuz: Path | None = None                  # index.js içeren klasör (ES modülü, export default function bagla(el, baglam))
    menu: list[dict] = field(default_factory=list)  # [{"baslik": "...", "yol": "/m/<ad>", "simge": "🎫"}]
    # Oturum istemeyen sayfalar (ör. müşterinin talep takip sayfası): /<acik_onek>/... altında; modül kapalıyken 404.
    # Güvenliği (tahmin edilemez bağlantı, hız sınırı, başlıklar) modül sağlar.
    acik_router: APIRouter | None = None
    acik_onek: str = ""
    lisans_gerekli: bool = True
    kaynak: str = ""                            # nereden yüklendi (bilgi için)


_kesfedilen: dict[str, Modul] | None = None
_hatalar: dict[str, str] = {}
_onbellek: dict[str, tuple[float, bool]] = {}
ONBELLEK_SN = 30


def modul_dizini() -> Path:
    return Path(ayar.MODUL_DIZINI) if ayar.MODUL_DIZINI else ayar.VERI / "moduller"


def _ekle(m, kaynak: str, bulunan: dict[str, Modul]):
    if not isinstance(m, Modul) or not AD_RE.match(m.ad or ""):
        _hatalar[kaynak] = "MODUL nesnesi geçersiz (ad küçük harf olmalı)"
        return
    if m.ad in bulunan:
        _hatalar[kaynak] = f"'{m.ad}' adlı modül iki kez kurulu; ilki kullanılıyor"
        return
    m.kaynak = kaynak
    bulunan[m.ad] = m


def kesfet(yenile: bool = False) -> dict[str, Modul]:
    """Kurulu modülleri bulur (lisansa bakmaz). Hatalı modül uygulamayı düşürmez, Yönetim'de hata olarak görünür."""
    global _kesfedilen
    if _kesfedilen is not None and not yenile:
        return _kesfedilen
    bulunan: dict[str, Modul] = {}
    _hatalar.clear()
    dizin = modul_dizini()
    if dizin.is_dir():
        for klasor in sorted(p for p in dizin.iterdir() if p.is_dir()):
            tanim = klasor / "modul.json"
            if not tanim.is_file():
                continue
            try:
                paket = json.loads(tanim.read_text(encoding="utf-8"))["paket"]
                if str(klasor) not in sys.path:
                    sys.path.insert(0, str(klasor))
                _ekle(importlib.import_module(paket).MODUL, str(klasor), bulunan)
            except Exception as e:
                log.exception("Modül yüklenemedi: %s", klasor)
                _hatalar[str(klasor)] = f"{type(e).__name__}: {e}"
    for ep in entry_points(group=GIRIS_NOKTASI):
        try:
            _ekle(ep.load(), f"paket:{ep.value}", bulunan)
        except Exception as e:
            log.exception("Modül yüklenemedi: %s", ep.value)
            _hatalar[f"paket:{ep.value}"] = f"{type(e).__name__}: {e}"
    _kesfedilen = bulunan
    return bulunan


# ---------------------------------------------------------------- lisans
def _b64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


def lisans_coz(anahtar: str, modul_ad: str, alanlar: list[str] | None = None, bugun: date | None = None) -> dict:
    """Lisansı doğrular, içeriğini döndürür; geçersizse ValueError (Türkçe mesaj).
    Biçim: LPL1.<base64url JSON>.<base64url Ed25519 imza>. JSON: modul, musteri, bitis (YYYY-AA-GG ya da yok),
    alanlar (yoksa her alan adında geçerli), no."""
    from cryptography.exceptions import InvalidSignature
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

    parcalar = (anahtar or "").strip().split(".")
    if len(parcalar) != 3 or parcalar[0] != ON_EK:
        raise ValueError("Lisans anahtarı biçimi tanınmadı.")
    try:
        icerik, imza = _b64(parcalar[1]), _b64(parcalar[2])
        bilgi = json.loads(icerik)
    except Exception:
        raise ValueError("Lisans anahtarı bozuk.") from None
    if not LISANS_ACIK_ANAHTARLARI:
        raise ValueError("Bu kurulumda lisans doğrulama anahtarı tanımlı değil.")
    for acik in LISANS_ACIK_ANAHTARLARI:
        try:
            Ed25519PublicKey.from_public_bytes(base64.b64decode(acik)).verify(imza, (parcalar[0] + "." + parcalar[1]).encode())
            break
        except (InvalidSignature, ValueError):
            continue
    else:
        raise ValueError("Lisans anahtarı doğrulanamadı.")
    if bilgi.get("modul") != modul_ad:
        raise ValueError("Bu lisans başka bir modül için.")
    if bilgi.get("bitis") and date.fromisoformat(bilgi["bitis"]) < (bugun or date.today()):
        raise ValueError(f"Lisansın süresi {bilgi['bitis']} tarihinde doldu.")
    if bilgi.get("alanlar"):
        izinli = {a.lower() for a in bilgi["alanlar"]}
        if alanlar is not None and not izinli & {a.lower() for a in alanlar}:
            raise ValueError("Lisans bu kurulumun alan adları için verilmemiş.")
    return bilgi


def _alanlar() -> list[str]:
    return [r["alan"] for r in db.sorgu("SELECT alan FROM alan_adlari")]


def etkin_mi(ad: str) -> bool:
    """Modül kurulu, açık ve lisansı geçerli mi (30 sn önbellekli)."""
    an = time.time()
    if ad in _onbellek and an - _onbellek[ad][0] < ONBELLEK_SN:
        return _onbellek[ad][1]
    m = kesfet().get(ad)
    sonuc = False
    if m:
        r = db.tek("SELECT etkin, lisans FROM moduller WHERE ad=%s", (ad,))
        if r and r["etkin"]:
            if not m.lisans_gerekli:
                sonuc = True
            else:
                try:
                    lisans_coz(r["lisans"], ad, _alanlar())
                    sonuc = True
                except ValueError as e:
                    log.warning("Modül %s: %s", ad, e)
    _onbellek[ad] = (an, sonuc)
    return sonuc


def onbellek_temizle():
    _onbellek.clear()


def etkinler() -> list[Modul]:
    return [m for ad, m in kesfet().items() if etkin_mi(ad)]


# ---------------------------------------------------------------- göç, uygulama, işçi
def goc_uygula(m: Modul) -> list[str]:
    if not m.gocler:
        return []
    return db.goc(m.gocler, onek=f"modul:{m.ad}/")


def acilista_goc():
    """Açık modüllerin yeni göçleri (modül güncellenmiş olabilir)."""
    for m in etkinler():
        try:
            goc_uygula(m)
        except Exception:
            log.exception("Modül göçü başarısız: %s", m.ad)


def _bekci(ad: str):
    def bagimlilik():
        if not etkin_mi(ad):
            raise HTTPException(404, "Bu modül açık değil")
    return bagimlilik


# Ana uygulamanın ve ön yüzün kendi yolları; modülün açık sayfaları bunları gölgeleyemez
AYRILMIS_ONEK = {"api", "assets", "m", "posta", "yaz", "takvim", "yapilacaklar", "adres-defteri", "kurallar", "ajanlar",
                 "profil", "yonetim", "giris", "kurulum"}


def baglan(app: FastAPI):
    """Kurulu her modülün uçlarını bağlar; uçlar modül açık değilse 404 döner (yeniden başlatmadan açılıp kapanır)."""
    kullanilan: set[str] = set()
    for m in kesfet().values():
        if m.router is not None:
            app.include_router(m.router, prefix=f"/api/m/{m.ad}", dependencies=[Depends(_bekci(m.ad))])
        if m.acik_router is not None:
            onek = m.acik_onek
            if not AD_RE.match(onek or "") or onek in AYRILMIS_ONEK or onek in kullanilan:
                log.warning("Modül %s: açık sayfa öneki kullanılamaz (%r)", m.ad, onek)
                continue
            kullanilan.add(onek)
            app.include_router(m.acik_router, prefix=f"/{onek}", dependencies=[Depends(_bekci(m.ad))], include_in_schema=False)


def isci_turu() -> int:
    n = 0
    for m in etkinler():
        if not m.isci:
            continue
        try:
            n += m.isci() or 0
        except Exception:
            log.exception("Modül işçi görevi: %s", m.ad)
    return n
