"""Posta uçları: klasörler, liste, mesaj, ekler, işlemler, yanıt hazırlama, gönderme."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from email.utils import getaddresses
from urllib.parse import quote

import icalendar
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .. import db, depo
from ..posta import istemci, kurallar, olustur, takvim, yanit
from ..posta.istemci import PostaHatasi
from .oturum import ben, hesap_al

r = APIRouter(prefix="/api", tags=["posta"])


def _posta(f, *a, **kw):
    try:
        return f(*a, **kw)
    except PostaHatasi as e:
        raise HTTPException(502, str(e))


# ---------------------------------------------------------------- okunmamış + klasörler
@r.get("/okunmamis")
def okunmamis(k=Depends(ben)):
    hs = [h for h in depo.hesaplar(k["id"]) if h["sifre_var"]]

    def say(h):
        try:
            return str(h["id"]), istemci.okunmamis(depo.hesap(h["id"], k["id"]))
        except PostaHatasi:
            return str(h["id"]), None
    with ThreadPoolExecutor(4) as ex:
        return dict(ex.map(say, hs))


@r.get("/hesaplar/{hid}/klasorler")
def klasorler(hid: int, tazele: bool = False, k=Depends(ben)):
    return _posta(istemci.klasorler, hesap_al(hid, k), tazele)


class KlasorGiris(BaseModel):
    ad: str
    ust: str = ""


@r.post("/hesaplar/{hid}/klasorler")
def klasor_olustur(hid: int, v: KlasorGiris, k=Depends(ben)):
    return {"ad": _posta(istemci.klasor_olustur, hesap_al(hid, k), v.ad, v.ust)}


@r.delete("/hesaplar/{hid}/klasorler")
def klasor_sil(hid: int, klasor: str = Query(..., alias="k"), k=Depends(ben)):
    _posta(istemci.klasor_sil, hesap_al(hid, k), klasor)
    return {"tamam": True}


# ---------------------------------------------------------------- liste + mesaj
@r.get("/hesaplar/{hid}/mesajlar")
def mesajlar(hid: int, klasor: str = Query("INBOX", alias="k"), s: int = 1, q: str = "", e: str = "", k=Depends(ben)):
    h = hesap_al(hid, k)
    if e and e not in {x["anahtar"] for x in depo.etiketler(k["id"])}:
        raise HTTPException(400, "Etiket bulunamadı")
    if klasor == "INBOX" and s == 1 and not q and not e:
        try:
            kurallar.uygula(h)
        except PostaHatasi:
            pass
    return _posta(istemci.liste, h, klasor, max(1, s), q.strip(), e)


def _davet_ozet(ics: bytes):
    try:
        cal = icalendar.Calendar.from_ical(ics)
        e = cal.walk("VEVENT")[0]
        d1 = e.get("DTSTART").dt
        if isinstance(d1, datetime) and d1.tzinfo:
            d1 = d1.astimezone(takvim.TZ)
        return {"yontem": str(cal.get("METHOD", "")).upper(), "baslik": str(e.get("SUMMARY", "")),
                "zaman": d1.strftime("%d.%m.%Y %H:%M") if isinstance(d1, datetime) else d1.strftime("%d.%m.%Y"),
                "yer": str(e.get("LOCATION", "")), "toplanti": takvim.toplanti_bul(e),
                "duzenleyen": str(e.get("ORGANIZER", "")).replace("mailto:", "").replace("MAILTO:", "")}
    except Exception:
        return None


def _html_hazirla(m, hid, klasor, uid):
    if not m["html"]:
        return None
    html = m["html"]
    for cid, i in m["cid"].items():
        html = html.replace(f"cid:{cid}", f"/api/hesaplar/{hid}/mesajlar/{uid}/ekler/{i}?k={quote(klasor)}&satir=1")
    return ("<base target='_blank'><meta name='viewport' content='width=device-width, initial-scale=1'>"
            "<style>body{font-family:system-ui,sans-serif;font-size:14px;margin:0;padding:4px;word-wrap:break-word}"
            "img{max-width:100%;height:auto}table{max-width:100%}</style>" + html)


@r.get("/hesaplar/{hid}/mesajlar/{uid}")
def mesaj(hid: int, uid: int, klasor: str = Query("INBOX", alias="k"), k=Depends(ben)):
    h = hesap_al(hid, k)
    raw, bayraklar = _posta(istemci.ham, h, klasor, uid, bayrak_dondur=True)
    m = istemci.coz(raw)
    for d in m["davetler"]:
        takvim.ics_al(d, k["id"], hid)
    anahtarlar = {x["anahtar"] for x in depo.etiketler(k["id"])}
    return {
        "uid": uid, "klasor": klasor, "kimden": m["kimden"], "kime": m["kime"], "cc": m["cc"],
        "yanit_adresi": m["yanit_adresi"], "konu": m["konu"], "tarih": m["tarih"], "message_id": m["message_id"],
        "duz": m["duz"], "html": _html_hazirla(m, hid, klasor, uid), "ekler": m["ekler"],
        "davetler": [x for x in (_davet_ozet(d) for d in m["davetler"]) if x],
        "etiketler": [b for b in bayraklar if b in anahtarlar],
        "okundu": True, "yanitlandi": "\\Answered" in bayraklar,
    }


@r.get("/hesaplar/{hid}/mesajlar/{uid}/ekler/{i}")
def ek(hid: int, uid: int, i: int, klasor: str = Query("INBOX", alias="k"), satir: bool = False, k=Depends(ben)):
    h = hesap_al(hid, k)
    raw = _posta(istemci.ham, h, klasor, uid, okundu_isaretle=False)
    ad, tur, veri = _posta(istemci.ek, raw, i)
    satir_ici = satir and tur.startswith("image/")
    return Response(veri, media_type=tur, headers={
        "Content-Disposition": f"{'inline' if satir_ici else 'attachment'}; filename*=UTF-8''{quote(ad)}",
        "X-Content-Type-Options": "nosniff"})


class Islem(BaseModel):
    klasor: str = "INBOX"
    islem: str            # okundu | okunmadi | sil | spam | tasi | etiket_ekle | etiket_cikar | ACCEPTED | TENTATIVE | DECLINED
    hedef: str = ""
    etiket: int | None = None


class TopluIslem(BaseModel):
    klasor: str = "INBOX"
    uidler: list[int] = Field(min_length=1, max_length=500)
    islem: str
    hedef: str = ""
    etiket: int | None = None


@r.post("/hesaplar/{hid}/toplu")
def toplu_islem(hid: int, v: TopluIslem, k=Depends(ben)):
    """Seçili postalara toplu işlem: okundu, okunmadı, sil, arşiv, spam, taşı, etiket."""
    h = hesap_al(hid, k)
    if v.islem not in istemci.TOPLU:
        raise HTTPException(400, "Bilinmeyen işlem")
    hedef = v.hedef
    if v.islem == "tasi" and hedef not in {x["ad"] for x in _posta(istemci.klasorler, h)}:
        raise HTTPException(400, "Hedef klasör bulunamadı")
    if v.islem.startswith("etiket"):
        if v.etiket not in {x["id"] for x in depo.etiketler(k["id"])}:
            raise HTTPException(400, "Etiket bulunamadı")
        hedef = depo.etiket_anahtar(v.etiket)
    try:
        n = istemci.toplu(h, v.klasor, v.uidler, v.islem, hedef)
    except PostaHatasi as e:
        raise HTTPException(400 if "klasörü yok" in str(e) else 502, str(e))
    return {"tamam": True, "sayi": n}


@r.post("/hesaplar/{hid}/mesajlar/{uid}/islem")
def islem(hid: int, uid: int, v: Islem, k=Depends(ben)):
    h = hesap_al(hid, k)
    if v.islem == "okundu":
        _posta(istemci.bayrak, h, v.klasor, uid, "\\Seen", True)
    elif v.islem == "okunmadi":
        _posta(istemci.bayrak, h, v.klasor, uid, "\\Seen", False)
    elif v.islem == "sil":
        _posta(istemci.cope_tasi, h, v.klasor, uid)
    elif v.islem == "spam":
        _posta(istemci.toplu, h, v.klasor, [uid], "spam")
    elif v.islem == "tasi":
        if v.hedef not in {x["ad"] for x in _posta(istemci.klasorler, h)}:
            raise HTTPException(400, "Hedef klasör bulunamadı")
        _posta(istemci.tasi, h, v.klasor, uid, v.hedef)
    elif v.islem in ("etiket_ekle", "etiket_cikar"):
        if v.etiket not in {x["id"] for x in depo.etiketler(k["id"])}:
            raise HTTPException(400, "Etiket bulunamadı")
        _posta(istemci.bayrak, h, v.klasor, uid, depo.etiket_anahtar(v.etiket), v.islem == "etiket_ekle")
    elif v.islem in ("ACCEPTED", "TENTATIVE", "DECLINED"):
        raw = _posta(istemci.ham, h, v.klasor, uid, okundu_isaretle=False)
        davetler = istemci.coz(raw)["davetler"]
        if not davetler:
            raise HTTPException(400, "Mesajda davet yok")
        yazi = _posta(takvim.davet_yanitla, h, davetler[0], v.islem)
        _posta(istemci.bayrak, h, v.klasor, uid, "\\Answered", True)
        return {"tamam": True, "yazi": yazi}
    else:
        raise HTTPException(400, "Bilinmeyen işlem")
    return {"tamam": True}


# ---------------------------------------------------------------- yanıt hazırlama + gönderme
@r.get("/hesaplar/{hid}/mesajlar/{uid}/yanit")
def yanit_hazirla(hid: int, uid: int, mod: str = "yanitla", klasor: str = Query("INBOX", alias="k"), k=Depends(ben)):
    h = hesap_al(hid, k)
    m = istemci.coz(_posta(istemci.ham, h, klasor, uid, okundu_isaretle=False))
    try:
        return yanit.yanit_alanlari(h, k, m, klasor, uid, mod)
    except ValueError as e:
        raise HTTPException(400, str(e))


@r.get("/hesaplar/{hid}/mesajlar/{uid}/taslak")
def taslak_ac(hid: int, uid: int, klasor: str = Query(..., alias="k"), k=Depends(ben)):
    """Taslaklar klasöründeki iletiyi düzenlemek için yazma alanlarına çevirir."""
    h = hesap_al(hid, k)
    m = istemci.coz(_posta(istemci.ham, h, klasor, uid, okundu_isaretle=False))
    return {"hesap_id": hid, "kime": m["kime"], "cc": m["cc"], "bcc": istemci._baslik(m["msg"], "Bcc"),
            "konu": "" if m["konu"] == "(konu yok)" else m["konu"], "govde": m["duz"],
            "html": olustur.govde_ic(m["html"]) if m["html"] else olustur.metin_html(m["duz"]),
            "in_reply_to": istemci._baslik(m["msg"], "In-Reply-To"), "references": m["references"],
            "kaynak_k": "INBOX", "kaynak_uid": None, "mod": "", "ileti_ekleri": m["ekler"],
            "taslak_k": klasor, "taslak_uid": uid}


def _yazisilan_kaydet(kid: int, *alanlar: str):
    kisiler = [(ad, ep.lower()) for ad, ep in getaddresses([a for a in alanlar if a]) if ep]
    if not kisiler:
        return
    with db.baglanti() as c:
        c.cursor().executemany(
            "INSERT INTO yazisilanlar (kullanici_id, email, ad) VALUES (%s,%s,%s) ON CONFLICT (kullanici_id, email) "
            "DO UPDATE SET sayi=yazisilanlar.sayi+1, son=now(), ad=COALESCE(NULLIF(excluded.ad,''), yazisilanlar.ad)",
            [(kid, ep, ad) for ad, ep in kisiler])


def _ek_topla(h, kaynak_k, kaynak_uid, secilen: list[int], yuklenen: list[UploadFile]):
    ekler = []
    if kaynak_uid and secilen:
        raw = _posta(istemci.ham, h, kaynak_k, kaynak_uid, okundu_isaretle=False)
        ekler += [_posta(istemci.ek, raw, i) for i in secilen]
    for d in yuklenen:
        if d.filename:
            ekler.append((d.filename, d.content_type or "application/octet-stream", d.file.read()))
    return ekler


def ileti_gonder(h: dict, kid: int, msg, mod: str = "", kaynak_k: str = "INBOX", kaynak_uid: int | None = None,
                 taslak_k: str = "", taslak_uid: int | None = None) -> dict:
    """SMTP ile gönderir, Gönderilenler'e kopyalar, kaynağı yanıtlandı işaretler, taslağı siler.
    Web gönderimi ve ajan onayı aynı yolu kullanır."""
    alicilar = (msg.get("To", ""), msg.get("Cc", ""), msg.get("Bcc", ""))
    _posta(istemci.smtp_gonder, h, msg)
    del msg["Bcc"]
    try:
        kopya = istemci.gonderilene_ekle(h, msg.as_bytes())
    except PostaHatasi:
        kopya = False
    if mod in ("yanitla", "tumu") and kaynak_uid:
        try:
            istemci.bayrak(h, kaynak_k, kaynak_uid, "\\Answered")
        except PostaHatasi:
            pass
    if taslak_uid and taslak_k:
        try:
            istemci.kalici_sil(h, taslak_k, taslak_uid)
        except PostaHatasi:
            pass
    _yazisilan_kaydet(kid, *alicilar)
    return {"tamam": True, "gonderilenlere_kopya": kopya}


def _ileti_formu(h, kime, cc, bcc, konu, govde, html, in_reply_to, references, mod, kaynak_k, kaynak_uid,
                 ileti_ek, taslak_k, taslak_uid, taslak_ek, ekler, taslak=False):
    ek = _ek_topla(h, kaynak_k, kaynak_uid if mod == "ilet" else None, ileti_ek, ekler)
    if taslak_uid and taslak_ek:
        ek += _ek_topla(h, taslak_k, taslak_uid, taslak_ek, [])
    return olustur.ileti_olustur(h, kime=kime, cc=cc, bcc=bcc, konu=konu, govde=govde, html=html,
                                 in_reply_to=in_reply_to, references=references, ekler=ek, taslak=taslak)


@r.post("/gonder")
def gonder(hesap_id: int = Form(...), kime: str = Form(...), cc: str = Form(""), bcc: str = Form(""),
           konu: str = Form(""), govde: str = Form(""), html: str = Form(""), in_reply_to: str = Form(""),
           references: str = Form(""), mod: str = Form(""), kaynak_k: str = Form("INBOX"),
           kaynak_uid: int | None = Form(None), ileti_ek: list[int] = Form([]), taslak_k: str = Form(""),
           taslak_uid: int | None = Form(None), taslak_ek: list[int] = Form([]), onay_id: int | None = Form(None),
           ekler: list[UploadFile] = File([]), k=Depends(ben)):
    h = hesap_al(hesap_id, k)
    if not kime.strip():
        raise HTTPException(400, "Alıcı girin.")
    msg = _ileti_formu(h, kime, cc, bcc, konu, govde, html, in_reply_to, references, mod, kaynak_k, kaynak_uid,
                       ileti_ek, taslak_k, taslak_uid, taslak_ek, ekler)
    sonuc = ileti_gonder(h, k["id"], msg, mod, kaynak_k, kaynak_uid, taslak_k, taslak_uid)
    if onay_id:  # ajanın hazırladığı yanıt düzenlenip gönderildi
        db.calistir("UPDATE onaylar SET durum='onaylandi', karar_zamani=now() WHERE id=%s AND kullanici_id=%s "
                    "AND durum='bekliyor'", (onay_id, k["id"]))
    return sonuc


@r.post("/taslak")
def taslak_kaydet(hesap_id: int = Form(...), kime: str = Form(""), cc: str = Form(""), bcc: str = Form(""),
                  konu: str = Form(""), govde: str = Form(""), html: str = Form(""), in_reply_to: str = Form(""),
                  references: str = Form(""), mod: str = Form(""), kaynak_k: str = Form("INBOX"),
                  kaynak_uid: int | None = Form(None), ileti_ek: list[int] = Form([]), taslak_k: str = Form(""),
                  taslak_uid: int | None = Form(None), taslak_ek: list[int] = Form([]),
                  ekler: list[UploadFile] = File([]), k=Depends(ben)):
    h = hesap_al(hesap_id, k)
    msg = _ileti_formu(h, kime, cc, bcc, konu, govde, html, in_reply_to, references, mod, kaynak_k, kaynak_uid,
                       ileti_ek, taslak_k, taslak_uid, taslak_ek, ekler, taslak=True)
    if not _posta(istemci.taslak_ekle, h, msg.as_bytes()):
        raise HTTPException(409, "Bu hesapta Taslaklar klasörü bulunamadı.")
    if taslak_uid and taslak_k:  # eski sürümü kaldır
        try:
            istemci.kalici_sil(h, taslak_k, taslak_uid)
        except PostaHatasi:
            pass
    return {"tamam": True}
