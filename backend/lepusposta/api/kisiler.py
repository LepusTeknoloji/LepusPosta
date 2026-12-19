"""Adres defteri: kişilerim, firma rehberi (aynı alan adı), sık yazışılanlar, alıcı önerisi, vCard."""
import re

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .. import db
from .oturum import ben

r = APIRouter(prefix="/api/kisiler", tags=["adres defteri"])
CEVRIMICI_DK = 10


class KisiGiris(BaseModel):
    ad: str = ""
    email: str = Field(min_length=3)
    telefon: str = ""
    firma: str = ""
    unvan: str = ""
    etiket: str = ""
    notlar: str = ""


def _email(s: str) -> str:
    s = s.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", s):
        raise HTTPException(400, "Geçerli bir e-posta adresi girin.")
    return s


def _alan(k: dict) -> str:
    return k["email"].rsplit("@", 1)[1]


def _ara(q: str) -> str:
    return "%" + q.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


@r.get("")
def kisilerim(q: str = "", k=Depends(ben)):
    return db.sorgu("SELECT * FROM kisiler WHERE kullanici_id=%s AND (ad ILIKE %s OR email ILIKE %s OR firma ILIKE %s) "
                    "ORDER BY lower(ad), email", (k["id"], _ara(q), _ara(q), _ara(q)))


@r.get("/rehber")
def rehber(q: str = "", k=Depends(ben)):
    """Aynı alan adıyla giriş yapmış, etkin kullanıcılar."""
    return db.sorgu(
        "SELECT id, ad, email, CASE WHEN rehberde_goster THEN unvan ELSE '' END AS unvan, "
        "CASE WHEN rehberde_goster THEN telefon ELSE '' END AS telefon, "
        "coalesce(son_etkinlik > now() - make_interval(mins => %s), false) AS cevrimici "
        "FROM kullanicilar WHERE aktif AND split_part(email, '@', 2)=%s AND (ad ILIKE %s OR email ILIKE %s) "
        "ORDER BY lower(ad)", (CEVRIMICI_DK, _alan(k), _ara(q), _ara(q)))


@r.get("/sik")
def sik_yazisilanlar(q: str = "", k=Depends(ben)):
    return db.sorgu("SELECT email, ad, sayi, son FROM yazisilanlar WHERE kullanici_id=%s AND (ad ILIKE %s OR email ILIKE %s) "
                    "ORDER BY sayi DESC, son DESC LIMIT 50", (k["id"], _ara(q), _ara(q)))


@r.get("/sayilar")
def sayilar(k=Depends(ben)):
    return db.tek(
        "SELECT (SELECT count(*) FROM kisiler WHERE kullanici_id=%(k)s) AS kisilerim, "
        "(SELECT count(*) FROM kullanicilar WHERE aktif AND split_part(email,'@',2)=%(a)s) AS rehber, "
        "(SELECT count(*) FROM yazisilanlar WHERE kullanici_id=%(k)s) AS sik", {"k": k["id"], "a": _alan(k)})


@r.get("/oneri")
def oneri(q: str, k=Depends(ben)):
    """Kime/Bilgi alanında yazarken: her gruptan en çok 5 öneri; aynı adres bir kez."""
    if len(q.strip()) < 1:
        return []
    a = _ara(q)
    gruplar = [
        ("Firma rehberi", db.sorgu("SELECT ad, email FROM kullanicilar WHERE aktif AND id<>%s AND split_part(email,'@',2)=%s "
                                   "AND (ad ILIKE %s OR email ILIKE %s) ORDER BY lower(ad) LIMIT 5",
                                   (k["id"], _alan(k), a, a))),
        ("Kişilerim", db.sorgu("SELECT ad, email FROM kisiler WHERE kullanici_id=%s AND (ad ILIKE %s OR email ILIKE %s "
                               "OR firma ILIKE %s) ORDER BY lower(ad) LIMIT 5", (k["id"], a, a, a))),
        ("Sık yazışılanlar", db.sorgu("SELECT ad, email, son FROM yazisilanlar WHERE kullanici_id=%s AND "
                                      "(ad ILIKE %s OR email ILIKE %s) ORDER BY sayi DESC, son DESC LIMIT 5",
                                      (k["id"], a, a))),
    ]
    goruldu, sonuc = set(), []
    for grup, satirlar in gruplar:
        for s in satirlar:
            if s["email"] not in goruldu:
                goruldu.add(s["email"])
                sonuc.append({"grup": grup, **s})
    return sonuc


