"""Gelen kutusu kuralları. Sunucuda Sieve kapalı olduğundan kuralları LepusPosta çalıştırır:
işçi süreci 2 dakikada bir, Gelen Kutusu açılınca ve elle "Şimdi uygula" ile."""
import logging

from .. import db, depo
from . import istemci
from .istemci import PostaHatasi, _tasi, _arama

log = logging.getLogger("kurallar")
ALANLAR = {"kimden": "FROM", "kime": "TO", "konu": "SUBJECT", "metin": "TEXT"}
ALAN_YAZI = {"kimden": "Kimden", "kime": "Kime", "konu": "Konu", "metin": "Herhangi bir yerde"}
EYLEM_YAZI = {"tasi": "Klasöre taşı", "spam": "İstenmeyen'e taşı", "etiket": "Etiket ekle", "okundu": "Okundu işaretle",
              "sil": "Çöpe taşı", "ajan": "Ajana gönder"}
TASIYAN = ("tasi", "spam", "sil")


def liste(hesap_id: int) -> list[dict]:
    return db.sorgu("SELECT * FROM kurallar WHERE hesap_id=%s ORDER BY id", (hesap_id,))


def uygula(h, tumu=False) -> int:
    """Hesabın Gelen Kutusuna kuralları uygular. tumu=False ise yalnız son çalışmadan beri gelenlere.
    Dönüş: işlem gören mesaj sayısı."""
    kurallar = [k for k in liste(h["id"]) if k["aktif"]]
    if not kurallar:
        return 0
    # Aynı hesaba web ve işçi süreci aynı anda kural uygulamasın (işlem sonunda kilit kalkar)
    with db.baglanti() as kc, istemci.imap(h) as m:
        if not kc.execute("SELECT pg_try_advisory_xact_lock(724100, %s::int) AS ok", (h["id"],)).fetchone()["ok"]:
            return 0
        typ, _ = m.select("INBOX")
        if typ != "OK":
            return 0
        _, v = m.response("UIDVALIDITY")
        uidvalidity = v[0].decode() if v and v[0] else "0"
        with db.baglanti() as c:
            r = c.execute("SELECT son_uid FROM kural_durum WHERE hesap_id=%s AND uidvalidity=%s",
                          (h["id"], uidvalidity)).fetchone()
        if not r and not tumu:
            # İlk kez: yalnız bundan sonra gelenlere uygula
            _durum_yaz(h["id"], uidvalidity, _en_buyuk_uid(m))
            return 0
        son = 0 if tumu else r["son_uid"]
        typ, veri = m.uid("SEARCH", "UID", f"{son + 1}:*")
        # "N:*" boş kutuda bile son mesajı döndürür; gerçekten yeni olanları süz
        yeni = [int(x) for x in (veri[0] or b"").split() if int(x) > son]
        if not yeni:
            return 0
        aralik = f"{min(yeni)}:*"
        islenen, tasinan = set(), set()
        # Önce etiket/okundu (mesaj yerinde kalır), sonra taşıma/silme
        for k in sorted(kurallar, key=lambda k: k["eylem"] in TASIYAN):
            typ, veri = _arama(m, ["UID", aralik], k["deger"], ALANLAR[k["alan"]])
            if typ != "OK":
                continue
            eslesen = [u for u in (int(x) for x in (veri[0] or b"").split()) if u in yeni and u not in tasinan]
            if not eslesen:
                continue
            uidler = ",".join(map(str, eslesen))
            try:
                if k["okundu"] or k["eylem"] == "okundu":
                    m.uid("STORE", uidler, "+FLAGS", "(\\Seen)")
                if k["eylem"] == "etiket" and k["hedef"]:
                    m.uid("STORE", uidler, "+FLAGS", f"({depo.etiket_anahtar(k['hedef'])})")
                elif k["eylem"] == "tasi" and k["hedef"]:
                    _tasi(m, uidler, k["hedef"])
                    tasinan.update(eslesen)
                elif k["eylem"] == "ajan" and k["hedef"]:
                    # Postalar ajan kuyruğuna; işçi bir sonraki turda ajanı bunlarla çalıştırır
                    with db.baglanti() as c:
                        c.cursor().executemany(
                            "INSERT INTO ajan_kuyruk (ajan_id, hesap_id, klasor, uid) SELECT %s,%s,'INBOX',%s "
                            "WHERE EXISTS (SELECT 1 FROM ajanlar WHERE id=%s AND aktif)",
                            [(int(k["hedef"]), h["id"], u, int(k["hedef"])) for u in eslesen])
                elif k["eylem"] == "spam":
                    _tasi(m, uidler, istemci.spam_klasoru(h))
                    tasinan.update(eslesen)
                elif k["eylem"] == "sil":
                    cop = istemci.ozel_klasor(h, "cop")
                    if cop:
                        _tasi(m, uidler, cop)
                        tasinan.update(eslesen)
                islenen.update(eslesen)
            except PostaHatasi as e:
                log.warning("Kural %s: %s", k["ad"], e)
        _durum_yaz(h["id"], uidvalidity, max(yeni))
    return len(islenen)


def _en_buyuk_uid(m) -> int:
    typ, veri = m.uid("SEARCH", "ALL")
    uidler = [int(x) for x in (veri[0] or b"").split()]
    return max(uidler) if uidler else 0


def _durum_yaz(hid, uidvalidity, son_uid):
    with db.baglanti() as c:
        c.execute("INSERT INTO kural_durum VALUES (%s,%s,%s) ON CONFLICT (hesap_id, uidvalidity) "
                  "DO UPDATE SET son_uid=GREATEST(kural_durum.son_uid, excluded.son_uid)", (hid, uidvalidity, son_uid))


def baslangic(h):
    """Kural ilk eklendiğinde: o ana kadarki postalar 'işlenmiş' sayılır."""
    with istemci.imap(h) as m:
        m.select("INBOX", readonly=True)
        _, v = m.response("UIDVALIDITY")
        uidvalidity = v[0].decode() if v and v[0] else "0"
        with db.baglanti() as c:
            if c.execute("SELECT 1 FROM kural_durum WHERE hesap_id=%s AND uidvalidity=%s",
                         (h["id"], uidvalidity)).fetchone():
                return
        _durum_yaz(h["id"], uidvalidity, _en_buyuk_uid(m))


def kurali_olan_hesaplar() -> list[dict]:
    """Etkin kuralı olan, çalışan hesaplar (kuralsız hesaba IMAP bağlantısı açılmaz)."""
    return db.sorgu("SELECT DISTINCT h.id FROM hesaplar h JOIN kullanicilar k ON k.id=h.kullanici_id "
                    "JOIN kurallar r ON r.hesap_id=h.id AND r.aktif "
                    "WHERE k.aktif AND h.sifre_enc IS NOT NULL ORDER BY h.id")


def hepsini_uygula(paralel: int = 1) -> int:
    """Tüm hesaplara kuralları uygular; paralel > 1 ise hesaplar aynı anda işlenir."""
    def bir(hid):
        try:
            return uygula(depo.hesap(hid))
        except PostaHatasi as e:
            log.warning("%s", e)
            return 0
    idler = [x["id"] for x in kurali_olan_hesaplar()]
    if paralel <= 1:
        return sum(bir(i) for i in idler)
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(paralel, thread_name_prefix="kural") as ex:
        return sum(ex.map(bir, idler))
