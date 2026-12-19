"""Yönetim: alan adları ve kullanıcılar (yalnız yönetici)."""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from .. import db
from .oturum import yonetici

r = APIRouter(prefix="/api/yonetim", tags=["yönetim"])


class AlanGiris(BaseModel):
    alan: str
    imap_host: str
    imap_port: int = 993
    smtp_host: str
    smtp_port: int = 465
    ad_denetimi: bool = False


@r.get("/alan-adlari")
def alan_adlari(k=Depends(yonetici)):
    return db.sorgu("SELECT a.*, (SELECT count(*) FROM kullanicilar u WHERE split_part(u.email,'@',2)=a.alan) AS kullanici "
                    "FROM alan_adlari a WHERE firma_id=%s ORDER BY alan", (k["firma_id"],))


def _alan(v: AlanGiris) -> tuple:
    alan = v.alan.strip().lower()
    if not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", alan) or not v.imap_host.strip() or not v.smtp_host.strip():
        raise HTTPException(400, "Alan adı, IMAP ve SMTP sunucusu zorunlu.")
    return alan, v.imap_host.strip(), v.imap_port, v.smtp_host.strip(), v.smtp_port, v.ad_denetimi


@r.post("/alan-adlari")
def alan_ekle(v: AlanGiris, k=Depends(yonetici)):
    d = _alan(v)
    with db.baglanti() as c:
        if c.execute("SELECT 1 FROM alan_adlari WHERE alan=%s", (d[0],)).fetchone():
            raise HTTPException(409, "Bu alan adı zaten tanımlı.")
        return c.execute("INSERT INTO alan_adlari (firma_id, alan, imap_host, imap_port, smtp_host, smtp_port, ad_denetimi) "
                         "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id", (k["firma_id"], *d)).fetchone()


@r.put("/alan-adlari/{aid}")
def alan_degistir(aid: int, v: AlanGiris, k=Depends(yonetici)):
    if not db.calistir("UPDATE alan_adlari SET alan=%s, imap_host=%s, imap_port=%s, smtp_host=%s, smtp_port=%s, "
                       "ad_denetimi=%s WHERE id=%s AND firma_id=%s", (*_alan(v), aid, k["firma_id"])):
        raise HTTPException(404, "Alan adı bulunamadı")
    return {"tamam": True}


@r.get("/kullanicilar")
def kullanicilar(k=Depends(yonetici)):
    return db.sorgu("SELECT id, ad, email, rol, aktif, son_giris, son_etkinlik, olusturma FROM kullanicilar "
                    "WHERE firma_id=%s ORDER BY lower(ad)", (k["firma_id"],))


class KullaniciDegis(BaseModel):
    aktif: bool | None = None
    rol: str | None = None


@r.patch("/kullanicilar/{uid}")
def kullanici_degistir(uid: int, v: KullaniciDegis, k=Depends(yonetici)):
    if uid == k["id"] and (v.aktif is False or v.rol == "kullanici"):
        raise HTTPException(400, "Kendi yönetici yetkinizi ya da hesabınızı kapatamazsınız.")
    if v.rol not in (None, "yonetici", "kullanici"):
        raise HTTPException(400, "Geçersiz rol")
    with db.baglanti() as c:
        u = c.execute("SELECT id FROM kullanicilar WHERE id=%s AND firma_id=%s", (uid, k["firma_id"])).fetchone()
        if not u:
            raise HTTPException(404, "Kullanıcı bulunamadı")
        if v.aktif is not None:
            # Kapatılınca açık oturumları da düşsün
            c.execute("UPDATE kullanicilar SET aktif=%s, oturum_surum=oturum_surum+1 WHERE id=%s", (v.aktif, uid))
        if v.rol:
            c.execute("UPDATE kullanicilar SET rol=%s WHERE id=%s", (v.rol, uid))
    return {"tamam": True}
