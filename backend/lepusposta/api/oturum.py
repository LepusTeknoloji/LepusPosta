"""Oturum bağımlılıkları. Oturum imzalı, httpOnly çerezde; her istekte kullanıcı yeniden doğrulanır."""
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request, Response

from .. import ayar, db, depo, guvenlik

CEREZ = "lp_oturum"


def cerez_yaz(response: Response, kid: int, surum: int, hatirla: bool) -> None:
    response.set_cookie(CEREZ, guvenlik.oturum_yaz(kid, surum, hatirla), httponly=True, samesite="lax",
                        secure=ayar.GUVENLI_CEREZ, max_age=ayar.OTURUM_GUN * 86400 if hatirla else None)


def ben(request: Request, response: Response) -> dict:
    o = guvenlik.oturum_oku(request.cookies.get(CEREZ))
    if not o:
        raise HTTPException(401, "Oturum açık değil")
    k = depo.kullanici(o["k"])
    if not k or not k["aktif"] or k["oturum_surum"] != o["s"]:
        raise HTTPException(401, "Oturum geçersiz; yeniden giriş yapın")
    simdi = datetime.now(timezone.utc)
    if not k["son_etkinlik"] or simdi - k["son_etkinlik"] > timedelta(minutes=1):
        db.calistir("UPDATE kullanicilar SET son_etkinlik=now() WHERE id=%s", (k["id"],))
    # Hatırlanan oturum kullanıldıkça 30 gün uzar (günde en çok bir kez yeniden yazılır)
    if o.get("h", True) and o["yas"] > 86400:
        cerez_yaz(response, k["id"], k["oturum_surum"], True)
    return k


def yonetici(k: dict = Depends(ben)) -> dict:
    if k["rol"] != "yonetici":
        raise HTTPException(403, "Bu işlem yönetici yetkisi ister")
    return k


def hesap_al(hid: int, k: dict) -> dict:
    """Kullanıcının kendi hesabı; başkasınınki 404."""
    h = depo.hesap(hid, k["id"])
    if not h:
        raise HTTPException(404, "Hesap bulunamadı")
    if not h["sifre"]:
        raise HTTPException(409, f"{h['email']} için şifre girilmemiş")
    return h
