"""Yönetim: alan adları ve kullanıcılar (yalnız yönetici)."""
import re

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from .. import bildirim, db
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


# ---------------------------------------------------------------- telefon bildirimleri (FCM)
class FcmAnahtar(BaseModel):
    anahtar: str


@r.get("/bildirim")
def bildirim_durumu(k=Depends(yonetici)):
    a = bildirim.anahtar_oku()
    n = db.tek("SELECT count(*) AS n FROM mobil_cihazlar WHERE push_token IS NOT NULL AND bildirim")["n"]
    return {"var": bool(a), "proje": a["project_id"] if a else "", "hesap": a["client_email"] if a else "", "telefon": n}


@r.put("/bildirim")
def bildirim_anahtari(v: FcmAnahtar, k=Depends(yonetici)):
    try:
        a = bildirim.anahtar_denetle(v.anahtar)
    except ValueError as e:
        raise HTTPException(400, str(e))
    bildirim.anahtar_yaz(a)
    return {"tamam": True}


@r.delete("/bildirim")
def bildirim_anahtari_sil(k=Depends(yonetici)):
    bildirim.anahtar_yaz(None)
    return {"tamam": True}


@r.post("/bildirim/dene")
def bildirim_dene(k=Depends(yonetici)):
    """Yöneticinin kendi telefonlarına deneme bildirimi."""
    a = bildirim.anahtar_oku()
    if not a:
        raise HTTPException(409, "Önce Firebase hizmet hesabı anahtarını yükleyin.")
    cihazlar = db.sorgu("SELECT push_token FROM mobil_cihazlar WHERE kullanici_id=%s AND push_token IS NOT NULL", (k["id"],))
    if not cihazlar:
        raise HTTPException(409, "Telefon uygulamasından bildirim açık giriş yapılmamış.")
    try:
        sonuc = [bildirim.gonder(a, c["push_token"], "Lepus Posta", "Deneme bildirimi", {}, "genel", "deneme") for c in cihazlar]
    except OSError as e:
        raise HTTPException(502, f"Google'a bağlanılamadı: {e}")
    if "tamam" not in sonuc:
        raise HTTPException(502, "Bildirim gönderilemedi; anahtarın bu Firebase projesine ait olduğunu denetleyin.")
    return {"gonderilen": sonuc.count("tamam")}


# ---------------------------------------------------------------- yapay zekâ istekleri
_ISTEK = ("SELECT i.id, i.zaman, i.is_turu, i.saglayici, i.model, i.adim, i.sure_ms, i.giris_token, i.cikis_token, "
          "i.tutar_usd::float AS tutar_usd, i.basarili, i.http_durum, i.hata, i.kullanici_id, u.ad AS kullanici{ek} "
          "FROM yz_istekler i JOIN kullanicilar u ON u.id=i.kullanici_id WHERE u.firma_id=%s")


@r.get("/yz-istekler")
def yz_istekler(gun: int = Query(7, ge=1, le=30), kullanici: int | None = None, is_turu: str = "", saglayici: str = "",
                hatali: bool = False, once: int | None = None, k=Depends(yonetici)):
    """En yeniler önce, 100'er. Daha eskisi için once = son satırın id'si."""
    sql, p = _ISTEK.format(ek="") + " AND i.zaman >= now() - make_interval(days => %s)", [k["firma_id"], gun]
    for kosul, deger in (("i.kullanici_id=%s", kullanici), ("i.is_turu=%s", is_turu), ("i.saglayici=%s", saglayici),
                         ("i.id < %s", once)):
        if deger:
            sql += " AND " + kosul
            p.append(deger)
    if hatali:
        sql += " AND NOT i.basarili"
    satirlar = db.sorgu(sql + " ORDER BY i.id DESC LIMIT 101", p)
    return {"satirlar": satirlar[:100], "devam": len(satirlar) > 100}


@r.get("/yz-istekler/{iid}")
def yz_istek(iid: int, k=Depends(yonetici)):
    s = db.tek(_ISTEK.format(ek=", i.hata_yaniti, i.yapi, i.ajan_id, i.calisma_id") + " AND i.id=%s", (k["firma_id"], iid))
    if not s:
        raise HTTPException(404, "İstek kaydı bulunamadı")
    return s
