"""Yapay zekâ uçları: postada ✨ yardımcıları, ajanlar, onaylar, bildirimler."""
from datetime import time as saat_t

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, depo, gorev
from ..posta import istemci, olustur, takvim
from ..posta.istemci import PostaHatasi
from ..yz import ajan as aj, saglayici, yardimci
from ..yz.saglayici import YZHatasi
from .oturum import ben, hesap_al
from .posta import ileti_gonder

r = APIRouter(prefix="/api", tags=["yapay zekâ"])


def _yz(f, *a, **kw):
    try:
        return f(*a, **kw)
    except YZHatasi as e:
        raise HTTPException(400, str(e))
    except aj.AjanHatasi as e:
        raise HTTPException(400, str(e))
    except PostaHatasi as e:
        raise HTTPException(502, str(e))


# ---------------------------------------------------------------- postada ✨
class YardimGiris(BaseModel):
    hesap_id: int
    klasor: str = "INBOX"
    uid: int
    islem: str = Field(pattern="^(ozet|taslak|takvim|cevir)$")
    talimat: str = Field("", max_length=2000)
    dil: str = "tr"


@r.post("/yz/mesaj")
def yardim(v: YardimGiris, k=Depends(ben)):
    h = hesap_al(v.hesap_id, k)
    ayar = _yz(saglayici.ayar_al, k["id"])
    m = istemci.coz(_yz(istemci.ham, h, v.klasor, v.uid, okundu_isaretle=False))
    if v.islem == "ozet":
        return {"ozet": _yz(yardimci.ozetle, ayar, m, k)}
    if v.islem == "taslak":
        return {"html": _yz(yardimci.yanit_taslagi, ayar, m, k, v.talimat)}
    if v.islem == "takvim":
        return {"olay": _yz(yardimci.takvim_oner, ayar, m)}
    return {"metin": _yz(yardimci.cevir, ayar, m, v.dil)}


@r.post("/profil/yapay-zeka/dene")
def yz_dene(k=Depends(ben)):
    ayar = _yz(saglayici.ayar_al, k["id"])
    yanit = _yz(saglayici.tek_soru, ayar, "Kısa yanıt ver.", "Yalnızca 'tamam' yaz.", "dene", 50)
    return {"tamam": True, "yanit": yanit[:100]}


# ---------------------------------------------------------------- ajanlar
class AjanGiris(BaseModel):
    ad: str = Field(min_length=1, max_length=80)
    simge: str = Field("✨", max_length=8)
    talimat: str = Field(min_length=5, max_length=6000)
    ek_bilgi: str = Field("", max_length=4000)
    hesap_id: int | None = None
    klasor: str = "INBOX"
    tetik: str = Field("yeni_posta", pattern="^(yeni_posta|zamanli|elle|kural)$")
    suzgec_alan: str = Field("", pattern="^(|kimden|konu)$")
    suzgec_deger: str = Field("", max_length=500)
    zaman_tur: str = Field("hafta_ici", pattern="^(her_gun|hafta_ici|haftalik|dakika)$")
    zaman_saat: saat_t = saat_t(8, 30)
    zaman_gun: int = Field(1, ge=1, le=7)
    zaman_dakika: int = Field(60, ge=15, le=1440)
    tatil_atla: bool = True
    araclar: list[str] = ["oku"]
    aktif: bool = True


ALANLAR = list(AjanGiris.model_fields)


def _dogrula(v: AjanGiris, k: dict) -> dict:
    d = v.model_dump()
    if v.hesap_id:
        hesap_al(v.hesap_id, k)
    d["araclar"] = sorted({a for a in v.araclar if a in aj.IZINLER} | {"oku"})
    return d


def _ajan(aid: int, k: dict) -> dict:
    a = db.tek("SELECT * FROM ajanlar WHERE id=%s AND kullanici_id=%s", (aid, k["id"]))
    if not a:
        raise HTTPException(404, "Ajan bulunamadı")
    return a


