"""Profil ve kullanıcının kendi yapay zekâ anahtarı. Anahtar hiçbir yanıtta açık dönmez."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db, guvenlik
from .giris import kullanici_ozet
from .oturum import ben

r = APIRouter(prefix="/api/profil", tags=["profil"])
# Her kullanıcı kendi sağlayıcısını ve anahtarını seçer. Model adı serbesttir; liste yalnız öneridir.
SAGLAYICILAR = {
    "anthropic": {"ad": "Claude (Anthropic)", "onek": "sk-ant-",
                  "modeller": {"claude-haiku-5-5": "Claude Haiku 5.5 (hızlı, ekonomik)", "claude-sonnet-5-5": "Claude Sonnet 5.5"}},
    "openai": {"ad": "ChatGPT (OpenAI)", "onek": "sk-", "modeller": {"gpt-4.1-mini": "GPT-4.1 mini", "gpt-4.1": "GPT-4.1"}},
    "deepseek": {"ad": "DeepSeek", "onek": "sk-", "modeller": {"deepseek-chat": "DeepSeek Chat", "deepseek-reasoner": "DeepSeek Reasoner"}},
    "gemini": {"ad": "Gemini (Google)", "onek": "", "modeller": {"gemini-3.1-flash-lite": "Gemini 3.1 Flash-Lite", "gemini-2.5-flash": "Gemini 2.5 Flash", "gemini-2.5-pro": "Gemini 2.5 Pro"}},
    "openrouter": {"ad": "OpenRouter (çok model)", "onek": "sk-or-", "modeller": {}},
}


class ProfilGiris(BaseModel):
    ad: str = Field(min_length=1, max_length=120)
    unvan: str = ""
    telefon: str = ""
    imza: str = ""
    rehberde_goster: bool = True
    dil: Literal["tr", "en"] | None = None      # None: değişmez


@r.put("")
def profil_kaydet(v: ProfilGiris, k=Depends(ben)):
    db.calistir("UPDATE kullanicilar SET ad=%s, unvan=%s, telefon=%s, imza=%s, rehberde_goster=%s, dil=coalesce(%s, dil) WHERE id=%s",
                (v.ad.strip(), v.unvan.strip(), v.telefon.strip(), v.imza, v.rehberde_goster, v.dil, k["id"]))
    db.calistir("UPDATE hesaplar SET ad=%s WHERE kullanici_id=%s AND birincil", (v.ad.strip(), k["id"]))
    from .. import depo
    return kullanici_ozet(depo.kullanici(k["id"]))


class DilGiris(BaseModel):
    dil: Literal["tr", "en"]


@r.put("/dil")
def dil_kaydet(v: DilGiris, k=Depends(ben)):
    db.calistir("UPDATE kullanicilar SET dil=%s WHERE id=%s", (v.dil, k["id"]))
    return {"dil": v.dil}


def _ai(kid: int) -> dict:
    a = db.tek("SELECT * FROM ai_ayarlari WHERE kullanici_id=%s", (kid,)) or {}
    harcama = db.tek("SELECT coalesce(sum(tutar_usd),0) AS tutar, count(*) AS istek FROM ai_kullanim "
                     "WHERE kullanici_id=%s AND zaman >= date_trunc('month', now())", (kid,))
    return {"bagli": bool(a.get("anahtar_enc")), "son4": a.get("anahtar_son4", ""), "baglanti": a.get("baglanti"),
            "saglayici": a.get("saglayici", "anthropic"), "model": a.get("model", "claude-haiku-5-5"),
            "aylik_sinir": float(a.get("aylik_sinir", 10)), "maske": a.get("maske", True),
            "bu_ay_usd": float(harcama["tutar"]), "bu_ay_istek": harcama["istek"], "saglayicilar": SAGLAYICILAR}


@r.get("/yapay-zeka")
def ai_oku(k=Depends(ben)):
    return _ai(k["id"])


class AiGiris(BaseModel):
    anahtar: str = ""        # boşsa değişmez
    saglayici: str = "anthropic"
    model: str = Field("claude-haiku-5-5", min_length=1, max_length=120)
    aylik_sinir: float = Field(10, ge=0, le=10000)
    maske: bool = True


@r.put("/yapay-zeka")
def ai_kaydet(v: AiGiris, k=Depends(ben)):
    sag = SAGLAYICILAR.get(v.saglayici)
    if not sag:
        raise HTTPException(400, "Bilinmeyen sağlayıcı")
    anahtar = v.anahtar.strip()
    if anahtar and (len(anahtar) < 20 or not anahtar.startswith(sag["onek"])):
        raise HTTPException(400, f"{sag['ad']} anahtarı geçersiz görünüyor" + (f" ({sag['onek']} ile başlar)." if sag["onek"] else "."))
    with db.baglanti() as c:
        eski = c.execute("SELECT saglayici, anahtar_enc FROM ai_ayarlari WHERE kullanici_id=%s", (k["id"],)).fetchone()
        if eski and eski["anahtar_enc"] and eski["saglayici"] != v.saglayici and not anahtar:
            raise HTTPException(400, f"{sag['ad']} için anahtarınızı girin (anahtar sağlayıcıya özeldir).")
        c.execute("INSERT INTO ai_ayarlari (kullanici_id, saglayici, model, aylik_sinir, maske) VALUES (%s,%s,%s,%s,%s) "
                  "ON CONFLICT (kullanici_id) DO UPDATE SET saglayici=excluded.saglayici, model=excluded.model, "
                  "aylik_sinir=excluded.aylik_sinir, maske=excluded.maske",
                  (k["id"], v.saglayici, v.model.strip(), v.aylik_sinir, v.maske))
        if anahtar:
            c.execute("UPDATE ai_ayarlari SET anahtar_enc=%s, anahtar_son4=%s, baglanti=now() WHERE kullanici_id=%s",
                      (guvenlik.sifrele(anahtar), anahtar[-4:], k["id"]))
    return _ai(k["id"])


@r.delete("/yapay-zeka/anahtar")
def ai_anahtar_sil(k=Depends(ben)):
    db.calistir("UPDATE ai_ayarlari SET anahtar_enc=NULL, anahtar_son4='', baglanti=NULL WHERE kullanici_id=%s", (k["id"],))
    return _ai(k["id"])
