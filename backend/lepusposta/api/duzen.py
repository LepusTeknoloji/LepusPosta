"""Etiketler, kurallar ve takvim uçları."""
from datetime import datetime
from email.utils import getaddresses

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import ayar, db, depo, gorev
from ..posta import istemci, kurallar, takvim
from ..posta.istemci import PostaHatasi
from .oturum import ben, hesap_al

r = APIRouter(prefix="/api", tags=["düzen"])


# ---------------------------------------------------------------- etiketler
class EtiketGiris(BaseModel):
    ad: str = Field(min_length=1, max_length=40)
    renk: str = Field("#f59e0b", pattern=r"^#[0-9a-fA-F]{6}$")


@r.get("/etiketler")
def etiketler(k=Depends(ben)):
    return depo.etiketler(k["id"])


@r.post("/etiketler")
def etiket_ekle(v: EtiketGiris, k=Depends(ben)):
    with db.baglanti() as c:
        if c.execute("SELECT 1 FROM etiketler WHERE kullanici_id=%s AND ad=%s", (k["id"], v.ad.strip())).fetchone():
            raise HTTPException(409, "Bu adla bir etiket zaten var.")
        eid = c.execute("INSERT INTO etiketler (kullanici_id, ad, renk) VALUES (%s,%s,%s) RETURNING id",
                        (k["id"], v.ad.strip(), v.renk)).fetchone()["id"]
    return {"id": eid, "anahtar": depo.etiket_anahtar(eid)}


@r.put("/etiketler/{eid}")
def etiket_degistir(eid: int, v: EtiketGiris, k=Depends(ben)):
    if not db.calistir("UPDATE etiketler SET ad=%s, renk=%s WHERE id=%s AND kullanici_id=%s",
                       (v.ad.strip(), v.renk, eid, k["id"])):
        raise HTTPException(404, "Etiket bulunamadı")
    return {"tamam": True}


@r.delete("/etiketler/{eid}")
def etiket_sil(eid: int, k=Depends(ben)):
    with db.baglanti() as c:
        if not c.execute("DELETE FROM etiketler WHERE id=%s AND kullanici_id=%s", (eid, k["id"])).rowcount:
            raise HTTPException(404, "Etiket bulunamadı")
        c.execute("DELETE FROM kurallar WHERE eylem='etiket' AND hedef=%s AND hesap_id IN "
                  "(SELECT id FROM hesaplar WHERE kullanici_id=%s)", (str(eid), k["id"]))
    return {"tamam": True}


# ---------------------------------------------------------------- kurallar
class KuralGiris(BaseModel):
    hesap_id: int
    ad: str = ""
    alan: str
    deger: str = Field(min_length=1)
    eylem: str
    hedef: str | None = None
    okundu: bool = False
    aktif: bool = True
    mevcutlara: bool = False


@r.get("/hesaplar/{hid}/kurallar")
def kural_listesi(hid: int, k=Depends(ben)):
    if not db.tek("SELECT 1 FROM hesaplar WHERE id=%s AND kullanici_id=%s", (hid, k["id"])):
        raise HTTPException(404, "Hesap bulunamadı")
    return kurallar.liste(hid)