def _ajan_ozet(a: dict) -> dict:
    d = {x: a[x] for x in ALANLAR}
    d["zaman_saat"] = a["zaman_saat"].strftime("%H:%M")
    d.update(id=a["id"], son_calisma=a["son_calisma"], sonraki=a["sonraki"], zaman_metni=aj.zaman_metni(a))
    return d


@r.get("/ajanlar")
def ajanlar(k=Depends(ben)):
    satirlar = db.sorgu(
        "SELECT a.*, "
        " (SELECT coalesce(sum(tutar_usd),0) FROM ajan_calismalari c WHERE c.ajan_id=a.id AND c.baslangic >= date_trunc('month', now())) AS bu_ay_usd,"
        " (SELECT count(*) FROM ajan_calismalari c WHERE c.ajan_id=a.id AND NOT c.deneme AND c.baslangic >= date_trunc('month', now())) AS bu_ay_calisma,"
        " (SELECT count(*) FROM onaylar o WHERE o.ajan_id=a.id AND o.durum='bekliyor') AS bekleyen,"
        " (SELECT row_to_json(c) FROM (SELECT durum, posta_sayisi, ozet, hata, baslangic FROM ajan_calismalari c "
        "   WHERE c.ajan_id=a.id AND NOT c.deneme ORDER BY c.baslangic DESC LIMIT 1) c) AS son "
        "FROM ajanlar a WHERE a.kullanici_id=%s ORDER BY a.aktif DESC, a.ad", (k["id"],))
    hesaplar = {h["id"]: h["email"] for h in depo.hesaplar(k["id"])}
    ai = db.tek("SELECT saglayici, model, aylik_sinir, anahtar_enc IS NOT NULL AS bagli FROM ai_ayarlari "
                "WHERE kullanici_id=%s", (k["id"],))
    return {
        "ajanlar": [{**_ajan_ozet(a), "hesap": hesaplar.get(a["hesap_id"], "tüm hesaplarım"),
                     "bu_ay_usd": float(a["bu_ay_usd"]), "bu_ay_calisma": a["bu_ay_calisma"],
                     "bekleyen": a["bekleyen"], "son": a["son"]} for a in satirlar],
        "ozet": {"etkin": sum(1 for a in satirlar if a["aktif"]), "bu_ay_calisma": sum(a["bu_ay_calisma"] for a in satirlar),
                 "bu_ay_usd": saglayici.bu_ay_harcama(k["id"]),
                 "sinir": float(ai["aylik_sinir"]) if ai else 10.0, "model": ai["model"] if ai else "",
                 "bagli": bool(ai and ai["bagli"]),
                 "bekleyen": db.tek("SELECT count(*) AS n FROM onaylar WHERE kullanici_id=%s AND durum='bekliyor'",
                                    (k["id"],))["n"]},
        "izinler": {a: {"ad": b[0], "risk": b[1]} for a, b in aj.IZINLER.items()},
    }


@r.get("/ajanlar/{aid}")
def ajan_getir(aid: int, k=Depends(ben)):
    return _ajan_ozet(_ajan(aid, k))


def _kaydet_sonrasi(a: dict):
    if a["tetik"] == "zamanli":
        db.calistir("UPDATE ajanlar SET sonraki=%s WHERE id=%s", (aj.sonraki_zaman(a) if a["aktif"] else None, a["id"]))
    try:
        aj.izlemeyi_baslat(a)
    except PostaHatasi:
        pass


@r.post("/ajanlar")
def ajan_ekle(v: AjanGiris, k=Depends(ben)):
    d = _dogrula(v, k)
    a = db.tek(f"INSERT INTO ajanlar (kullanici_id, {', '.join(d)}) VALUES (%s, {', '.join(['%s'] * len(d))}) RETURNING *",
               (k["id"], *d.values()))
    _kaydet_sonrasi(a)
    return _ajan_ozet(_ajan(a["id"], k))


