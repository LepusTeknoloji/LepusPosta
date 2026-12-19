"""Takvim: yerel olaylar + postadaki davetiyeler (.ics). Davet gönderme ve yanıtlama."""
import uuid
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from email.utils import formataddr, make_msgid, formatdate
from zoneinfo import ZoneInfo

import icalendar
import recurring_ical_events

from .. import db
from . import istemci

TZ = ZoneInfo("Europe/Istanbul")
TARAMA_GUN = 90


# ---------------------------------------------------------------- kayıt
def _uidler(cal):
    return {str(c["UID"]) for c in cal.walk("VEVENT") if c.get("UID")}


def ics_al(veri: bytes, kullanici_id: int, hesap_id=None, kaynak="posta") -> int:
    """Bir davetiyeyi takvime işler. Aynı UID varsa birleştirir (iptal/erteleme dahil)."""
    try:
        cal = icalendar.Calendar.from_ical(veri)
    except Exception:
        return 0
    yontem = str(cal.get("METHOD", "")).upper()
    if yontem in ("REPLY", "COUNTER", "REFRESH", "DECLINECOUNTER"):
        return 0
    sayi = 0
    with db.baglanti() as c:
        for uid in _uidler(cal):
            yeni = [e for e in cal.walk("VEVENT") if str(e.get("UID")) == uid]
            if yontem == "CANCEL":
                for e in yeni:
                    e["STATUS"] = "CANCELLED"
            satir = c.execute("SELECT id, ics FROM olaylar WHERE kullanici_id=%s AND uid=%s", (kullanici_id, uid)).fetchone()
            if satir:
                mevcut = icalendar.Calendar.from_ical(satir["ics"])
                anahtar = lambda e: str(e.get("RECURRENCE-ID").dt) if e.get("RECURRENCE-ID") else ""
                yeni_anahtar = {anahtar(e) for e in yeni}
                mevcut.subcomponents = [
                    s for s in mevcut.subcomponents
                    if not (s.name == "VEVENT" and anahtar(s) in yeni_anahtar)
                ]
                tzler = {str(t.get("TZID")) for t in mevcut.walk("VTIMEZONE")}
                for t in cal.walk("VTIMEZONE"):
                    if str(t.get("TZID")) not in tzler:
                        mevcut.subcomponents.insert(0, t)
                mevcut.subcomponents.extend(yeni)
                c.execute("UPDATE olaylar SET ics=%s, guncelleme=now() WHERE id=%s",
                          (mevcut.to_ical().decode(), satir["id"]))
            else:
                if yontem == "CANCEL":
                    continue
                yeni_cal = icalendar.Calendar()
                yeni_cal.add("PRODID", "-//LepusPosta//TR")
                yeni_cal.add("VERSION", "2.0")
                for t in cal.walk("VTIMEZONE"):
                    yeni_cal.add_component(t)
                for e in yeni:
                    yeni_cal.add_component(e)
                c.execute("INSERT INTO olaylar (kullanici_id, uid, hesap_id, kaynak, ics) VALUES (%s,%s,%s,%s,%s)",
                          (kullanici_id, uid, hesap_id, kaynak, yeni_cal.to_ical().decode()))
            sayi += 1
    return sayi


def tara(h) -> int:
    """Gelen kutusunun son TARAMA_GUN gününde davetiye arar; her mesaja bir kez bakar."""
    sayi = 0
    with istemci.imap(h) as m:
        typ, _ = m.select("INBOX", readonly=True)
        typ, v = m.response("UIDVALIDITY")
        uidvalidity = (v[0] or b"0").decode() if v and v[0] else "0"
        bas = (date.today() - timedelta(days=TARAMA_GUN)).strftime("%d-%b-%Y")
        typ, veri = m.uid("SEARCH", "SINCE", bas)
        uidler = [int(x) for x in (veri[0] or b"").split()]
        with db.baglanti() as c:
            bilinen = {r["uid"] for r in c.execute(
                "SELECT uid FROM taranan WHERE hesap_id=%s AND klasor='INBOX' AND uidvalidity=%s",
                (h["id"], uidvalidity))}
        yeni = [u for u in uidler if u not in bilinen]
        davetli = []
        for i in range(0, len(yeni), 200):
            parca = yeni[i:i + 200]
            typ, veri = m.uid("FETCH", ",".join(map(str, parca)), "(UID BODYSTRUCTURE)")
            for oge in veri or []:
                satir = oge[0] if isinstance(oge, tuple) else oge
                if not isinstance(satir, bytes):
                    continue
                low = satir.lower()
                if b'"calendar"' in low or b'"ics"' in low or b".ics" in low:
                    import re
                    u = re.search(rb"UID (\d+)", satir)
                    if u:
                        davetli.append(int(u.group(1)))
        for u in davetli:
            typ, veri = m.uid("FETCH", str(u), "(BODY.PEEK[])")
            for meta, govde in istemci._parcala_fetch(veri):
                for ics in istemci.coz(govde)["davetler"]:
                    sayi += ics_al(ics, h["kullanici_id"], h["id"])
        with db.baglanti() as c:
            c.cursor().executemany("INSERT INTO taranan VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING",
                          [(h["id"], "INBOX", uidvalidity, u) for u in yeni])
    return sayi


