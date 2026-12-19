"""Yapılacaklar uçları: görevler, listeler, hızlı ekleme, postadan görev."""
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, gorev
from .oturum import ben, hesap_al

r = APIRouter(prefix="/api", tags=["yapılacaklar"])

ALANLAR = ("liste_id", "baslik", "notlar", "tarih", "saat", "takvimde", "onemli", "hatirlatma_dk")


class GorevGiris(BaseModel):
    baslik: str = Field(min_length=1, max_length=300)
    notlar: str = Field("", max_length=10000)
    liste_id: int | None = None
    tarih: date | None = None
    saat: time | None = None
    takvimde: bool = False
    onemli: bool = False
    hatirlatma_dk: int | None = Field(None, ge=0, le=10080)
    # gelen postadan
    posta_hesap_id: int | None = None
    posta_klasor: str | None = None
    posta_uid: int | None = None
    posta_konu: str | None = Field(None, max_length=500)
    posta_kimden: str | None = Field(None, max_length=500)


def _cikti(g: dict) -> dict:
    d = dict(g)
    d["saat"] = g["saat"].strftime("%H:%M") if g["saat"] else None
    return d


def _gorev(gid: int, k: dict) -> dict:
    g = db.tek("SELECT * FROM gorevler WHERE id=%s AND kullanici_id=%s", (gid, k["id"]))
    if not g:
        raise HTTPException(404, "Görev bulunamadı")
    return g


def _dogrula(v: GorevGiris, k: dict) -> dict:
    if v.liste_id and not db.tek("SELECT 1 AS v FROM gorev_listeleri WHERE id=%s AND kullanici_id=%s", (v.liste_id, k["id"])):
        raise HTTPException(400, "Liste bulunamadı")
    if v.saat and not v.tarih:
        raise HTTPException(400, "Saat için bir tarih seçin.")
    if (v.takvimde or v.hatirlatma_dk is not None) and not v.tarih:
        raise HTTPException(400, "Takvimde göstermek ya da hatırlatmak için bir tarih seçin.")
    d = {a: getattr(v, a) for a in ALANLAR}
    d["baslik"] = v.baslik.strip()
    return d


@r.get("/gorevler")
def gorevler(gorunum: str = "bugun", liste: int | None = None, k=Depends(ben)):
    bugun = datetime.now(gorev.TZ).date()
    kosul, p = "g.kullanici_id=%s", [k["id"]]
    if liste:
        kosul += " AND g.liste_id=%s"
        p.append(liste)
    if gorunum == "bugun":
        kosul += " AND (NOT g.tamam AND g.tarih <= %s OR g.tamam AND g.tarih = %s)"
        p += [bugun, bugun]
    elif gorunum == "yaklasan":
        kosul += " AND NOT g.tamam AND g.tarih > %s"
        p.append(bugun)
    elif gorunum == "tamamlanan":
        kosul += " AND g.tamam"
    else:  # tumu: açıklar + son 7 günde tamamlananlar
        kosul += " AND (NOT g.tamam OR g.tamam_zamani > now() - interval '7 days')"
    sira = "g.tamam_zamani DESC" if gorunum == "tamamlanan" else "g.tamam, g.tarih NULLS LAST, g.saat NULLS LAST, g.onemli DESC, g.id"
    satirlar = db.sorgu(f"SELECT g.*, l.ad AS liste_ad, l.renk AS liste_renk FROM gorevler g "
                        f"LEFT JOIN gorev_listeleri l ON l.id=g.liste_id WHERE {kosul} ORDER BY {sira} LIMIT 500", p)
    return [_cikti(g) for g in satirlar]


@r.get("/gorevler/ozet")
def ozet(k=Depends(ben)):
    bugun = datetime.now(gorev.TZ).date()
    s = db.tek("SELECT count(*) FILTER (WHERE NOT tamam AND tarih <= %s) AS bugun,"
               " count(*) FILTER (WHERE NOT tamam AND tarih > %s) AS yaklasan,"
               " count(*) FILTER (WHERE NOT tamam) AS tumu, count(*) FILTER (WHERE NOT tamam AND tarih < %s) AS geciken "
               "FROM gorevler WHERE kullanici_id=%s", (bugun, bugun, bugun, k["id"]))
    listeler = db.sorgu("SELECT l.*, (SELECT count(*) FROM gorevler g WHERE g.liste_id=l.id AND NOT g.tamam) AS sayi "
                        "FROM gorev_listeleri l WHERE l.kullanici_id=%s ORDER BY l.sira, l.ad", (k["id"],))
    return {**s, "listeler": listeler, "bugun_tarih": bugun}


@r.get("/gorevler/{gid}")
def gorev_getir(gid: int, k=Depends(ben)):
    return _cikti(_gorev(gid, k))


@r.post("/gorevler")
def gorev_ekle(v: GorevGiris, k=Depends(ben)):
    d = _dogrula(v, k)
    if v.posta_hesap_id:
        hesap_al(v.posta_hesap_id, k)
        d.update(posta_hesap_id=v.posta_hesap_id, posta_klasor=v.posta_klasor or "INBOX", posta_uid=v.posta_uid,
                 posta_konu=v.posta_konu, posta_kimden=v.posta_kimden)
    g = db.tek(f"INSERT INTO gorevler (kullanici_id, {', '.join(d)}) VALUES (%s, {', '.join(['%s'] * len(d))}) RETURNING *",
               (k["id"], *d.values()))
    return _cikti(g)


