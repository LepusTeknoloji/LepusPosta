"""Yapay zekâ istek kaydı: her sağlayıcı çağrısı bir satır. Mesaj metinleri ve araç girdileri KAYDEDİLMEZ (başkalarının
postası yöneticiye açılmasın); yalnız rol, uzunluk, araç adı. Kayıt hatası asıl işi durdurmaz."""
import json
import logging

from psycopg.types.json import Jsonb

from .. import db

log = logging.getLogger("yz")
SAKLAMA_GUN = 30


def _uzunluk(d) -> int:
    return 0 if d is None else len(d) if isinstance(d, str) else len(json.dumps(d, ensure_ascii=False, default=str))


def _al(b, ad):
    return b.get(ad) if isinstance(b, dict) else getattr(b, ad, None)


def yapi(sistem: str, mesajlar: list[dict], araclar: list[str]) -> dict:
    """İsteğin metinsiz özeti: [{rol, karakter, araclar}]"""
    satirlar = [{"rol": "system", "karakter": len(sistem), "araclar": []}]
    for m in mesajlar:
        if m["role"] == "system":
            continue
        icerik, n, cagri = m.get("content"), 0, []
        if isinstance(icerik, list):                         # Claude blokları
            for b in icerik:
                if _al(b, "type") == "tool_use":
                    cagri.append(_al(b, "name"))
                else:
                    n += _uzunluk(_al(b, "text") or _al(b, "content") or "")
        else:
            n = _uzunluk(icerik)
        cagri += [c["function"]["name"] for c in m.get("tool_calls") or []]
        satirlar.append({"rol": m["role"], "karakter": n, "araclar": cagri})
    return {"mesajlar": satirlar, "araclar": araclar}


def hata_ayrintisi(e: Exception, anahtar: str) -> tuple[int | None, str]:
    """(HTTP durumu, ham yanıt) — sağlayıcı SDK'sının hatasından."""
    neden = e.__cause__ or e
    yanit = getattr(neden, "response", None)
    metin = ""
    if yanit is not None:
        try:
            metin = yanit.text
        except Exception:
            metin = ""
    metin = metin or str(neden)
    if anahtar:
        metin = metin.replace(anahtar, "***")
    return getattr(neden, "status_code", None), metin.replace("\x00", "")[:4000]


def yaz(ayar: dict, **s):
    try:
        db.calistir(
            "INSERT INTO yz_istekler (kullanici_id, is_turu, saglayici, model, adim, sure_ms, giris_token, cikis_token, "
            "tutar_usd, basarili, http_durum, hata, hata_yaniti, yapi, ajan_id, calisma_id) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (ayar.get("kid") or None, s["is_turu"], ayar["saglayici"], ayar["model"], s["adim"], s["sure_ms"], s["girdi"],
             s["cikti"], s["tutar"], s["hata"] is None, s["http_durum"], s["hata"], s["hata_yaniti"], Jsonb(s["yapi"]),
             s["ajan_id"], s["calisma_id"]))
    except Exception:
        log.exception("Yapay zekâ istek kaydı yazılamadı")


def temizle() -> int:
    return db.calistir("DELETE FROM yz_istekler WHERE zaman < now() - make_interval(days => %s)", (SAKLAMA_GUN,))
