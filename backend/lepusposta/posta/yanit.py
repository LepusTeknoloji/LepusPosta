"""Yanıtla / tümünü yanıtla / ilet için alanlar (alıcılar, konu, başlıklar, alıntı). Web ve ajanlar ortak kullanır."""
import re
from email.utils import formataddr, getaddresses

from . import olustur


def adresler(*metinler, haric=()):
    goruldu, sonuc = {x.lower() for x in haric}, []
    for ad, ep in getaddresses([t for t in metinler if t]):
        if ep and ep.lower() not in goruldu:
            goruldu.add(ep.lower())
            sonuc.append(formataddr((ad, ep)) if ad else ep)
    return ", ".join(sonuc)


def _metin(m):
    return m["duz"] or re.sub(r"<[^>]+>", "", m["html"] or "")


def yanit_alanlari(h: dict, kullanici: dict, m: dict, klasor: str, uid: int, mod: str = "yanitla") -> dict:
    """m: istemci.coz çıktısı. ValueError: bilinmeyen mod."""
    konu, tarih = m["konu"], (m["tarih"].strftime("%d.%m.%Y %H:%M") if m["tarih"] else "")
    v = {"hesap_id": h["id"], "kime": "", "cc": "", "konu": konu, "govde": "", "in_reply_to": "", "references": "",
         "kaynak_k": klasor, "kaynak_uid": uid, "mod": mod, "ileti_ekleri": []}
    en = kullanici.get("dil") == "en"
    kimden, kime_e, tarih_e, konu_e = ("From", "To", "Date", "Subject") if en else ("Kimden", "Kime", "Tarih", "Konu")
    iletilen = "---------- Forwarded message ----------" if en else "---------- İletilen ileti ----------"
    yazdi = f"On {tarih}, {m['kimden']} wrote:" if en else f"{tarih} tarihinde {m['kimden']} yazdı:"
    asil = olustur.govde_ic(m["html"]) if m["html"] else olustur.metin_html(m["duz"])
    if mod in ("yanitla", "tumu"):
        v["kime"] = m["yanit_adresi"] or m["kimden"]
        if mod == "tumu":
            kime_ep = {ep for _, ep in getaddresses([v["kime"]])}
            v["cc"] = adresler(m["kime"], m["cc"], haric={h["email"], *kime_ep})
        v["konu"] = konu if konu.lower().startswith(("re:", "ynt:")) else "Re: " + konu
        v["govde"] = f"\n\n{yazdi}\n" + "\n".join("> " + s for s in _metin(m).splitlines())
        v["in_reply_to"] = m["message_id"]
        v["references"] = (m["references"] + " " + m["message_id"]).strip()
        v["html"] = (f"<p></p><p>{olustur.metin_html(yazdi)}</p>"
                     f"<blockquote>{asil}</blockquote>")
    elif mod == "ilet":
        v["konu"] = konu if konu.lower().startswith(("fwd:", "ilt:")) else "Fwd: " + konu
        v["govde"] = (f"\n\n{iletilen}\n{kimden}: {m['kimden']}\n{kime_e}: {m['kime']}\n"
                      f"{tarih_e}: {tarih}\n{konu_e}: {konu}\n\n" + _metin(m))
        v["ileti_ekleri"] = m["ekler"]
        v["html"] = (f"<p></p><p>{iletilen}<br>"
                     f"{kimden}: {olustur.metin_html(m['kimden'])}<br>{kime_e}: {olustur.metin_html(m['kime'])}<br>"
                     f"{tarih_e}: {olustur.metin_html(tarih)}<br>{konu_e}: {olustur.metin_html(konu)}</p>{asil}")
    else:
        raise ValueError("Bilinmeyen yanıt türü")
    if kullanici.get("imza"):
        v["govde"] = f"\n\n-- \n{kullanici['imza']}" + v["govde"]
        v["html"] = f"<p></p><p>-- <br>{olustur.metin_html(kullanici['imza'])}</p>" + v["html"]
    return v