@r.post("")
def ekle(v: KisiGiris, k=Depends(ben)):
    d = v.model_dump() | {"email": _email(v.email)}
    with db.baglanti() as c:
        if c.execute("SELECT 1 FROM kisiler WHERE kullanici_id=%s AND email=%s", (k["id"], d["email"])).fetchone():
            raise HTTPException(409, "Bu adres zaten kişilerinizde.")
        return c.execute(f"INSERT INTO kisiler (kullanici_id, {', '.join(d)}) VALUES (%s, {', '.join(['%s'] * len(d))}) "
                         "RETURNING id", (k["id"], *d.values())).fetchone()


@r.put("/{kid}")
def degistir(kid: int, v: KisiGiris, k=Depends(ben)):
    d = v.model_dump() | {"email": _email(v.email)}
    if not db.calistir(f"UPDATE kisiler SET {', '.join(a + '=%s' for a in d)} WHERE id=%s AND kullanici_id=%s",
                       (*d.values(), kid, k["id"])):
        raise HTTPException(404, "Kişi bulunamadı")
    return {"tamam": True}


@r.delete("/{kid}")
def sil(kid: int, k=Depends(ben)):
    if not db.calistir("DELETE FROM kisiler WHERE id=%s AND kullanici_id=%s", (kid, k["id"])):
        raise HTTPException(404, "Kişi bulunamadı")
    return {"tamam": True}


# ---------------------------------------------------------------- vCard
def _vcf_kac(s: str) -> str:
    return s.replace("\\", "\\\\").replace(",", "\\,").replace(";", "\\;").replace("\n", "\\n")


def _vcf_coz(s: str) -> str:
    return re.sub(r"\\([\\,;nN])", lambda m: "\n" if m.group(1) in "nN" else m.group(1), s)


def vcard_oku(metin: str) -> list[dict]:
    metin = re.sub(r"\r?\n[ \t]", "", metin)  # katlanmış satırları birleştir
    kisiler = []
    for blok in re.findall(r"BEGIN:VCARD(.*?)END:VCARD", metin, re.S | re.I):
        k = {"ad": "", "email": "", "telefon": "", "firma": "", "unvan": "", "notlar": ""}
        for satir in blok.splitlines():
            if ":" not in satir:
                continue
            ad, deger = satir.split(":", 1)
            ad = ad.split(";")[0].split(".")[-1].upper()
            deger = _vcf_coz(deger.strip())
            if ad == "FN":
                k["ad"] = deger
            elif ad == "EMAIL" and not k["email"]:
                k["email"] = deger.lower()
            elif ad == "TEL" and not k["telefon"]:
                k["telefon"] = deger
            elif ad == "ORG":
                k["firma"] = deger.split(";")[0]
            elif ad == "TITLE":
                k["unvan"] = deger
            elif ad == "NOTE":
                k["notlar"] = deger
        if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", k["email"]):
            kisiler.append(k)
    return kisiler


@r.post("/vcard")
def vcard_ice_aktar(dosya: UploadFile = File(...), k=Depends(ben)):
    kisiler = vcard_oku(dosya.file.read(5_000_000).decode("utf-8", "replace"))
    eklenen = 0
    with db.baglanti() as c:
        for x in kisiler:
            eklenen += c.execute(
                "INSERT INTO kisiler (kullanici_id, ad, email, telefon, firma, unvan, notlar) VALUES (%s,%s,%s,%s,%s,%s,%s) "
                "ON CONFLICT (kullanici_id, email) DO NOTHING",
                (k["id"], x["ad"], x["email"], x["telefon"], x["firma"], x["unvan"], x["notlar"])).rowcount
    return {"okunan": len(kisiler), "eklenen": eklenen}


@r.get("/vcard")
def vcard_disa_aktar(k=Depends(ben)):
    parcalar = []
    for x in db.sorgu("SELECT * FROM kisiler WHERE kullanici_id=%s ORDER BY lower(ad)", (k["id"],)):
        s = ["BEGIN:VCARD", "VERSION:3.0", f"FN:{_vcf_kac(x['ad'] or x['email'])}", f"EMAIL;TYPE=INTERNET:{x['email']}"]
        if x["telefon"]:
            s.append(f"TEL:{_vcf_kac(x['telefon'])}")
        if x["firma"]:
            s.append(f"ORG:{_vcf_kac(x['firma'])}")
        if x["unvan"]:
            s.append(f"TITLE:{_vcf_kac(x['unvan'])}")
        if x["notlar"]:
            s.append(f"NOTE:{_vcf_kac(x['notlar'])}")
        parcalar.append("\r\n".join(s + ["END:VCARD"]))
    return Response("\r\n".join(parcalar) + "\r\n", media_type="text/vcard",
                    headers={"Content-Disposition": "attachment; filename=kisiler.vcf"})
