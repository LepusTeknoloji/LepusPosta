"""Telefona yeni posta bildirimi (Firebase Cloud Messaging, HTTP v1).

Hizmet hesabı anahtarı Yönetim ekranından yüklenir, sistem_ayarlari'nda şifreli durur.
İşçi her turda, bildirimi açık telefonu olan kullanıcıların Gelen Kutularına bakar; son bakıştan beri
gelen ve okunmamış postalar için bildirim gönderir. Kuralı olan hesaplar yalnız kurallar çalıştıktan
sonra taranır: kuralın taşıdığı ya da istenmeyen saydığı posta bildirim üretmez."""
import base64
import email
import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from email import policy

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding

from . import db, depo, guvenlik
from .posta import istemci
from .posta.istemci import PostaHatasi, _baslik, _kisi, _parcala_fetch

log = logging.getLogger("bildirim")
KAPSAM = "https://www.googleapis.com/auth/firebase.messaging"
TEK_TEK = 3          # bir hesapta bundan fazla yeni posta varsa tek özet bildirim
_belirtec: dict = {}
_kilit = threading.Lock()


# ---------------------------------------------------------------- anahtar
def anahtar_oku() -> dict | None:
    r = db.tek("SELECT deger FROM sistem_ayarlari WHERE ad='fcm'")
    return json.loads(guvenlik.coz(r["deger"])) if r else None


def anahtar_denetle(metin: str) -> dict:
    """Yüklenen hizmet hesabı JSON'u; bozuksa ValueError."""
    try:
        a = json.loads(metin)
    except ValueError:
        raise ValueError("Dosya JSON değil.")
    if not isinstance(a, dict) or a.get("type") != "service_account" or not all(
            a.get(x) for x in ("project_id", "client_email", "private_key")):
        raise ValueError("Bu bir Firebase hizmet hesabı anahtarı değil (Project settings › Service accounts › Generate new private key).")
    try:
        serialization.load_pem_private_key(a["private_key"].encode(), password=None)
    except Exception:
        raise ValueError("Anahtardaki özel anahtar okunamadı.")
    return a