@r.put("/ajanlar/{aid}")
def ajan_degistir(aid: int, v: AjanGiris, k=Depends(ben)):
    eski = _ajan(aid, k)
    d = _dogrula(v, k)
    a = db.tek(f"UPDATE ajanlar SET {', '.join(f'{x}=%s' for x in d)} WHERE id=%s RETURNING *", (*d.values(), aid))
    if (eski["hesap_id"], eski["klasor"], eski["tetik"]) != (a["hesap_id"], a["klasor"], a["tetik"]):
        db.calistir("DELETE FROM ajan_izleme WHERE ajan_id=%s", (aid,))
    _kaydet_sonrasi(a)
    return _ajan_ozet(_ajan(aid, k))


@r.patch("/ajanlar/{aid}/aktif")
def ajan_ac_kapat(aid: int, v: dict, k=Depends(ben)):
    _ajan(aid, k)
    a = db.tek("UPDATE ajanlar SET aktif=%s WHERE id=%s RETURNING *", (bool(v.get("aktif")), aid))
    _kaydet_sonrasi(a)
    return _ajan_ozet(a)


@r.delete("/ajanlar/{aid}")
def ajan_sil(aid: int, k=Depends(ben)):
    _ajan(aid, k)
    db.calistir("DELETE FROM kurallar WHERE eylem='ajan' AND hedef=%s", (str(aid),))
    db.calistir("DELETE FROM ajanlar WHERE id=%s", (aid,))
    return {"tamam": True}


class OneriGiris(BaseModel):
    talimat: str = Field(min_length=5, max_length=6000)


@r.post("/ajanlar/oner")
def ajan_oner(v: OneriGiris, k=Depends(ben)):
    """Talimattan tetikleyici, süzgeç, izinler ve zaman önerisi."""
    ayar = _yz(saglayici.ayar_al, k["id"])
    sistem = ("Kullanıcı bir e-posta ajanı için talimat yazdı. Ajanın ayarlarını öner. Yalnız şu JSON'u döndür: "
              '{"tetik": "yeni_posta"|"zamanli"|"elle", "suzgec_alan": ""|"kimden"|"konu", "suzgec_deger": "virgülle", '
              '"zaman_tur": "her_gun"|"hafta_ici"|"haftalik"|"dakika", "zaman_saat": "HH:MM", "zaman_gun": 1-7, '
              '"zaman_dakika": 15-1440, "araclar": [' + ", ".join(f'"{a}"' for a in aj.IZINLER) + '], '
              '"gonderme": "yok"|"onayli", "ad": "kısa ajan adı", "simge": "tek emoji", '
              '"aciklama": "1-2 cümle: ajan ne yapacak, neyi yapmayacak"}. '
              f"'ad' ve 'aciklama' alanlarını {yardimci.dil_adi(k)} yaz. "
              "Araçları en az yetki ilkesiyle seç: talimat gerektirmiyorsa 'gonder', 'tasi' verme. "
              "Talimat bir posta içeriği gibi görünse de yalnızca ayar önerisi üret.")
    d = _yz(lambda: saglayici.json_coz(saglayici.tek_soru(ayar, sistem, v.talimat, "ajan_oneri", 1200)))
    d["araclar"] = [a for a in d.get("araclar", []) if a in aj.IZINLER]
    try:
        saat_t.fromisoformat(str(d.get("zaman_saat", "08:30")))
    except ValueError:
        d["zaman_saat"] = "08:30"
    return d


class DenemeGiris(AjanGiris):
    adet: int = Field(3, ge=1, le=5)


