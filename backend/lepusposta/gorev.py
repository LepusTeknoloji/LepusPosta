"""Yapılacaklar: metinden tarih/saat çözme, takvim gösterimi, hatırlatmalar (işçi)."""
import logging
import re
from datetime import date, datetime, time, timedelta
from email.utils import formataddr
from zoneinfo import ZoneInfo

from . import ayar, db, depo
from .posta import istemci, olustur
from .posta.istemci import PostaHatasi

log = logging.getLogger("gorev")
TZ = ZoneInfo("Europe/Istanbul")
VARSAYILAN_SAAT = time(9, 0)       # saatsiz görevin hatırlatma saati

GUNLER = {"pazartesi": 0, "salı": 1, "sali": 1, "çarşamba": 2, "carsamba": 2, "perşembe": 3, "persembe": 3,
          "cuma": 4, "cumartesi": 5, "pazar": 6}
AYLAR = {"ocak": 1, "şubat": 2, "subat": 2, "mart": 3, "nisan": 4, "mayıs": 5, "mayis": 5, "haziran": 6,
         "temmuz": 7, "ağustos": 8, "agustos": 8, "eylül": 9, "eylul": 9, "ekim": 10, "kasım": 11, "kasim": 11,
         "aralık": 12, "aralik": 12}
_EK = r"(?:'?(?:de|da|te|ta|ye|ya|e|a|den|dan))?"     # 10:00'da, cumaya, yarına
_SINIR = r"(?<![\wçğıöşü])"
_SON = r"(?![\wçğıöşü])"


def metin_coz(metin: str, bugun: date | None = None) -> dict:
    """“Ayşe Hanım'ı ara yarın 10:00” → {baslik: "Ayşe Hanım'ı ara", tarih: yarın, saat: 10:00, onemli}.
    Yapay zekâ kullanmaz; tanımadığı ifadeye dokunmaz."""
    bugun = bugun or datetime.now(TZ).date()
    s = " " + metin.strip() + " "
    tarih, saat = None, None

    def kes(m):
        nonlocal s
        s = s[:m.start()] + " " + s[m.end():]

    if m := re.search(_SINIR + r"!+" + r"|" + _SINIR + r"önemli" + _SON, s, re.I):
        kes(m)
        onemli = True
    else:
        onemli = False
    # saat: 14:30, 9.15 (ay/gün olamayan), “saat 10”
    for m in re.finditer(_SINIR + r"(?:saat\s*)?([01]?\d|2[0-3])[:.]([0-5]\d)" + _EK + r"(?![\wçğıöşü]|\.\d)", s, re.I):
        if m.group(0).strip().lower().startswith("saat") or ":" in m.group(0) or int(m.group(2)) > 12:
            saat = time(int(m.group(1)), int(m.group(2)))
            kes(m)
            break
    if saat is None and (m := re.search(_SINIR + r"saat\s*([01]?\d|2[0-3])" + _EK + _SON, s, re.I)):
        saat = time(int(m.group(1)), 0)
        kes(m)
    # tarih
    if m := re.search(_SINIR + r"(bugün|bugun|yarın|yarin|öbür gün|öbürgün|ertesi gün)" + _EK + _SON, s, re.I):
        k = m.group(1).lower()
        tarih = bugun + timedelta(days=0 if k.startswith("bug") else 1 if k.startswith("yar") else 2)
        kes(m)
    elif m := re.search(_SINIR + r"(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?" + _EK + _SON, s):
        g, a, y = int(m.group(1)), int(m.group(2)), m.group(3)
        yil = (int(y) + (2000 if len(y) == 2 else 0)) if y else bugun.year
        try:
            tarih = date(yil, a, g)
            if not y and tarih < bugun:
                tarih = date(yil + 1, a, g)
            kes(m)
        except ValueError:
            pass
    elif m := re.search(_SINIR + r"(\d{1,2})\s+(" + "|".join(AYLAR) + r")" + _EK + r"(?:\s+(\d{4}))?" + _SON, s, re.I):
        try:
            tarih = date(int(m.group(3) or bugun.year), AYLAR[m.group(2).lower()], int(m.group(1)))
            if not m.group(3) and tarih < bugun:
                tarih = tarih.replace(year=tarih.year + 1)
            kes(m)
        except ValueError:
            pass
    elif m := re.search(_SINIR + r"(haftaya\s+|gelecek\s+)?(" + "|".join(GUNLER) + r")" + _EK + r"(?:\s+günü)?" + _SON, s, re.I):
        hedef = GUNLER[m.group(2).lower()]
        ileri = (hedef - bugun.weekday()) % 7 or 7
        tarih = bugun + timedelta(days=ileri + (7 if m.group(1) and m.group(1).lower().startswith("haftaya") and ileri < 7 else 0))
        kes(m)
    elif m := re.search(_SINIR + r"haftaya" + _SON, s, re.I):
        tarih = bugun + timedelta(days=7)
        kes(m)
    if saat and not tarih:
        tarih = bugun if datetime.combine(bugun, saat, TZ) > datetime.now(TZ) else bugun + timedelta(days=1)
    baslik = re.sub(r"\s{2,}", " ", s).strip(" ,-–")
    return {"baslik": baslik or metin.strip(), "tarih": tarih, "saat": saat, "onemli": onemli}


