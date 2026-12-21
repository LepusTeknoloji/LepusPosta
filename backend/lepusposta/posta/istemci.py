"""IMAP okuma + SMTP gönderme."""
import base64
import binascii
import email
import html as html_mod
import imaplib
import quopri
import re
import smtplib
import ssl
import time
from contextlib import contextmanager
from email import policy
from email.utils import parsedate_to_datetime, getaddresses

from . import utf7

imaplib._MAXLINE = 10_000_000

SAYFA = 50
_klasor_onbellek: dict[int, tuple[float, list]] = {}


class PostaHatasi(Exception):
    pass


def _ctx(h) -> ssl.SSLContext:
    ctx = ssl.create_default_context()
    if not h["ad_denetimi"]:
        # Sertifika zinciri doğrulanır; yalnız ad (mail.x ↔ x) eşleşmesi aranmaz.
        ctx.check_hostname = False
    return ctx


def _q(ad: str) -> str:
    return '"' + ad.replace("\\", "\\\\").replace('"', '\\"') + '"'


@contextmanager
def imap(h):
    if not h.get("sifre"):
        raise PostaHatasi(f"{h['email']} için şifre girilmemiş (Hesaplar ekranı).")
    try:
        if int(h["imap_port"]) == 993:
            m = imaplib.IMAP4_SSL(h["imap_host"], int(h["imap_port"]), ssl_context=_ctx(h), timeout=30)
        else:
            m = imaplib.IMAP4(h["imap_host"], int(h["imap_port"]), timeout=30)
            m.starttls(ssl_context=_ctx(h))
        m.login(h["kullanici"], h["sifre"])
    except imaplib.IMAP4.error as e:
        raise PostaHatasi(f"{h['email']}: IMAP girişi başarısız ({e})") from e
    except (OSError, ssl.SSLError) as e:
        raise PostaHatasi(f"{h['email']}: IMAP sunucusuna bağlanılamadı ({e})") from e
    try:
        yield m
    finally:
        try:
            m.logout()
        except Exception:
            pass


def smtp_gonder(h, msg):
    try:
        port = int(h["smtp_port"])
        if port == 465:
            s = smtplib.SMTP_SSL(h["smtp_host"], port, context=_ctx(h), timeout=30)
        else:
            s = smtplib.SMTP(h["smtp_host"], port, timeout=30)
            s.starttls(context=_ctx(h))
        with s:
            s.login(h["kullanici"], h["sifre"])
            s.send_message(msg)
    except smtplib.SMTPException as e:
        raise PostaHatasi(f"{h['email']}: gönderilemedi ({e})") from e
    except (OSError, ssl.SSLError) as e:
        raise PostaHatasi(f"{h['email']}: SMTP sunucusuna bağlanılamadı ({e})") from e


# ---------------------------------------------------------------- klasörler
_LIST_RE = re.compile(rb'\((?P<f>[^)]*)\) (?P<d>"(?:[^"\\]|\\.)*"|NIL) (?P<n>.*)$')

OZEL = {"\\Sent": "gonderilen", "\\Trash": "cop", "\\Drafts": "taslak", "\\Junk": "spam", "\\Archive": "arsiv"}
AD_TAHMIN = {
    "gonderilen": ("sent", "sent items", "sent messages", "gönderilmiş", "gönderilenler", "gonderilmis"),
    "cop": ("trash", "deleted items", "deleted messages", "çöp", "çöp kutusu", "silinmiş"),
    "taslak": ("drafts", "taslaklar"),
    "spam": ("spam", "junk", "junk e-mail", "istenmeyen"),
    "arsiv": ("archive", "archives", "arşiv", "arsiv"),
}
SIRA = {"INBOX": 0, "taslak": 1, "gonderilen": 2, "arsiv": 3, "spam": 4, "cop": 5}
GOSTERIM = {"INBOX": "Gelen Kutusu", "gonderilen": "Gönderilenler", "cop": "Çöp", "taslak": "Taslaklar",
            "spam": "İstenmeyen", "arsiv": "Arşiv"}


