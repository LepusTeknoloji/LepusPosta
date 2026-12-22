"""Telefon uygulamasının uçları. Giriş ekranı telefonda (native); sonrası web arayüzü (WebView).

Akış: /api/mobil/giris (e-posta şifresi) ya da /api/mobil/yenile (telefondaki anahtar, parmak izinden sonra)
→ 60 sn geçerli, tek kullanımlık geçiş kodu → WebView /api/mobil/gir'i X-Lepus-Gecis başlığıyla açar,
oturum çerezi yazılır. Telefondaki anahtar her yenilemede değişir; sunucuda yalnız özeti durur."""
import hashlib
import secrets

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from .. import db, depo
from .giris import dogrula
from .oturum import cerez_yaz

r = APIRouter(prefix="/api/mobil", tags=["telefon"])
GECIS_SN = 60


def _ozet(s: str) -> str:
    return hashlib.sha256(s.encode()).hexdigest()


class Cihaz(BaseModel):
    ad: str = Field("", max_length=100)
    platform: str = Field("android", max_length=20)
    surum: str = Field("", max_length=20)


class MobilGiris(BaseModel):
    email: str
    sifre: str
    cihaz: Cihaz = Cihaz()
    push_token: str | None = Field(None, max_length=4096)
    bildirim: bool = True


class Yenile(BaseModel):
    anahtar: str = Field(max_length=200)
    push_token: str | None = Field(None, max_length=4096)
    bildirim: bool | None = None


class Anahtar(BaseModel):
    anahtar: str = Field(max_length=200)


def _yanit(k: dict, anahtar: str) -> dict:
    gecis = secrets.token_urlsafe(32)
    with db.baglanti() as c:
        c.execute("DELETE FROM mobil_gecis WHERE bitis < now()")
        c.execute("INSERT INTO mobil_gecis (ozet, kullanici_id, bitis) VALUES (%s,%s, now() + make_interval(secs => %s))",
                  (_ozet(gecis), k["id"], GECIS_SN))
    return {"gecis": gecis, "anahtar": anahtar, "kullanici": {"email": k["email"], "ad": k["ad"]},
            "hesaplar": [{"id": h["id"], "email": h["email"], "ad": h["ad"]} for h in depo.hesaplar(k["id"]) if h["sifre_var"]]}


def _token_bosalt(c, token: str | None, haric: int = 0):
    # Aynı telefon yeniden giriş yaptıysa eski kayıt bildirim almasın (belirteç tek kayıtta durur)
    if token:
        c.execute("UPDATE mobil_cihazlar SET push_token=NULL WHERE push_token=%s AND id<>%s", (token, haric))


@r.post("/giris")
def giris(g: MobilGiris, request: Request):
    k = dogrula(g.email, g.sifre, request)
    anahtar = secrets.token_urlsafe(32)
    with db.baglanti() as c:
        _token_bosalt(c, g.push_token)
        c.execute("INSERT INTO mobil_cihazlar (kullanici_id, ad, platform, surum, anahtar_ozet, push_token, bildirim) "
                  "VALUES (%s,%s,%s,%s,%s,%s,%s)",
                  (k["id"], g.cihaz.ad, g.cihaz.platform, g.cihaz.surum, _ozet(anahtar), g.push_token, g.bildirim))
    return _yanit(k, anahtar)


@r.post("/yenile")
def yenile(y: Yenile):
    yeni = secrets.token_urlsafe(32)
    with db.baglanti() as c:
        d = c.execute("SELECT d.id, d.kullanici_id, d.push_token, d.bildirim FROM mobil_cihazlar d JOIN kullanicilar k "
                      "ON k.id=d.kullanici_id AND k.aktif WHERE d.anahtar_ozet=%s FOR UPDATE OF d", (_ozet(y.anahtar),)).fetchone()
        if not d:
            raise HTTPException(401, "Bu telefonun kaydı geçerli değil. Şifrenizle yeniden giriş yapın.")
        token = y.push_token if y.push_token is not None else d["push_token"]
        _token_bosalt(c, token, d["id"])
        c.execute("UPDATE mobil_cihazlar SET anahtar_ozet=%s, push_token=%s, bildirim=%s, son_kullanim=now() WHERE id=%s",
                  (_ozet(yeni), token, d["bildirim"] if y.bildirim is None else y.bildirim, d["id"]))
    return _yanit(depo.kullanici(d["kullanici_id"]), yeni)


@r.post("/cikis")
def cikis(a: Anahtar):
    db.calistir("DELETE FROM mobil_cihazlar WHERE anahtar_ozet=%s", (_ozet(a.anahtar),))
    return {"tamam": True}


@r.get("/gir", include_in_schema=False)
def gir(request: Request, sonra: str = "/posta"):
    kod = request.headers.get("x-lepus-gecis", "")
    with db.baglanti() as c:
        g = c.execute("DELETE FROM mobil_gecis WHERE ozet=%s RETURNING kullanici_id, bitis > now() AS gecerli",
                      (_ozet(kod),)).fetchone() if kod else None
    k = depo.kullanici(g["kullanici_id"]) if g and g["gecerli"] else None
    if not k or not k["aktif"]:
        return RedirectResponse("/", status_code=303)
    if not sonra.startswith("/") or sonra[1:2] in ("/", "\\") or sonra.startswith("/api/") or any(ord(x) < 32 for x in sonra):
        sonra = "/posta"
    y = RedirectResponse(sonra, status_code=303)
    cerez_yaz(y, k["id"], k["oturum_surum"], True)
    return y