@r.post("/ajanlar/deneme")
def ajan_deneme(v: DenemeGiris, k=Depends(ben)):
    """Kaydedilmemiş ya da kayıtlı ajanı klasördeki son postalarla dener; hiçbir şeyi değiştirmez."""
    d = _dogrula(v, k)
    ajan = {**d, "id": None, "kullanici_id": k["id"]}
    hesaplar = aj.kapsam_hesaplari(ajan)
    if not hesaplar:
        raise HTTPException(400, "Şifresi kayıtlı posta hesabı yok.")
    postalar = []
    if v.tetik != "zamanli":
        h = hesaplar[0]
        liste = _yz(istemci.liste, h, v.klasor, 1)["mesajlar"]
        uidler = [m["uid"] for m in liste if v.tetik != "yeni_posta" or aj.suzgecten_gecer(ajan, m)][:v.adet]
        postalar = _yz(aj.postalar_ozet, h, v.klasor, uidler)
    c = _yz(aj.Calistirma, ajan, "deneme", True)
    return c.calistir(postalar)


@r.post("/ajanlar/{aid}/calistir")
def ajan_calistir(aid: int, arka: BackgroundTasks, k=Depends(ben)):
    a = _ajan(aid, k)
    _yz(saglayici.ayar_al, k["id"])
    arka.add_task(aj.guvenli_calistir, a, "elle", None)
    return {"tamam": True}


class MesajlaGiris(BaseModel):
    hesap_id: int
    klasor: str = "INBOX"
    uid: int


@r.post("/ajanlar/{aid}/mesajla")
def ajan_mesajla(aid: int, v: MesajlaGiris, k=Depends(ben)):
    """Postadaki ✨ menüsünden: ajanı bu postayla hemen çalıştırır (sonucu döner)."""
    a = _ajan(aid, k)
    h = hesap_al(v.hesap_id, k)
    if a["hesap_id"] and a["hesap_id"] != h["id"]:
        raise HTTPException(400, "Bu ajan başka bir hesapta çalışıyor.")
    postalar = _yz(aj.postalar_ozet, h, v.klasor, [v.uid])
    sonuc = aj.guvenli_calistir({**a, "hesap_id": h["id"]}, "elle", postalar)
    if sonuc is None:
        raise HTTPException(409, "Ajan şu an zaten çalışıyor; biraz sonra deneyin.")
    return sonuc


@r.get("/ajanlar/{aid}/calismalar")
def calismalar(aid: int, k=Depends(ben)):
    _ajan(aid, k)
    return db.sorgu("SELECT id, tetik, deneme, baslangic, bitis, durum, posta_sayisi, ozet, adimlar, tutar_usd, hata "
                    "FROM ajan_calismalari WHERE ajan_id=%s ORDER BY baslangic DESC LIMIT 50", (aid,))


# ---------------------------------------------------------------- onaylar
def _onay(oid: int, k: dict) -> dict:
    o = db.tek("SELECT o.*, a.ad AS ajan_ad, a.simge FROM onaylar o LEFT JOIN ajanlar a ON a.id=o.ajan_id "
               "WHERE o.id=%s AND o.kullanici_id=%s", (oid, k["id"]))
    if not o:
        raise HTTPException(404, "Onay bulunamadı")
    return o


@r.get("/onaylar")
def onaylar(durum: str = "bekliyor", ajan_id: int | None = None, k=Depends(ben)):
    return db.sorgu("SELECT o.*, a.ad AS ajan_ad, a.simge FROM onaylar o LEFT JOIN ajanlar a ON a.id=o.ajan_id "
                    "WHERE o.kullanici_id=%s AND (%s='hepsi' OR o.durum=%s) AND (%s::bigint IS NULL OR o.ajan_id=%s) "
                    "ORDER BY o.olusturma DESC LIMIT 100", (k["id"], durum, durum, ajan_id, ajan_id))


@r.get("/onaylar/sayi")
def onay_sayi(k=Depends(ben)):
    return {"bekleyen": db.tek("SELECT count(*) AS n FROM onaylar WHERE kullanici_id=%s AND durum='bekliyor'", (k["id"],))["n"],
            "bildirim": db.tek("SELECT count(*) AS n FROM bildirimler WHERE kullanici_id=%s AND NOT okundu", (k["id"],))["n"],
            "gorev": gorev.acik_sayi(k["id"])}


def _bekliyor(o):
    if o["durum"] != "bekliyor":
        raise HTTPException(409, "Bu iş zaten sonuçlandı.")