# ---------------------------------------------------------------- listeleme
def _iso(d):
    if isinstance(d, datetime):
        if d.tzinfo:
            d = d.astimezone(TZ)
        return d.replace(tzinfo=None).isoformat(timespec="minutes"), False
    return d.isoformat(), True


def _kisiler(e):
    a = e.get("ATTENDEE")
    if a is None:
        return []
    if not isinstance(a, list):
        a = [a]
    sonuc = []
    for x in a:
        ep = str(x).replace("mailto:", "").replace("MAILTO:", "")
        sonuc.append({"email": ep, "ad": str(x.params.get("CN", "")), "durum": str(x.params.get("PARTSTAT", ""))})
    return sonuc


def olaylar(kullanici_id: int, bas: datetime, son: datetime):
    renkler = {h["id"]: h["renk"] for h in db.sorgu("SELECT id, renk FROM hesaplar WHERE kullanici_id=%s", (kullanici_id,))}
    sonuc = []
    with db.baglanti() as c:
        satirlar = c.execute("SELECT * FROM olaylar WHERE kullanici_id=%s", (kullanici_id,)).fetchall()
    for r in satirlar:
        try:
            cal = icalendar.Calendar.from_ical(r["ics"])
            ornekler = recurring_ical_events.of(cal).between(bas, son)
        except Exception:
            continue
        for e in ornekler:
            if str(e.get("STATUS", "")).upper() == "CANCELLED":
                continue
            d1 = e.get("DTSTART").dt
            d2 = e.get("DTEND").dt if e.get("DTEND") else None
            if d2 is None and e.get("DURATION"):
                d2 = d1 + e.get("DURATION").dt
            bas_s, tum = _iso(d1)
            org = str(e.get("ORGANIZER", "")).replace("mailto:", "").replace("MAILTO:", "")
            sonuc.append({
                "id": f"{r['id']}-{bas_s}",
                "title": str(e.get("SUMMARY", "(başlıksız)")),
                "start": bas_s,
                "end": _iso(d2)[0] if d2 else None,
                "allDay": tum,
                "color": "#64748b" if r["kaynak"] == "yerel" and not r["hesap_id"] else renkler.get(r["hesap_id"], "#7c3aed"),
                "extendedProps": {
                    "kayit": r["id"],
                    "hesap": r["hesap_id"],
                    "kaynak": r["kaynak"],
                    "yer": str(e.get("LOCATION", "")),
                    "aciklama": str(e.get("DESCRIPTION", "")),
                    "duzenleyen": org,
                    "katilimcilar": _kisiler(e),
                    "tekrar": bool(cal.walk("VEVENT")[0].get("RRULE")),
                },
            })
    return sonuc


def kayit(kullanici_id: int, oid: int):
    return db.tek("SELECT * FROM olaylar WHERE kullanici_id=%s AND id=%s", (kullanici_id, oid))


def sil(kullanici_id: int, oid: int) -> bool:
    return db.calistir("DELETE FROM olaylar WHERE kullanici_id=%s AND id=%s", (kullanici_id, oid)) > 0


# ---------------------------------------------------------------- yerel olay + davet
def _dt(s: str, tum_gun: bool):
    if tum_gun:
        return date.fromisoformat(s[:10])
    return datetime.fromisoformat(s).replace(tzinfo=TZ)