class HizliGiris(BaseModel):
    metin: str = Field(min_length=1, max_length=300)
    liste_id: int | None = None
    takvimde: bool = False
    tarih: date | None = None        # ekran “Bugün” görünümündeyse varsayılan


@r.post("/gorevler/hizli")
def hizli(v: HizliGiris, k=Depends(ben)):
    """Tek satırdan: “Ayşe Hanım'ı ara yarın 10:00 !” → tarih, saat, önemli ayrıştırılır."""
    c = gorev.metin_coz(v.metin)
    tarih = c["tarih"] or v.tarih
    return gorev_ekle(GorevGiris(baslik=c["baslik"], tarih=tarih, saat=c["saat"] if tarih else None, onemli=c["onemli"],
                                 liste_id=v.liste_id, takvimde=v.takvimde and bool(tarih)), k)


@r.post("/gorevler/coz")
def coz(v: HizliGiris, k=Depends(ben)):
    """Yazarken önizleme: ne anlaşıldığını gösterir, kaydetmez."""
    c = gorev.metin_coz(v.metin)
    return {**c, "saat": c["saat"].strftime("%H:%M") if c["saat"] else None}


@r.put("/gorevler/{gid}")
def gorev_degistir(gid: int, v: GorevGiris, k=Depends(ben)):
    eski = _gorev(gid, k)
    d = _dogrula(v, k)
    # zaman ya da hatırlatma değiştiyse yeniden hatırlat
    d["hatirlatildi"] = eski["hatirlatildi"] and (eski["tarih"], eski["saat"], eski["hatirlatma_dk"]) == (v.tarih, v.saat, v.hatirlatma_dk)
    g = db.tek(f"UPDATE gorevler SET {', '.join(f'{a}=%s' for a in d)}, guncelleme=now() WHERE id=%s RETURNING *",
               (*d.values(), gid))
    return _cikti(g)


class TamamGiris(BaseModel):
    tamam: bool


@r.patch("/gorevler/{gid}/tamam")
def tamamla(gid: int, v: TamamGiris, k=Depends(ben)):
    _gorev(gid, k)
    g = db.tek("UPDATE gorevler SET tamam=%s, tamam_zamani=CASE WHEN %s THEN now() END, guncelleme=now() "
               "WHERE id=%s RETURNING *", (v.tamam, v.tamam, gid))
    return _cikti(g)


class ErteleGiris(BaseModel):
    gun: int = Field(1, ge=1, le=60)


@r.post("/gorevler/{gid}/ertele")
def ertele(gid: int, v: ErteleGiris, k=Depends(ben)):
    g = _gorev(gid, k)
    temel = max(g["tarih"] or date.min, datetime.now(gorev.TZ).date())
    return _cikti(db.tek("UPDATE gorevler SET tarih=%s, hatirlatildi=false, guncelleme=now() WHERE id=%s RETURNING *",
                         (temel + timedelta(days=v.gun), gid)))


@r.delete("/gorevler/{gid}")
def gorev_sil(gid: int, k=Depends(ben)):
    _gorev(gid, k)
    db.calistir("DELETE FROM gorevler WHERE id=%s", (gid,))
    return {"tamam": True}


# ---------------------------------------------------------------- listeler
class ListeGiris(BaseModel):
    ad: str = Field(min_length=1, max_length=60)
    renk: str = Field("#156f8a", pattern=r"^#[0-9a-fA-F]{6}$")


@r.post("/gorev-listeleri")
def liste_ekle(v: ListeGiris, k=Depends(ben)):
    if db.tek("SELECT 1 AS v FROM gorev_listeleri WHERE kullanici_id=%s AND ad=%s", (k["id"], v.ad.strip())):
        raise HTTPException(409, "Bu adla bir liste zaten var.")
    return db.tek("INSERT INTO gorev_listeleri (kullanici_id, ad, renk, sira) VALUES (%s,%s,%s,"
                  "(SELECT coalesce(max(sira),0)+1 FROM gorev_listeleri WHERE kullanici_id=%s)) RETURNING *",
                  (k["id"], v.ad.strip(), v.renk, k["id"]))


@r.put("/gorev-listeleri/{lid}")
def liste_degistir(lid: int, v: ListeGiris, k=Depends(ben)):
    if not db.calistir("UPDATE gorev_listeleri SET ad=%s, renk=%s WHERE id=%s AND kullanici_id=%s",
                       (v.ad.strip(), v.renk, lid, k["id"])):
        raise HTTPException(404, "Liste bulunamadı")
    return {"tamam": True}


@r.delete("/gorev-listeleri/{lid}")
def liste_sil(lid: int, k=Depends(ben)):
    """Liste silinir; içindeki görevler listesiz kalır (silinmez)."""
    if not db.calistir("DELETE FROM gorev_listeleri WHERE id=%s AND kullanici_id=%s", (lid, k["id"])):
        raise HTTPException(404, "Liste bulunamadı")
    return {"tamam": True}