def klasorler(h, tazele=False):
    an = time.time()
    if not tazele and h["id"] in _klasor_onbellek and an - _klasor_onbellek[h["id"]][0] < 300:
        return _klasor_onbellek[h["id"]][1]
    with imap(h) as m:
        typ, veri = m.list()
    sonuc = []
    for oge in veri or []:
        if oge is None:
            continue
        if isinstance(oge, tuple):
            satir, ad_ham = oge[0], oge[1]
            mm = _LIST_RE.match(satir.rsplit(b" {", 1)[0] + b" X")
            if not mm:
                continue
            ad = ad_ham.decode("utf-8", "replace")
        else:
            mm = _LIST_RE.match(oge)
            if not mm:
                continue
            ad = mm.group("n").decode("utf-8", "replace")
            if ad.startswith('"') and ad.endswith('"'):
                ad = ad[1:-1].replace('\\"', '"').replace("\\\\", "\\")
        bayraklar = mm.group("f").decode()
        if "\\Noselect" in bayraklar or "\\NonExistent" in bayraklar:
            continue
        d = mm.group("d").decode().strip('"')
        gorunen = utf7.coz(ad)
        tur = None
        if ad.upper() == "INBOX":
            tur = "INBOX"
        for b, t in OZEL.items():
            if b in bayraklar:
                tur = t
        if tur is None:
            son = gorunen.split(d)[-1].lower() if d and d != "NIL" else gorunen.lower()
            for t, adlar in AD_TAHMIN.items():
                if son in adlar:
                    tur = t
        etiket = GOSTERIM.get(tur) or (gorunen[6:] if gorunen.upper().startswith("INBOX" + d) and d else gorunen)
        if d and not GOSTERIM.get(tur):
            etiket = etiket.replace(d, " / ")
        sonuc.append({"ad": ad, "gorunen": gorunen, "etiket": etiket, "tur": tur, "d": d if d != "NIL" else ""})
    # Aynı türden ikincisi varsa yalnız ilki "özel" sayılır.
    goruldu = set()
    for k in sonuc:
        if k["tur"] in goruldu:
            k["tur"] = None
            k["etiket"] = k["gorunen"]
        elif k["tur"]:
            goruldu.add(k["tur"])
    sonuc.sort(key=lambda k: (SIRA.get(k["tur"], 9), k["etiket"].lower()))
    _klasor_onbellek[h["id"]] = (an, sonuc)
    return sonuc


def ozel_klasor(h, tur):
    for k in klasorler(h):
        if k["tur"] == tur:
            return k["ad"]
    return None


def spam_klasoru(h) -> str:
    """Hesabın İstenmeyen (Junk) klasörü; sunucuda yoksa "Junk" adıyla oluşturulur."""
    return ozel_klasor(h, "spam") or (klasor_olustur(h, "Junk") and ozel_klasor(h, "spam")) or ""


# ---------------------------------------------------------------- liste
def _baslik(msg, ad):
    try:
        return str(msg.get(ad, "") or "")
    except Exception:
        return ""


def _parcala_fetch(veri):
    """imaplib fetch cevabını (meta, literal) çiftlerine çevirir; literal sonrası meta da eklenir."""
    sonuc = []
    i = 0
    while i < len(veri):
        oge = veri[i]
        if isinstance(oge, tuple):
            meta, govde = oge[0], oge[1]
            if i + 1 < len(veri) and isinstance(veri[i + 1], bytes):
                meta += veri[i + 1]
                i += 1
            sonuc.append((meta, govde))
        i += 1
    return sonuc


def _kisi(adres: str) -> str:
    adlar = getaddresses([adres])
    if not adlar:
        return adres
    ad, ep = adlar[0]
    return ad or ep or adres