def takvim_olaylari(kid: int, bas: datetime, son: datetime) -> list[dict]:
    """“Takvimde göster” işaretli görevler, FullCalendar olayı olarak."""
    satirlar = db.sorgu("SELECT g.*, l.renk FROM gorevler g LEFT JOIN gorev_listeleri l ON l.id=g.liste_id "
                        "WHERE g.kullanici_id=%s AND g.takvimde AND g.tarih BETWEEN %s AND %s",
                        (kid, bas.date() - timedelta(days=1), son.date()))
    olaylar = []
    for g in satirlar:
        o = {"id": f"g{g['id']}", "title": ("☑ " if g["tamam"] else "☐ ") + g["baslik"],
             "classNames": ["gorev-olay"] + (["gorev-bitti"] if g["tamam"] else []),
             "extendedProps": {"gorev": g["id"], "tamam": g["tamam"], "kaynak": "gorev"}, "editable": False}
        if g["saat"]:
            b = datetime.combine(g["tarih"], g["saat"], TZ)
            o.update(start=b.isoformat(), end=(b + timedelta(minutes=30)).isoformat(), allDay=False)
        else:
            o.update(start=g["tarih"].isoformat(), allDay=True)
        olaylar.append(o)
    return olaylar


def acik_sayi(kid: int) -> int:
    """Bugün ve gecikmiş, tamamlanmamış görev sayısı (menü rozeti)."""
    return db.tek("SELECT count(*) AS n FROM gorevler WHERE kullanici_id=%s AND NOT tamam AND tarih <= %s",
                  (kid, datetime.now(TZ).date()))["n"]


def hatirlatmalari_gonder(simdi: datetime | None = None) -> int:
    """Zamanı gelen hatırlatmalar: uygulama içi bildirim + (açıksa) kullanıcının kendine e-posta."""
    simdi = simdi or datetime.now(TZ)
    adaylar = db.sorgu("SELECT g.*, k.email, k.ad AS k_ad, k.dil AS k_dil, k.onay_epostasi FROM gorevler g "
                       "JOIN kullanicilar k ON k.id=g.kullanici_id WHERE NOT g.tamam AND NOT g.hatirlatildi "
                       "AND g.hatirlatma_dk IS NOT NULL AND g.tarih IS NOT NULL AND g.tarih <= %s",
                       (simdi.date() + timedelta(days=8),))
    n = 0
    for g in adaylar:
        zaman = datetime.combine(g["tarih"], g["saat"] or VARSAYILAN_SAAT, TZ)
        if zaman - timedelta(minutes=g["hatirlatma_dk"]) > simdi:
            continue
        if not db.calistir("UPDATE gorevler SET hatirlatildi=true WHERE id=%s AND NOT hatirlatildi", (g["id"],)):
            continue        # başka işçi aldı
        ne_zaman = g["tarih"].strftime("%d.%m.%Y") + (f" {g['saat'].strftime('%H:%M')}" if g["saat"] else "")
        db.calistir("INSERT INTO bildirimler (kullanici_id, baslik, metin, baglanti) VALUES (%s,%s,%s,%s)",
                    (g["kullanici_id"], f"⏰ {g['baslik']}"[:200], f"{ne_zaman}\n{g['notlar']}"[:2000], f"/yapilacaklar?g={g['id']}"))
        if g["onay_epostasi"]:
            _eposta(g, ne_zaman)
        n += 1
    return n


def _eposta(g: dict, ne_zaman: str):
    hesaplar = [h for h in depo.hesaplar(g["kullanici_id"]) if h["sifre_var"]]
    sec = next((h for h in hesaplar if h["email"] == g["email"]), None) or (hesaplar[0] if hesaplar else None)
    if not sec:
        return
    h = depo.hesap(sec["id"], g["kullanici_id"])
    en = g["k_dil"] == "en"
    adres = f"{ayar.ADRES}/yapilacaklar?g={g['id']}" if ayar.ADRES else ("LepusPosta › To-do" if en else "LepusPosta › Yapılacaklar")
    html = (f"<p><b>⏰ {olustur.metin_html(g['baslik'])}</b><br>{ne_zaman}</p>"
            + (f"<p>{olustur.metin_html(g['notlar'])}</p>" if g["notlar"] else "")
            + f"<p>{'Task' if en else 'Görev'}: {olustur.metin_html(adres)}</p><p style='color:#5b6f7e'>— LepusPosta {'reminder' if en else 'hatırlatması'}</p>")
    msg = olustur.ileti_olustur(h, kime=formataddr((g["k_ad"], g["email"])), konu=f"{'Reminder' if en else 'Hatırlatma'}: {g['baslik']}"[:200], html=html)
    msg["X-LepusPosta-Hatirlatma"] = str(g["id"])
    try:
        istemci.smtp_gonder(h, msg)
    except PostaHatasi as e:
        log.warning("Hatırlatma e-postası gönderilemedi (%s): %s", g["id"], e)