def anahtar_yaz(a: dict | None) -> None:
    with db.baglanti() as c:
        if a is None:
            c.execute("DELETE FROM sistem_ayarlari WHERE ad='fcm'")
        else:
            c.execute("INSERT INTO sistem_ayarlari (ad, deger) VALUES ('fcm', %s) ON CONFLICT (ad) DO UPDATE "
                      "SET deger=excluded.deger, guncelleme=now()", (guvenlik.sifrele(json.dumps(a)),))
    _belirtec.clear()


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _erisim(a: dict) -> str:
    """Google OAuth erişim belirteci (1 saat; 5 dk kala yenilenir)."""
    with _kilit:
        if _belirtec.get("e") == a["client_email"] and _belirtec.get("bitis", 0) > time.time() + 300:
            return _belirtec["b"]
        simdi = int(time.time())
        uri = a.get("token_uri") or "https://oauth2.googleapis.com/token"
        ust = _b64(json.dumps({"alg": "RS256", "typ": "JWT"}).encode())
        govde = _b64(json.dumps({"iss": a["client_email"], "scope": KAPSAM, "aud": uri,
                                 "iat": simdi, "exp": simdi + 3600}).encode())
        oz = serialization.load_pem_private_key(a["private_key"].encode(), password=None)
        imza = _b64(oz.sign(f"{ust}.{govde}".encode(), padding.PKCS1v15(), hashes.SHA256()))
        veri = urllib.parse.urlencode({"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                       "assertion": f"{ust}.{govde}.{imza}"}).encode()
        with urllib.request.urlopen(urllib.request.Request(uri, data=veri), timeout=20) as y:
            j = json.load(y)
        _belirtec.update(e=a["client_email"], b=j["access_token"], bitis=simdi + int(j.get("expires_in", 3600)))
        return j["access_token"]


def gonder(a: dict, token: str, baslik: str, metin: str, veri: dict, kanal: str, etiket: str) -> str:
    """Tek telefona bildirim. Dönüş: 'tamam', 'gecersiz' (belirteç silinmeli) ya da 'hata'."""
    ileti = {"message": {
        "token": token,
        "data": {k: str(v) for k, v in veri.items()},
        "android": {"priority": "high", "notification": {
            "title": baslik[:200], "body": metin[:400], "channel_id": kanal, "tag": etiket, "color": "#156f8a"}},
    }}
    istek = urllib.request.Request(
        f"https://fcm.googleapis.com/v1/projects/{a['project_id']}/messages:send", data=json.dumps(ileti).encode(),
        headers={"Authorization": f"Bearer {_erisim(a)}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(istek, timeout=20):
            return "tamam"
    except urllib.error.HTTPError as e:
        govde = e.read().decode(errors="replace")
        if e.code == 404 or "UNREGISTERED" in govde or (e.code == 400 and "registration token" in govde.lower()):
            return "gecersiz"
        log.warning("FCM %s: %s", e.code, govde[:300])
        return "hata"
    except OSError as e:
        log.warning("FCM: %s", e)
        return "hata"


# ---------------------------------------------------------------- yeni posta
def yeni_postalar(h: dict) -> list[dict]:
    """Son bakıştan beri Gelen Kutusu'na düşen okunmamış postalar (eskiden yeniye). İlk bakışta yalnız iz bırakır."""
    with istemci.imap(h) as m:
        typ, _ = m.select("INBOX", readonly=True)
        if typ != "OK":
            return []
        _, v = m.response("UIDVALIDITY")
        gecerlilik = v[0].decode() if v and v[0] else "0"
        r = db.tek("SELECT son_uid FROM bildirim_durum WHERE hesap_id=%s AND uidvalidity=%s", (h["id"], gecerlilik))
        if not r:
            typ, veri = m.uid("SEARCH", "ALL")
            uidler = [int(x) for x in (veri[0] or b"").split()]
            _durum_yaz(h["id"], gecerlilik, max(uidler) if uidler else 0)
            return []
        son = r["son_uid"]
        typ, veri = m.uid("SEARCH", "UID", f"{son + 1}:*")
        yeni = sorted(int(x) for x in (veri[0] or b"").split() if int(x) > son)
        if not yeni:
            return []
        _durum_yaz(h["id"], gecerlilik, max(yeni))
        typ, veri = m.uid("FETCH", ",".join(map(str, yeni[-20:])), "(UID FLAGS BODY.PEEK[HEADER.FIELDS (FROM SUBJECT)])")
        sonuc = []
        for meta, govde in _parcala_fetch(veri):
            u = re.search(rb"UID (\d+)", meta)
            f = re.search(rb"FLAGS \(([^)]*)\)", meta)
            if not u or (f and b"\\Seen" in f.group(1)):
                continue
            msg = email.message_from_bytes(govde, policy=policy.default)
            sonuc.append({"uid": int(u.group(1)), "kimden": _kisi(_baslik(msg, "From")) or "?",
                          "konu": _baslik(msg, "Subject") or "(konu yok)"})
        return sorted(sonuc, key=lambda x: x["uid"])


def _durum_yaz(hid, gecerlilik, son_uid):
    db.calistir("INSERT INTO bildirim_durum VALUES (%s,%s,%s) ON CONFLICT (hesap_id, uidvalidity) "
                "DO UPDATE SET son_uid=GREATEST(bildirim_durum.son_uid, excluded.son_uid)", (hid, gecerlilik, son_uid))


def _iletiler(h: dict, postalar: list[dict]) -> list[tuple]:
    """(başlık, metin, veri, etiket) listesi: az posta tek tek, çoksa tek özet."""
    if len(postalar) > TEK_TEK:
        adlar = list(dict.fromkeys(p["kimden"] for p in reversed(postalar)))
        return [(f"{len(postalar)} yeni posta", ", ".join(adlar[:4]) + ("…" if len(adlar) > 4 else ""),
                 {"hesap": h["id"], "email": h["email"]}, f"ozet-{h['id']}")]
    return [(p["kimden"], p["konu"], {"hesap": h["id"], "email": h["email"], "uid": p["uid"]}, f"p-{h['id']}-{p['uid']}")
            for p in postalar]


def izlenen_hesaplar() -> list[dict]:
    return db.sorgu(
        "SELECT DISTINCT h.id, h.kullanici_id, EXISTS (SELECT 1 FROM kurallar r WHERE r.hesap_id=h.id AND r.aktif) AS kural "
        "FROM hesaplar h JOIN kullanicilar k ON k.id=h.kullanici_id "
        "JOIN mobil_cihazlar c ON c.kullanici_id=k.id AND c.bildirim AND c.push_token IS NOT NULL "
        "WHERE k.aktif AND h.sifre_enc IS NOT NULL ORDER BY h.id")


def turu(paralel: int = 4, kurallar_calisti: bool = True) -> int:
    """İşçi turu. Dönüş: gönderilen bildirim sayısı."""
    a = anahtar_oku()
    if not a:
        return 0
    hesaplar = [x for x in izlenen_hesaplar() if kurallar_calisti or not x["kural"]]
    if not hesaplar:
        return 0

    def bir(x) -> int:
        h = depo.hesap(x["id"])
        try:
            postalar = yeni_postalar(h)
        except PostaHatasi as e:
            log.warning("%s", e)
            return 0
        if not postalar:
            return 0
        cihazlar = db.sorgu("SELECT id, push_token FROM mobil_cihazlar WHERE kullanici_id=%s AND bildirim "
                            "AND push_token IS NOT NULL", (x["kullanici_id"],))
        n = 0
        for baslik, metin, veri, etiket in _iletiler(h, postalar):
            for c in cihazlar:
                s = gonder(a, c["push_token"], baslik, metin, veri, f"hesap-{h['id']}", etiket)
                if s == "gecersiz":
                    db.calistir("UPDATE mobil_cihazlar SET push_token=NULL WHERE id=%s", (c["id"],))
                n += s == "tamam"
        return n

    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(max(1, min(paralel, len(hesaplar))), thread_name_prefix="bildirim") as ex:
        return sum(ex.map(bir, hesaplar))