def kaydet(kullanici_id: int, veri: dict, h=None) -> dict:
    """veri: baslik, baslangic, bitis, tum_gun, yer, aciklama, katilimcilar(list), kayit(opsiyonel)."""
    tum = bool(veri.get("tum_gun"))
    d1 = _dt(veri["baslangic"], tum)
    d2 = _dt(veri.get("bitis") or veri["baslangic"], tum)
    if tum and d2 <= d1:
        d2 = d1 + timedelta(days=1)
    if not tum and d2 <= d1:
        d2 = d1 + timedelta(hours=1)
    eski = kayit(kullanici_id, int(veri["kayit"])) if veri.get("kayit") else None
    if eski:
        eski_ev = icalendar.Calendar.from_ical(eski["ics"]).walk("VEVENT")[0]
        uid = str(eski_ev["UID"])
        sira = int(eski_ev.get("SEQUENCE", 0)) + 1
    else:
        uid = f"{uuid.uuid4()}@lepusposta"
        sira = 0
    katilimcilar = [k.strip() for k in veri.get("katilimcilar", []) if k.strip()]

    cal = icalendar.Calendar()
    cal.add("PRODID", "-//LepusPosta//TR")
    cal.add("VERSION", "2.0")
    e = icalendar.Event()
    e.add("UID", uid)
    e.add("DTSTAMP", datetime.now(TZ))
    e.add("SEQUENCE", sira)
    e.add("SUMMARY", veri.get("baslik") or "(başlıksız)")
    e.add("DTSTART", d1)
    e.add("DTEND", d2)
    if veri.get("yer"):
        e.add("LOCATION", veri["yer"])
    if veri.get("aciklama"):
        e.add("DESCRIPTION", veri["aciklama"])
    if h and katilimcilar:
        org = icalendar.vCalAddress(f"mailto:{h['email']}")
        org.params["CN"] = icalendar.vText(h["ad"])
        e.add("ORGANIZER", org)
        for k in katilimcilar:
            a = icalendar.vCalAddress(f"mailto:{k}")
            a.params["ROLE"] = icalendar.vText("REQ-PARTICIPANT")
            a.params["PARTSTAT"] = icalendar.vText("NEEDS-ACTION")
            a.params["RSVP"] = icalendar.vText("TRUE")
            e.add("ATTENDEE", a)
    cal.add_component(e)

    with db.baglanti() as c:
        if eski:
            c.execute("UPDATE olaylar SET ics=%s, hesap_id=%s, guncelleme=now() WHERE id=%s",
                      (cal.to_ical().decode(), h["id"] if h else None, eski["id"]))
        else:
            c.execute("INSERT INTO olaylar (kullanici_id, uid, hesap_id, kaynak, ics) VALUES (%s,%s,%s,%s,%s)",
                      (kullanici_id, uid, h["id"] if h else None, "yerel", cal.to_ical().decode()))

    gonderildi = False
    if h and katilimcilar:
        cal.add("METHOD", "REQUEST")
        metin = (f"{veri.get('baslik')}\n{_okunur(d1, tum)} – {_okunur(d2, tum)}\n"
                 + (f"Yer: {veri['yer']}\n" if veri.get("yer") else "")
                 + (f"\n{veri['aciklama']}\n" if veri.get("aciklama") else ""))
        konu = ("Güncellendi: " if eski else "Davet: ") + (veri.get("baslik") or "")
        _ics_gonder(h, katilimcilar, konu, metin, cal, "REQUEST")
        gonderildi = True
    return {"uid": uid, "davet_gonderildi": gonderildi}


def _okunur(d, tum):
    return d.strftime("%d.%m.%Y") if tum else d.strftime("%d.%m.%Y %H:%M")


def _ics_gonder(h, alicilar, konu, metin, cal, yontem):
    msg = EmailMessage()
    msg["From"] = formataddr((h["ad"], h["email"]))
    msg["To"] = ", ".join(alicilar)
    msg["Subject"] = konu
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=h["email"].split("@")[-1])
    msg.set_content(metin)
    ics = cal.to_ical()
    msg.add_alternative(ics.decode(), subtype="calendar", params={"method": yontem})
    msg.add_attachment(ics, maintype="application", subtype="ics", filename="davet.ics")
    istemci.smtp_gonder(h, msg)
    istemci.gonderilene_ekle(h, msg.as_bytes())


def davet_yanitla(h, ics: bytes, durum: str):
    """durum: ACCEPTED | TENTATIVE | DECLINED. Düzenleyene METHOD:REPLY gönderir."""
    gelen = icalendar.Calendar.from_ical(ics)
    ev = gelen.walk("VEVENT")[0]
    org = str(ev.get("ORGANIZER", "")).replace("mailto:", "").replace("MAILTO:", "")
    if not org:
        raise istemci.PostaHatasi("Davette düzenleyen adresi yok.")
    cal = icalendar.Calendar()
    cal.add("PRODID", "-//LepusPosta//TR")
    cal.add("VERSION", "2.0")
    cal.add("METHOD", "REPLY")
    e = icalendar.Event()
    for alan in ("UID", "SEQUENCE", "DTSTART", "DTEND", "SUMMARY", "ORGANIZER", "RECURRENCE-ID"):
        if ev.get(alan) is not None:
            e[alan] = ev[alan]
    e.add("DTSTAMP", datetime.now(TZ))
    a = icalendar.vCalAddress(f"mailto:{h['email']}")
    a.params["CN"] = icalendar.vText(h["ad"])
    a.params["PARTSTAT"] = icalendar.vText(durum)
    e.add("ATTENDEE", a)
    cal.add_component(e)
    yazi = {"ACCEPTED": "Kabul edildi", "TENTATIVE": "Belki", "DECLINED": "Reddedildi"}[durum]
    _ics_gonder(h, [org], f"{yazi}: {ev.get('SUMMARY', '')}", f"{h['ad']} daveti yanıtladı: {yazi}", cal, "REPLY")
    if durum == "DECLINED":
        with db.baglanti() as c:
            c.execute("DELETE FROM olaylar WHERE kullanici_id=%s AND uid=%s", (h["kullanici_id"], str(ev.get("UID"))))
    else:
        ics_al(ics, h["kullanici_id"], h["id"])
    return yazi
