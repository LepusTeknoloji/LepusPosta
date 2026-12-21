"""Kullanıcının posta hesapları: listele, ekle, değiştir, sil, bağlantı dene."""
import re

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, depo, guvenlik, temizlik
from ..posta import istemci
from .oturum import ben

r = APIRouter(prefix="/api/hesaplar", tags=["hesaplar"])


class HesapGiris(BaseModel):
    email: str
    ad: str = ""
    kullanici: str = ""
    sifre: str = ""                 # boşsa değişmez
    imap_host: str
    imap_port: int = 993
    smtp_host: str
    smtp_port: int = 465
    ad_denetimi: bool = False
    renk: str = Field("#2563eb", pattern=r"^#[0-9a-fA-F]{6}$")
    oto_sil_gun: int | None = Field(None, ge=7, le=3650)   # Gelen Kutusu'nda şu günden eski postaları gece sil
    oto_sil_kalici: bool = True                             # False: çöp kutusuna taşı
    spam_sil_gun: int | None = Field(None, ge=0, le=3650)  # İstenmeyen klasörünü gece temizle; 0 = önceki günlerin hepsi


def _dogrula(v: HesapGiris) -> dict:
    email = v.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email) or not v.imap_host.strip() or not v.smtp_host.strip():
        raise HTTPException(400, "E-posta, IMAP ve SMTP sunucusu zorunlu.")
    return {"ad": v.ad.strip() or email, "email": email, "kullanici": v.kullanici.strip() or email,
            "imap_host": v.imap_host.strip(), "imap_port": v.imap_port, "smtp_host": v.smtp_host.strip(),
            "smtp_port": v.smtp_port, "ad_denetimi": v.ad_denetimi, "renk": v.renk,
            "oto_sil_gun": v.oto_sil_gun, "oto_sil_kalici": v.oto_sil_kalici, "spam_sil_gun": v.spam_sil_gun}


def _oto_sil_baslat(c, hid: int):
    """Açıldığı gün çalışmaz, ilk temizlik bu gece yapılır; kapatılınca son çalışma bilgisi silinir."""
    c.execute("UPDATE hesaplar SET oto_sil_son = CASE WHEN oto_sil_gun IS NULL THEN NULL "
              "ELSE COALESCE(oto_sil_son, %s) END, "
              "oto_sil_son_sayi = CASE WHEN oto_sil_gun IS NULL THEN NULL ELSE oto_sil_son_sayi END, "
              "oto_sil_hata = CASE WHEN oto_sil_gun IS NULL THEN NULL ELSE oto_sil_hata END, "
              "spam_sil_son = CASE WHEN spam_sil_gun IS NULL THEN NULL ELSE COALESCE(spam_sil_son, %s) END, "
              "spam_sil_son_sayi = CASE WHEN spam_sil_gun IS NULL THEN NULL ELSE spam_sil_son_sayi END, "
              "spam_sil_hata = CASE WHEN spam_sil_gun IS NULL THEN NULL ELSE spam_sil_hata END WHERE id=%s",
              (temizlik.bugun(), temizlik.bugun(), hid))


def _dene(hid: int, kid: int) -> str | None:
    h = depo.hesap(hid, kid)
    if not h or not h["sifre"]:
        return None
    istemci._klasor_onbellek.pop(hid, None)
    try:
        istemci.dene(h)
        return None
    except istemci.PostaHatasi as e:
        return str(e)


@r.get("")
def listele(k=Depends(ben)):
    return depo.hesaplar(k["id"])


@r.post("")
def ekle(v: HesapGiris, k=Depends(ben)):
    d = _dogrula(v)
    with db.baglanti() as c:
        if c.execute("SELECT 1 FROM hesaplar WHERE kullanici_id=%s AND email=%s", (k["id"], d["email"])).fetchone():
            raise HTTPException(409, "Bu adres zaten ekli.")
        hid = c.execute(
            f"INSERT INTO hesaplar (kullanici_id, {', '.join(d)}, sifre_enc) VALUES (%s, {', '.join(['%s'] * len(d))}, %s) "
            "RETURNING id", (k["id"], *d.values(), guvenlik.sifrele(v.sifre) if v.sifre else None)).fetchone()["id"]
        _oto_sil_baslat(c, hid)
    return {"id": hid, "baglanti_hatasi": _dene(hid, k["id"])}


@r.put("/{hid}")
def degistir(hid: int, v: HesapGiris, k=Depends(ben)):
    d = _dogrula(v)
    with db.baglanti() as c:
        mevcut = c.execute("SELECT birincil, email FROM hesaplar WHERE id=%s AND kullanici_id=%s", (hid, k["id"])).fetchone()
        if not mevcut:
            raise HTTPException(404, "Hesap bulunamadı")
        if mevcut["birincil"]:
            d["email"] = mevcut["email"]  # giriş adresi değiştirilemez
        c.execute(f"UPDATE hesaplar SET {', '.join(a + '=%s' for a in d)} WHERE id=%s", (*d.values(), hid))
        _oto_sil_baslat(c, hid)
        if v.sifre:
            c.execute("UPDATE hesaplar SET sifre_enc=%s WHERE id=%s", (guvenlik.sifrele(v.sifre), hid))
    return {"id": hid, "baglanti_hatasi": _dene(hid, k["id"])}


@r.delete("/{hid}")
def sil(hid: int, k=Depends(ben)):
    h = db.tek("SELECT birincil FROM hesaplar WHERE id=%s AND kullanici_id=%s", (hid, k["id"]))
    if not h:
        raise HTTPException(404, "Hesap bulunamadı")
    if h["birincil"]:
        raise HTTPException(400, "Giriş adresinizin hesabı silinemez.")
    db.calistir("DELETE FROM hesaplar WHERE id=%s", (hid,))
    return {"tamam": True}


@r.post("/{hid}/dene")
def dene(hid: int, k=Depends(ben)):
    if not db.tek("SELECT 1 FROM hesaplar WHERE id=%s AND kullanici_id=%s", (hid, k["id"])):
        raise HTTPException(404, "Hesap bulunamadı")
    hata = _dene(hid, k["id"])
    if hata:
        raise HTTPException(502, hata)
    return {"tamam": True}