def _kural_kaydet(v: KuralGiris, k: dict, kid: int | None):
    h = hesap_al(v.hesap_id, k)
    if v.alan not in kurallar.ALANLAR or v.eylem not in kurallar.EYLEM_YAZI:
        raise HTTPException(400, "Geçersiz koşul ya da eylem")
    hedef = None
    if v.eylem == "tasi":
        try:
            if v.hedef not in {x["ad"] for x in istemci.klasorler(h)}:
                raise HTTPException(400, "Hedef klasör bulunamadı")
        except PostaHatasi as e:
            raise HTTPException(502, str(e))
        hedef = v.hedef
    elif v.eylem == "etiket":
        if not v.hedef or int(v.hedef) not in {x["id"] for x in depo.etiketler(k["id"])}:
            raise HTTPException(400, "Etiket bulunamadı")
        hedef = str(int(v.hedef))
    elif v.eylem == "ajan":
        if not v.hedef or not db.tek("SELECT 1 AS v FROM ajanlar WHERE id=%s AND kullanici_id=%s",
                                     (int(v.hedef), k["id"])):
            raise HTTPException(400, "Ajan bulunamadı")
        hedef = str(int(v.hedef))
    ad = v.ad.strip() or f'{kurallar.ALAN_YAZI[v.alan]} "{v.deger}" → {kurallar.EYLEM_YAZI[v.eylem]}'
    d = (v.hesap_id, ad, v.alan, v.deger.strip(), v.eylem, hedef, v.okundu, v.aktif)
    with db.baglanti() as c:
        if kid:
            if not c.execute("UPDATE kurallar SET hesap_id=%s, ad=%s, alan=%s, deger=%s, eylem=%s, hedef=%s, okundu=%s, "
                             "aktif=%s WHERE id=%s AND hesap_id IN (SELECT id FROM hesaplar WHERE kullanici_id=%s)",
                             (*d, kid, k["id"])).rowcount:
                raise HTTPException(404, "Kural bulunamadı")
        else:
            kid = c.execute("INSERT INTO kurallar (hesap_id, ad, alan, deger, eylem, hedef, okundu, aktif) "
                            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id", d).fetchone()["id"]
    uygulanan = None
    try:
        kurallar.baslangic(h)
        if v.mevcutlara:
            uygulanan = kurallar.uygula(h, tumu=True)
    except PostaHatasi as e:
        raise HTTPException(502, f"Kural kaydedildi ama uygulanamadı: {e}")
    return {"id": kid, "uygulanan": uygulanan}


@r.post("/kurallar")
def kural_ekle(v: KuralGiris, k=Depends(ben)):
    return _kural_kaydet(v, k, None)


@r.put("/kurallar/{kid}")
def kural_degistir(kid: int, v: KuralGiris, k=Depends(ben)):
    return _kural_kaydet(v, k, kid)


@r.delete("/kurallar/{kid}")
def kural_sil(kid: int, k=Depends(ben)):
    if not db.calistir("DELETE FROM kurallar WHERE id=%s AND hesap_id IN (SELECT id FROM hesaplar WHERE kullanici_id=%s)",
                       (kid, k["id"])):
        raise HTTPException(404, "Kural bulunamadı")
    return {"tamam": True}


@r.post("/hesaplar/{hid}/kurallar/uygula")
def kurallari_uygula(hid: int, k=Depends(ben)):
    try:
        return {"uygulanan": kurallar.uygula(hesap_al(hid, k), tumu=True)}
    except PostaHatasi as e:
        raise HTTPException(502, str(e))


# ---------------------------------------------------------------- takvim
def _tarih(s: str) -> datetime:
    d = datetime.fromisoformat(s.replace("Z", "+00:00"))
    return d if d.tzinfo else d.replace(tzinfo=takvim.TZ)


def _yetki(sahip: int | None, k: dict) -> str:
    """Takvim sahibine göre yetki; paylaşılmamış takvim 404 (var olduğu bile belli olmasın)."""
    y = takvim.yetki(sahip or k["id"], k["id"])
    if not y:
        raise HTTPException(404, "Takvim bulunamadı")
    return y


@r.get("/takvim/olaylar")
def olaylar(start: str, end: str, gorevler: bool = True, sahip: int | None = None, k=Depends(ben)):
    bas, son = _tarih(start), _tarih(end)
    y = _yetki(sahip, k)
    if y != "sahip":   # başkasının takvimi: görevleri gösterilmez
        return takvim.olaylar(sahip, bas, son, yetki=y, renk=takvim.paylasim_rengi(sahip))
    return takvim.olaylar(k["id"], bas, son) + (gorev.takvim_olaylari(k["id"], bas, son) if gorevler else [])


@r.post("/takvim/tara")
def tara(k=Depends(ben)):
    sayi, hatalar = 0, []
    for x in depo.hesaplar(k["id"]):
        if x["sifre_var"]:
            try:
                sayi += takvim.tara(depo.hesap(x["id"], k["id"]))
            except PostaHatasi as e:
                hatalar.append(str(e))
    return {"yeni": sayi, "hatalar": hatalar}


class OlayGiris(BaseModel):
    kayit: int | None = None
    baslik: str = ""
    baslangic: str
    bitis: str = ""
    tum_gun: bool = False
    yer: str = ""
    aciklama: str = ""
    hesap: int | None = None
    katilimcilar: str = ""
    toplanti: str = Field("", max_length=1000)   # görüntülü görüşme bağlantısı (Jitsi vb.)
    ozel: bool = False                            # paylaşılanlar yalnız "meşgul" görür
    sahip: int | None = None                      # başkasının (düzenleme izni verilmiş) takvimi


@r.post("/takvim/olaylar")
def olay_kaydet(v: OlayGiris, k=Depends(ben)):
    veri = v.model_dump()
    veri["katilimcilar"] = [a for _, a in getaddresses([v.katilimcilar]) if a]
    if v.sahip and v.sahip != k["id"]:
        return _paylasilana_kaydet(v, veri, k)
    h = hesap_al(v.hesap, k) if v.hesap else None
    if veri["katilimcilar"] and not h:
        raise HTTPException(400, "Davet göndermek için bir hesap seçin.")
    if v.kayit and not takvim.kayit(k["id"], v.kayit):
        raise HTTPException(404, "Etkinlik bulunamadı")
    try:
        return takvim.kaydet(k["id"], veri, h)
    except PostaHatasi as e:
        raise HTTPException(502, f"Etkinlik kaydedildi ama davet gönderilemedi: {e}")
    except (KeyError, ValueError) as e:
        raise HTTPException(400, f"Geçersiz bilgi: {e}")


def _paylasilan_olay(sahip: int, oid: int | None, k: dict):
    """Başkasının takviminde değişiklik: düzenleme izni ve davetsiz yerel etkinlik gerekir."""
    if _yetki(sahip, k) != "duzenle":
        raise HTTPException(403, "Bu takvimi yalnız görüntüleyebilirsiniz.")
    if oid is None:
        return None
    eski = takvim.kayit(sahip, oid)
    if not eski:
        raise HTTPException(404, "Etkinlik bulunamadı")
    if not takvim.davetsiz_yerel(eski):
        raise HTTPException(403, "Davetli, özel ya da postadan gelen etkinlikleri yalnız takvim sahibi değiştirebilir.")
    return eski


def _paylasilana_kaydet(v: OlayGiris, veri: dict, k: dict):
    _paylasilan_olay(v.sahip, v.kayit, k)
    if v.hesap or veri["katilimcilar"]:
        raise HTTPException(400, "Başkasının takviminden davet gönderilemez; davetli toplantıyı kendi takviminizde açın.")
    try:
        return takvim.kaydet(v.sahip, veri, None, hesap_koru=True)
    except (KeyError, ValueError) as e:
        raise HTTPException(400, f"Geçersiz bilgi: {e}")


@r.delete("/takvim/olaylar/{oid}")
def olay_sil(oid: int, sahip: int | None = None, k=Depends(ben)):
    if sahip and sahip != k["id"]:
        _paylasilan_olay(sahip, oid, k)
        takvim.sil(sahip, oid)
        return {"tamam": True}
    if not takvim.sil(k["id"], oid):
        raise HTTPException(404, "Etkinlik bulunamadı")
    return {"tamam": True}


# ---------------------------------------------------------------- takvim paylaşımı
class PaylasimGiris(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    yetki: str = Field(pattern="^(mesgul|gor|duzenle)$")


@r.get("/takvim/paylasimlar")
def paylasimlar(k=Depends(ben)):
    """verdiklerim: takvimimi açtığım kişiler; bana_acilan: takvimini bana açanlar."""
    return takvim.paylasimlar(k)


@r.put("/takvim/paylasimlar")
def paylas(v: PaylasimGiris, k=Depends(ben)):
    if v.email.strip().lower() == k["email"]:
        raise HTTPException(400, "Takviminizi kendinizle paylaşamazsınız.")
    p = takvim.paylas(k, v.email, v.yetki)
    if not p:
        raise HTTPException(404, "Bu adreste firmanızdan etkin bir LepusPosta kullanıcısı yok. "
                                 "Kişinin önce bir kez giriş yapması gerekir.")
    return p


@r.delete("/takvim/paylasimlar/{kid}")
def paylasim_kaldir(kid: int, k=Depends(ben)):
    """Takvimimi bu kişiye kapatırım."""
    if not takvim.paylasim_kaldir(k["id"], kid):
        raise HTTPException(404, "Paylaşım bulunamadı")
    return {"tamam": True}


@r.delete("/takvim/bana-acilan/{sahip_id}")
def bana_acilani_birak(sahip_id: int, k=Depends(ben)):
    """Bana açılmış bir takvimi listemden çıkarırım."""
    if not takvim.paylasim_kaldir(sahip_id, k["id"]):
        raise HTTPException(404, "Paylaşım bulunamadı")
    return {"tamam": True}


@r.get("/takvim/ayar")
def takvim_ayar(k=Depends(ben)):
    return {"jitsi": bool(ayar.JITSI_ADRES)}


@r.post("/takvim/jitsi")
def jitsi_odasi(k=Depends(ben)):
    """Etkinlik formundaki "Jitsi odası" düğmesi: ayarlı sunucuda yeni oda adresi."""
    if not ayar.JITSI_ADRES:
        raise HTTPException(404, "Jitsi sunucusu ayarlanmamış (LEPUSPOSTA_JITSI_ADRES).")
    return {"adres": takvim.jitsi_odasi()}
