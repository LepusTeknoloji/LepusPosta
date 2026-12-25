"""Giriş: firmanın e-posta adresi + e-posta şifresi; şifre posta sunucusunda (IMAP) doğrulanır."""
import time
from collections import defaultdict, deque

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel

from .. import db, depo, guvenlik
from ..posta import istemci
from .oturum import CEREZ, ben, cerez_yaz

r = APIRouter(prefix="/api", tags=["giriş"])

_denemeler: dict[str, deque] = defaultdict(deque)
DENEME_SINIRI, DENEME_SURESI = 8, 600


def _sinir(anahtar: str):
    q, an = _denemeler[anahtar], time.time()
    while q and an - q[0] > DENEME_SURESI:
        q.popleft()
    if len(q) >= DENEME_SINIRI:
        raise HTTPException(429, "Çok fazla başarısız deneme; 10 dakika sonra yeniden deneyin.")


class GirisIstek(BaseModel):
    email: str
    sifre: str
    hatirla: bool = True


def kullanici_ozet(k: dict) -> dict:
    return {"id": k["id"], "email": k["email"], "ad": k["ad"], "unvan": k["unvan"], "telefon": k["telefon"],
            "imza": k["imza"], "rol": k["rol"], "firma": k["firma_ad"], "rehberde_goster": k["rehberde_goster"],
            "onay_epostasi": k.get("onay_epostasi", True), "dil": k.get("dil")}


@r.post("/giris")
def giris(g: GirisIstek, request: Request, response: Response):
    k = dogrula(g.email, g.sifre, request)
    cerez_yaz(response, k["id"], k["oturum_surum"], g.hatirla)
    return {"kullanici": kullanici_ozet(depo.kullanici(k["id"]))}


def dogrula(email: str, sifre: str, request: Request) -> dict:
    """E-posta şifresini IMAP'ta doğrular; kullanıcıyı ve birincil hesabı oluşturur/günceller. Web ve telefon girişi ortak."""
    email = email.strip().lower()
    ip = request.client.host if request.client else "?"
    _sinir(email)
    _sinir(ip)
    if "@" not in email or not sifre:
        raise HTTPException(400, "E-posta adresi ve şifre gerekli.")
    alan = email.rsplit("@", 1)[1]
    aa = db.tek("SELECT * FROM alan_adlari WHERE alan=%s", (alan,))
    if not aa:
        raise HTTPException(403, f"{alan} alan adı LepusPosta'da tanımlı değil.")
    deneme = {"email": email, "kullanici": email, "sifre": sifre, "imap_host": aa["imap_host"],
              "imap_port": aa["imap_port"], "ad_denetimi": aa["ad_denetimi"]}
    try:
        with istemci.imap(deneme):
            pass
    except istemci.PostaHatasi as e:
        if "girişi başarısız" in str(e):
            _denemeler[email].append(time.time())
            _denemeler[ip].append(time.time())
            raise HTTPException(401, "E-posta adresi ya da şifre yanlış.")
        raise HTTPException(502, str(e))

    with db.baglanti() as c:
        k = c.execute("SELECT * FROM kullanicilar WHERE email=%s", (email,)).fetchone()
        if not k:
            ad = email.split("@")[0].replace(".", " ").title()
            k = c.execute("INSERT INTO kullanicilar (firma_id, email, ad) VALUES (%s,%s,%s) RETURNING *",
                          (aa["firma_id"], email, ad)).fetchone()
        if not k["aktif"]:
            raise HTTPException(403, "Hesabınız kapatılmış; yöneticinize başvurun.")
        c.execute(
            "INSERT INTO hesaplar (kullanici_id, ad, email, kullanici, sifre_enc, imap_host, imap_port, smtp_host, "
            "smtp_port, ad_denetimi, birincil) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,true) "
            "ON CONFLICT (kullanici_id, email) DO UPDATE SET sifre_enc=excluded.sifre_enc, birincil=true",
            (k["id"], k["ad"], email, email, guvenlik.sifrele(sifre), aa["imap_host"], aa["imap_port"],
             aa["smtp_host"], aa["smtp_port"], aa["ad_denetimi"]))
        c.execute("UPDATE kullanicilar SET son_giris=now(), son_etkinlik=now() WHERE id=%s", (k["id"],))
    _denemeler.pop(email, None)
    return k


@r.post("/cikis")
def cikis(response: Response):
    response.delete_cookie(CEREZ)
    return {"tamam": True}


@r.get("/ben")
def ben_bilgi(k: dict = Depends(ben)):
    return {"kullanici": kullanici_ozet(k), "hesaplar": depo.hesaplar(k["id"])}