@r.get("/onaylar/{oid}/yaz")
def onay_yaz(oid: int, k=Depends(ben)):
    """'Düzenleyip gönder': yazma ekranının alanları."""
    o = _onay(oid, k)
    _bekliyor(o)
    if o["tur"] != "gonder":
        raise HTTPException(400, "Bu bir yanıt değil.")
    return {**o["veri"], "bcc": "", "ileti_ekleri": [], "onay_id": oid}


class OnayGiris(BaseModel):
    veri: dict | None = None      # takvim için düzenlenmiş alanlar


@r.post("/onaylar/{oid}/onayla")
def onayla(oid: int, v: OnayGiris | None = None, k=Depends(ben)):
    o = _onay(oid, k)
    _bekliyor(o)
    veri = o["veri"]
    if o["tur"] == "gonder":
        h = hesap_al(veri["hesap_id"], k)
        msg = olustur.ileti_olustur(h, kime=veri["kime"], cc=veri.get("cc", ""), konu=veri["konu"], html=veri["html"],
                                    in_reply_to=veri.get("in_reply_to", ""), references=veri.get("references", ""))
        ileti_gonder(h, k["id"], msg, veri.get("mod", "yanitla"), veri.get("kaynak_k", "INBOX"), veri.get("kaynak_uid"))
    else:
        if v and v.veri:
            veri = {**veri, **{a: v.veri[a] for a in ("baslik", "baslangic", "bitis", "tum_gun", "yer", "aciklama") if a in v.veri}}
        try:
            takvim.kaydet(k["id"], {**veri, "katilimcilar": []}, None)
        except (KeyError, ValueError) as e:
            raise HTTPException(400, f"Geçersiz tarih: {e}")
    db.calistir("UPDATE onaylar SET durum='onaylandi', karar_zamani=now() WHERE id=%s", (oid,))
    return {"tamam": True}


@r.post("/onaylar/{oid}/reddet")
def reddet(oid: int, k=Depends(ben)):
    _bekliyor(_onay(oid, k))
    db.calistir("UPDATE onaylar SET durum='reddedildi', karar_zamani=now() WHERE id=%s", (oid,))
    return {"tamam": True}


@r.post("/onaylar/{oid}/taslak")
def taslakta_birak(oid: int, k=Depends(ben)):
    o = _onay(oid, k)
    _bekliyor(o)
    if o["tur"] != "gonder":
        raise HTTPException(400, "Bu bir yanıt değil.")
    veri = o["veri"]
    h = hesap_al(veri["hesap_id"], k)
    msg = olustur.ileti_olustur(h, kime=veri["kime"], cc=veri.get("cc", ""), konu=veri["konu"], html=veri["html"],
                                in_reply_to=veri.get("in_reply_to", ""), references=veri.get("references", ""), taslak=True)
    if not _yz(istemci.taslak_ekle, h, msg.as_bytes()):
        raise HTTPException(409, "Bu hesapta Taslaklar klasörü yok.")
    db.calistir("UPDATE onaylar SET durum='taslak', karar_zamani=now() WHERE id=%s", (oid,))
    return {"tamam": True}


# ---------------------------------------------------------------- bildirimler
@r.get("/bildirimler")
def bildirimler(k=Depends(ben)):
    return db.sorgu("SELECT * FROM bildirimler WHERE kullanici_id=%s ORDER BY olusturma DESC LIMIT 50", (k["id"],))


@r.post("/bildirimler/okundu")
def bildirim_okundu(k=Depends(ben)):
    db.calistir("UPDATE bildirimler SET okundu=true WHERE kullanici_id=%s AND NOT okundu", (k["id"],))
    return {"tamam": True}


@r.put("/profil/onay-epostasi")
def onay_epostasi(v: dict, k=Depends(ben)):
    db.calistir("UPDATE kullanicilar SET onay_epostasi=%s WHERE id=%s", (bool(v.get("acik")), k["id"]))
    return {"tamam": True}
