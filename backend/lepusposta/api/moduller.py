"""Ek modüller: menüde görünecek açık modüller, yönetimde lisans girme/kapatma, modül ön yüz dosyaları."""
import json

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

from .. import db, moduller
from .oturum import ben, yonetici

r = APIRouter(prefix="/api/moduller", tags=["moduller"])


def _ozet(m: moduller.Modul) -> dict:
    return {"ad": m.ad, "baslik": m.baslik, "surum": m.surum, "menu": m.menu,
            "on_yuz": f"/api/moduller/{m.ad}/on-yuz/index.js" if m.on_yuz else None}


@r.get("")
def acik_moduller(k=Depends(ben)):
    """Oturum açmış kullanıcı için açık modüller (menü ve sayfa yükleme)."""
    return [_ozet(m) for m in moduller.etkinler()]


@r.get("/yonetim")
def yonetim(k=Depends(yonetici)):
    kayit = {x["ad"]: x for x in db.sorgu("SELECT ad, etkin, lisans_bilgi, guncelleme FROM moduller")}
    sonuc = []
    for ad, m in sorted(moduller.kesfet().items()):
        x = kayit.get(ad) or {}
        sonuc.append(_ozet(m) | {"aciklama": m.aciklama, "kaynak": m.kaynak, "lisans_gerekli": m.lisans_gerekli,
                                 "etkin": bool(x.get("etkin")), "calisiyor": moduller.etkin_mi(ad),
                                 "lisans": x.get("lisans_bilgi"), "guncelleme": x.get("guncelleme")})
    return {"moduller": sonuc, "hatalar": moduller._hatalar, "dizin": str(moduller.modul_dizini())}


class LisansGiris(BaseModel):
    lisans: str = ""


def _modul(ad: str) -> moduller.Modul:
    m = moduller.kesfet().get(ad)
    if not m:
        raise HTTPException(404, "Bu modül kurulu değil")
    return m


@r.post("/{ad}/ac")
def ac(ad: str, v: LisansGiris, k=Depends(yonetici)):
    """Lisansı doğrular, modülün göçlerini uygular ve açar."""
    m = _modul(ad)
    bilgi = None
    lisans = v.lisans.strip()
    if not lisans:  # kapatılmış modülü kayıtlı lisansla yeniden aç
        eski = db.tek("SELECT lisans FROM moduller WHERE ad=%s", (ad,))
        lisans = eski["lisans"] if eski else ""
    if m.lisans_gerekli:
        try:
            bilgi = moduller.lisans_coz(lisans, ad, moduller._alanlar())
        except ValueError as e:
            raise HTTPException(400, str(e)) from None
    try:
        moduller.goc_uygula(m)
    except Exception as e:
        raise HTTPException(500, f"Modülün veritabanı kurulumu başarısız: {e}") from None
    db.calistir("INSERT INTO moduller (ad, etkin, lisans, lisans_bilgi, acan_id) VALUES (%s, true, %s, %s, %s) "
                "ON CONFLICT (ad) DO UPDATE SET etkin=true, lisans=excluded.lisans, lisans_bilgi=excluded.lisans_bilgi, "
                "acan_id=excluded.acan_id, guncelleme=now()",
                (ad, lisans, json.dumps(bilgi) if bilgi else None, k["id"]))
    moduller.onbellek_temizle()
    return {"tamam": True, "lisans": bilgi}


@r.post("/{ad}/kapat")
def kapat(ad: str, k=Depends(yonetici)):
    """Modülü kapatır; verisi silinmez, lisans yeniden girilmeden açılabilir."""
    _modul(ad)
    db.calistir("UPDATE moduller SET etkin=false, guncelleme=now() WHERE ad=%s", (ad,))
    moduller.onbellek_temizle()
    return {"tamam": True}


@r.get("/{ad}/on-yuz/{dosya:path}", include_in_schema=False)
def on_yuz(ad: str, dosya: str, k=Depends(ben)):
    m = moduller.kesfet().get(ad)
    if not m or not m.on_yuz or not moduller.etkin_mi(ad):
        raise HTTPException(404, "Bulunamadı")
    kok = m.on_yuz.resolve()
    yol = (kok / dosya).resolve()
    if kok not in yol.parents or not yol.is_file():
        raise HTTPException(404, "Bulunamadı")
    return FileResponse(yol, headers={"Cache-Control": "no-cache"})