def _adres(adres: str) -> str:
    """Başlıktaki ilk e-posta adresi (küçük harf); kural önerisi için."""
    adlar = getaddresses([adres])
    return adlar[0][1].lower() if adlar and "@" in adlar[0][1] else ""


def _arama(m, ust: list, metin: str = "", metin_alani: str = "TEXT"):
    """UID SEARCH; Türkçe karakterli metin literal olarak en sona eklenir."""
    if not metin:
        return m.uid("SEARCH", *ust) if ust else m.uid("SEARCH", "ALL")
    try:
        metin.encode("ascii")
        return m.uid("SEARCH", *ust, metin_alani, _q(metin))
    except UnicodeEncodeError:
        m.literal = metin.encode("utf-8")
        return m.uid("SEARCH", "CHARSET", "UTF-8", *ust, metin_alani)


def liste(h, klasor="INBOX", sayfa=1, arama="", etiket=""):
    with imap(h) as m:
        typ, _ = m.select(_q(klasor), readonly=True)
        if typ != "OK":
            raise PostaHatasi(f"Klasör açılamadı: {utf7.coz(klasor)}")
        typ, veri = _arama(m, ["KEYWORD", etiket] if etiket else [], arama)
        uidler = sorted(int(x) for x in (veri[0] or b"").split())
        toplam = len(uidler)
        bas = max(0, toplam - sayfa * SAYFA)
        son = max(0, toplam - (sayfa - 1) * SAYFA)
        secilen = uidler[bas:son]
        mesajlar = []
        if secilen:
            typ, veri = m.uid(
                "FETCH", ",".join(map(str, secilen)),
                "(UID FLAGS RFC822.SIZE BODYSTRUCTURE BODY.PEEK[HEADER.FIELDS (FROM TO SUBJECT DATE CONTENT-TYPE CONTENT-TRANSFER-ENCODING)])",
            )
            basliklar = {}
            for meta, govde in _parcala_fetch(veri):
                u = re.search(rb"UID (\d+)", meta)
                if not u:
                    continue
                f = re.search(rb"FLAGS \(([^)]*)\)", meta)
                bayrak = f.group(1).decode() if f else ""
                msg = email.message_from_bytes(govde, policy=policy.default)
                basliklar[int(u.group(1))] = govde
                try:
                    tarih = parsedate_to_datetime(_baslik(msg, "Date"))
                except Exception:
                    tarih = None
                ust = meta.lower()
                mesajlar.append({
                    "uid": int(u.group(1)),
                    "kimden": _kisi(_baslik(msg, "From")),
                    "kimden_adres": _adres(_baslik(msg, "From")),
                    "kime": _kisi(_baslik(msg, "To")),
                    "konu": _baslik(msg, "Subject") or "(konu yok)",
                    "tarih": tarih,
                    "okundu": "\\Seen" in bayrak,
                    "yanitlandi": "\\Answered" in bayrak,
                    "ekli": b'"attachment"' in ust or b'"name"' in ust,
                    "davet": b'"calendar"' in ust,
                    "etiketler": [b for b in bayrak.split() if b.startswith("lepus_e")],
                    "onizleme": "",
                })
            # Önizleme: her postanın gövdesinin ilk ~2 KB'ı (tek ek istek)
            try:
                typ, veri = m.uid("FETCH", ",".join(map(str, secilen)), f"(UID BODY.PEEK[TEXT]<0.{ONIZLEME_BAYT}>)")
                parcalar = {}
                for meta, govde in _parcala_fetch(veri):
                    u = re.search(rb"UID (\d+)", meta)
                    if u:
                        parcalar[int(u.group(1))] = govde
                for x in mesajlar:
                    if x["uid"] in parcalar:
                        x["onizleme"] = onizleme(basliklar.get(x["uid"], b""), parcalar[x["uid"]])
            except (imaplib.IMAP4.error, OSError):
                pass
        mesajlar.sort(key=lambda x: x["uid"], reverse=True)
        return {"mesajlar": mesajlar, "toplam": toplam, "sayfa": sayfa,
                "sayfa_sayisi": max(1, (toplam + SAYFA - 1) // SAYFA)}


ONIZLEME_BAYT = 2048
_BOSLUK = re.compile(r"\s+")
_ETIKET = re.compile(r"<(script|style|head)\b.*?</\1\s*>|<[^>]*>", re.S | re.I)


def _cozum(veri: bytes, cte: str, charset: str) -> str:
    cte = (cte or "").lower().strip()
    if cte == "base64":
        temiz = re.sub(rb"[^A-Za-z0-9+/=]", b"", veri)
        temiz = temiz[: len(temiz) // 4 * 4]
        try:
            veri = base64.b64decode(temiz)
        except (binascii.Error, ValueError):
            return ""
    elif cte == "quoted-printable":
        veri = quopri.decodestring(veri.rsplit(b"=", 1)[0] if veri.rstrip().endswith(b"=") else veri)
    try:
        return veri.decode(charset or "utf-8", errors="replace")
    except LookupError:
        return veri.decode("utf-8", errors="replace")


def onizleme(baslik: bytes, govde: bytes, uzunluk: int = 200) -> str:
    """Kesik gövdeden düz metin önizleme: çok parçalıysa ilk metin parçası, HTML ise etiketsiz."""
    try:
        msg = email.message_from_bytes(baslik.rstrip(b"\r\n") + b"\r\n\r\n" + govde)
        parca = None
        for p in msg.walk():
            if p.get_content_maintype() == "text" and not p.get_filename():
                if p.get_content_subtype() == "plain":
                    parca = p
                    break
                parca = parca or p
        if parca is None:
            return ""
        ham = parca.get_payload(decode=False)
        if isinstance(ham, list):
            return ""
        cte = str(parca.get("Content-Transfer-Encoding", "")).lower().strip()
        if cte in ("base64", "quoted-printable"):
            veri = ham.encode("ascii", errors="ignore") if isinstance(ham, str) else ham
        else:  # 7bit/8bit: kütüphane baytları olduğu gibi geri verir
            veri, cte = parca.get_payload(decode=True) or b"", ""
        metin = _cozum(veri, cte, parca.get_content_charset() or "utf-8")
        if parca.get_content_subtype() == "html":
            metin = html_mod.unescape(_ETIKET.sub(" ", metin))
        # Alıntı satırlarını ve imza ayırıcısından sonrasını at
        satirlar = []
        for s in metin.splitlines():
            if s.strip() == "--":
                break
            if not s.lstrip().startswith(">"):
                satirlar.append(s)
        metin = _BOSLUK.sub(" ", " ".join(satirlar)).strip()
        return metin[:uzunluk]
    except Exception:  # önizleme hiçbir zaman listeyi bozmasın
        return ""


TOPLU = ("okundu", "okunmadi", "sil", "arsiv", "spam", "tasi", "etiket_ekle", "etiket_cikar")


def toplu(h, klasor: str, uidler: list[int], islem: str, hedef: str = "") -> int:
    """Birden çok postaya tek bağlantıda işlem. hedef: taşıma klasörü ya da etiket anahtarı."""
    if not uidler:
        return 0
    if islem in ("arsiv", "spam"):
        hedef = spam_klasoru(h) if islem == "spam" else ozel_klasor(h, islem)
        if not hedef:
            raise PostaHatasi(f"Bu hesapta {'Arşiv' if islem == 'arsiv' else 'Spam'} klasörü yok.")
        if hedef == klasor:
            return 0
    cop = ozel_klasor(h, "cop") if islem == "sil" else None
    liste_ = ",".join(map(str, uidler))
    with imap(h) as m:
        typ, _ = m.select(_q(klasor))
        if typ != "OK":
            raise PostaHatasi(f"Klasör açılamadı: {utf7.coz(klasor)}")
        if islem in ("okundu", "okunmadi"):
            m.uid("STORE", liste_, "+FLAGS" if islem == "okundu" else "-FLAGS", "(\\Seen)")
        elif islem in ("etiket_ekle", "etiket_cikar"):
            m.uid("STORE", liste_, "+FLAGS" if islem == "etiket_ekle" else "-FLAGS", f"({hedef})")
        elif islem == "sil" and (not cop or cop == klasor):
            m.uid("STORE", liste_, "+FLAGS", "(\\Deleted)")
            m.expunge()
        elif islem in ("sil", "arsiv", "spam", "tasi"):
            _tasi(m, liste_, cop if islem == "sil" else hedef)
        else:
            raise PostaHatasi("Bilinmeyen işlem")
    return len(uidler)


# ---------------------------------------------------------------- okuma
def ham(h, klasor, uid, okundu_isaretle=True, bayrak_dondur=False):
    with imap(h) as m:
        typ, _ = m.select(_q(klasor), readonly=not okundu_isaretle)
        if typ != "OK":
            raise PostaHatasi("Klasör açılamadı")
        typ, veri = m.uid("FETCH", str(uid), "(FLAGS BODY[])" if okundu_isaretle else "(FLAGS BODY.PEEK[])")
        for meta, govde in _parcala_fetch(veri):
            if bayrak_dondur:
                f = re.search(rb"FLAGS \(([^)]*)\)", meta)
                return govde, (f.group(1).decode().split() if f else [])
            return govde
    raise PostaHatasi("Mesaj bulunamadı (silinmiş olabilir).")


def _metin(part) -> str:
    try:
        return part.get_content()
    except Exception:
        yuk = part.get_payload(decode=True) or b""
        return yuk.decode(part.get_content_charset() or "utf-8", "replace")


def coz(raw: bytes):
    msg = email.message_from_bytes(raw, policy=policy.default)
    duz = msg.get_body(preferencelist=("plain",))
    htm = msg.get_body(preferencelist=("html",))
    govde_parcalari = {id(duz), id(htm)}
    ekler, davetler, cid = [], [], {}
    for i, p in enumerate(msg.walk()):
        if p.is_multipart() or id(p) in govde_parcalari:
            continue
        ct = p.get_content_type()
        ad = p.get_filename()
        if ct in ("text/calendar", "application/ics") or (ad or "").lower().endswith(".ics"):
            yuk = p.get_payload(decode=True) or b""
            davetler.append(yuk)
        if ad or p.get_content_disposition() == "attachment" or p.get("Content-ID"):
            boyut = len(p.get_payload(decode=True) or b"")
            ek = {"i": i, "ad": ad or f"ek-{i}", "tur": ct, "boyut": boyut}
            if p.get("Content-ID"):
                cid[p["Content-ID"].strip("<>")] = i
                if not ad and p.get_content_disposition() != "attachment":
                    continue  # yalnız gövde içi resim
            ekler.append(ek)
    return {
        "msg": msg,
        "kimden": _baslik(msg, "From"),
        "kime": _baslik(msg, "To"),
        "cc": _baslik(msg, "Cc"),
        "yanit_adresi": _baslik(msg, "Reply-To"),
        "konu": _baslik(msg, "Subject") or "(konu yok)",
        "tarih": _tarih(msg),
        "message_id": _baslik(msg, "Message-ID"),
        "references": _baslik(msg, "References"),
        "duz": _metin(duz) if duz else "",
        "html": _metin(htm) if htm else "",
        "ekler": ekler,
        "davetler": davetler,
        "cid": cid,
    }


def _tarih(msg):
    try:
        return parsedate_to_datetime(_baslik(msg, "Date"))
    except Exception:
        return None


def ek(raw: bytes, i: int):
    msg = email.message_from_bytes(raw, policy=policy.default)
    for j, p in enumerate(msg.walk()):
        if j == i:
            return p.get_filename() or f"ek-{i}", p.get_content_type(), p.get_payload(decode=True) or b""
    raise PostaHatasi("Ek bulunamadı")


# ---------------------------------------------------------------- işlemler
def bayrak(h, klasor, uid, bayrak_adi, ekle=True):
    with imap(h) as m:
        m.select(_q(klasor))
        m.uid("STORE", str(uid), "+FLAGS" if ekle else "-FLAGS", f"({bayrak_adi})")


def tasi(h, klasor, uid, hedef):
    with imap(h) as m:
        m.select(_q(klasor))
        _tasi(m, str(uid), hedef)


def _tasi(m, uidler: str, hedef: str):
    typ, _ = m.uid("MOVE", uidler, _q(hedef))
    if typ == "OK":
        return
    typ, _ = m.uid("COPY", uidler, _q(hedef))
    if typ != "OK":
        raise PostaHatasi(f"Taşınamadı: {utf7.coz(hedef)}")
    m.uid("STORE", uidler, "+FLAGS", "(\\Deleted)")
    m.expunge()


def okunmamis(h) -> int:
    with imap(h) as m:
        typ, veri = m.status("INBOX", "(UNSEEN)")
    mm = re.search(rb"UNSEEN (\d+)", veri[0] or b"")
    return int(mm.group(1)) if mm else 0


def klasor_olustur(h, ad: str, ust: str = "") -> str:
    ad = ad.strip()
    if not ad or any(c in ad for c in '%*"\\'):
        raise PostaHatasi("Geçersiz klasör adı.")
    ks = klasorler(h, tazele=True)
    d = next((k["d"] for k in ks if k["d"]), ".")
    if not ust and any(k["ad"].upper().startswith("INBOX" + d) for k in ks):
        ust = "INBOX"  # Sunucu tüm klasörleri INBOX altında tutuyor
    tam = (ust + d if ust else "") + utf7.kodla(ad.replace(d, " "))
    with imap(h) as m:
        typ, veri = m.create(_q(tam))
        if typ != "OK":
            raise PostaHatasi(f"Klasör oluşturulamadı: {veri[0].decode(errors='replace') if veri else ''}")
        m.subscribe(_q(tam))
    _klasor_onbellek.pop(h["id"], None)
    return tam


def klasor_sil(h, ad: str):
    k = next((k for k in klasorler(h) if k["ad"] == ad), None)
    if not k or k["tur"]:
        raise PostaHatasi("Bu klasör silinemez.")
    with imap(h) as m:
        typ, veri = m.delete(_q(ad))
        if typ != "OK":
            raise PostaHatasi(f"Silinemedi (klasör boş olmalı): {veri[0].decode(errors='replace') if veri else ''}")
        m.unsubscribe(_q(ad))
    _klasor_onbellek.pop(h["id"], None)


def cope_tasi(h, klasor, uid):
    cop = ozel_klasor(h, "cop")
    with imap(h) as m:
        m.select(_q(klasor))
        if cop and cop != klasor:
            typ, _ = m.uid("MOVE", str(uid), _q(cop))
            if typ == "OK":
                return
            typ, _ = m.uid("COPY", str(uid), _q(cop))
            if typ != "OK":
                raise PostaHatasi("Çöpe kopyalanamadı")
        m.uid("STORE", str(uid), "+FLAGS", "(\\Deleted)")
        m.expunge()


def gonderilene_ekle(h, raw: bytes):
    k = ozel_klasor(h, "gonderilen")
    if not k:
        return False
    with imap(h) as m:
        typ, _ = m.append(_q(k), "(\\Seen)", imaplib.Time2Internaldate(time.time()), raw)
    return typ == "OK"


def taslak_ekle(h, raw: bytes) -> bool:
    """İletiyi Taslaklar klasörüne koyar (yoksa False)."""
    k = ozel_klasor(h, "taslak")
    if not k:
        return False
    with imap(h) as m:
        typ, _ = m.append(_q(k), "(\\Seen \\Draft)", imaplib.Time2Internaldate(time.time()), raw)
    return typ == "OK"


def kalici_sil(h, klasor, uid):
    """Tek iletiyi kalıcı siler (gönderilen taslak için). UID EXPUNGE yoksa yalnız silindi işaretlenir."""
    with imap(h) as m:
        m.select(_q(klasor))
        m.uid("STORE", str(uid), "+FLAGS", "(\\Deleted)")
        try:
            m.uid("EXPUNGE", str(uid))
        except imaplib.IMAP4.error:
            pass


def dene(h):
    with imap(h):
        pass
    smtp = None
    try:
        port = int(h["smtp_port"])
        smtp = smtplib.SMTP_SSL(h["smtp_host"], port, context=_ctx(h), timeout=20) if port == 465 \
            else smtplib.SMTP(h["smtp_host"], port, timeout=20)
        if port != 465:
            smtp.starttls(context=_ctx(h))
        smtp.login(h["kullanici"], h["sifre"])
    except (smtplib.SMTPException, OSError) as e:
        raise PostaHatasi(f"IMAP tamam, SMTP başarısız: {e}") from e
    finally:
        if smtp:
            try:
                smtp.quit()
            except Exception:
                pass


_AYLAR = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _etiketli(bayraklar: list[str]) -> bool:
    """LepusPosta etiketi (lepus_e…) ya da Thunderbird türü etiket ($label…) taşıyor mu."""
    return any(b.lower().startswith(("lepus_e", "$label")) for b in bayraklar)


def eski_temizle(h, sinir, kalici: bool = True, parca: int = 500, klasor: str = "INBOX") -> int:
    """Klasörde (varsayılan Gelen Kutusu) `sinir` tarihinden (date) önce gelmiş, yıldızsız ve etiketsiz postaları siler.
    Başka klasöre taşınmış postalar Gelen Kutusu'nda olmadığından zaten kapsam dışıdır.
    kalici=False ise çöp kutusuna taşır. Silinen sayıyı döner."""
    cop = None if kalici else ozel_klasor(h, "cop")
    if not kalici and not cop:
        raise PostaHatasi(f"{h['email']}: çöp kutusu bulunamadı")
    tarih = f"{sinir.day}-{_AYLAR[sinir.month - 1]}-{sinir.year}"
    with imap(h) as m:
        typ, _ = m.select(_q(klasor))
        if typ != "OK":
            raise PostaHatasi(f"{h['email']}: {'Gelen Kutusu' if klasor == 'INBOX' else utf7.coz(klasor)} açılamadı")
        typ, veri = m.uid("SEARCH", "BEFORE", tarih, "UNFLAGGED", "UNDELETED")
        if typ != "OK":
            raise PostaHatasi(f"{h['email']}: arama başarısız")
        adaylar = (veri[0] or b"").decode().split()
        silinecek = []
        for i in range(0, len(adaylar), parca):
            typ, veri = m.uid("FETCH", ",".join(adaylar[i:i + parca]), "(FLAGS)")
            for oge in veri or []:
                satir = oge[0] if isinstance(oge, tuple) else oge
                if not isinstance(satir, bytes):
                    continue
                uid, bay = re.search(rb"UID (\d+)", satir), re.search(rb"FLAGS \(([^)]*)\)", satir)
                if uid and bay and not _etiketli(bay.group(1).decode(errors="replace").split()):
                    silinecek.append(uid.group(1).decode())
        uidplus = any("UIDPLUS" in str(c).upper() for c in getattr(m, "capabilities", ()))
        for i in range(0, len(silinecek), parca):
            kume = ",".join(silinecek[i:i + parca])
            if cop:
                _tasi(m, kume, cop)
                continue
            m.uid("STORE", kume, "+FLAGS.SILENT", "(\\Deleted)")
            if uidplus:
                m.uid("EXPUNGE", kume)
        if silinecek and not cop and not uidplus:
            m.expunge()
    return len(silinecek)
