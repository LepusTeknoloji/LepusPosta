"""Paylaşımlı takvim (meşgul / görüntüle / düzenle) ve görüşme bağlantısı."""
import email

import icalendar

from lepusposta import ayar, db
from lepusposta.posta import takvim
from tests.conftest import SUNUCU, istemci_ac

ARALIK = "start=2026-12-20&end=2026-12-31"


def _kid(c):
    return c.get("/api/ben").json()["kullanici"]["id"]


def test_paylasim_yetkileri(uygulama):
    a = istemci_ac(uygulama, "tk-ayse@example.com")
    b = istemci_ac(uygulama, "tk-burak@example.org")      # aynı firma, başka alan adı
    ka, kb = _kid(a), _kid(b)
    a.post("/api/takvim/olaylar", json={"baslik": "Bütçe", "baslangic": "2026-12-22T10:00", "yer": "Oda 3",
                                        "aciklama": "gizli rakamlar"})
    a.post("/api/takvim/olaylar", json={"baslik": "Doktor", "baslangic": "2026-12-23T09:00", "ozel": True})

    # Paylaşılmadan görülmez, düzenlenmez
    assert b.get(f"/api/takvim/olaylar?{ARALIK}&sahip={ka}").status_code == 404
    assert b.post("/api/takvim/olaylar", json={"baslik": "x", "baslangic": "2026-12-22T12:00", "sahip": ka}).status_code == 404

    # Kendine, firma dışına, bilinmeyen adrese paylaşılmaz
    assert a.put("/api/takvim/paylasimlar", json={"email": "tk-ayse@example.com", "yetki": "gor"}).status_code == 400
    with db.baglanti() as c:
        fid = c.execute("INSERT INTO firmalar (ad) VALUES ('Başka') RETURNING id").fetchone()["id"]
        c.execute("INSERT INTO kullanicilar (firma_id, email, ad) VALUES (%s, 'tk-dis@baska.com', 'Dış')", (fid,))
    assert a.put("/api/takvim/paylasimlar", json={"email": "tk-dis@baska.com", "yetki": "gor"}).status_code == 404
    assert a.put("/api/takvim/paylasimlar", json={"email": "yok@example.com", "yetki": "gor"}).status_code == 404
    assert a.put("/api/takvim/paylasimlar", json={"email": "tk-burak@example.org", "yetki": "sahip"}).status_code == 422

    # Meşgul: yalnız zaman
    r = a.put("/api/takvim/paylasimlar", json={"email": "TK-Burak@example.org", "yetki": "mesgul"})
    assert r.status_code == 200 and r.json()["yetki"] == "mesgul"
    bana = b.get("/api/takvim/paylasimlar").json()["bana_acilan"]
    assert [(x["sahip_id"], x["yetki"]) for x in bana] == [(ka, "mesgul")] and bana[0]["renk"].startswith("#")
    ol = b.get(f"/api/takvim/olaylar?{ARALIK}&sahip={ka}").json()
    assert sorted(o["title"] for o in ol) == ["Meşgul", "Meşgul"]
    assert all(o["extendedProps"]["yer"] == "" and o["extendedProps"]["aciklama"] == "" for o in ol)
    assert not any(o["extendedProps"]["duzenlenebilir"] for o in ol)

    # Görüntüle: ayrıntılar görünür, özel etkinlik yine "Meşgul"
    a.put("/api/takvim/paylasimlar", json={"email": "tk-burak@example.org", "yetki": "gor"})
    ol = {o["title"]: o for o in b.get(f"/api/takvim/olaylar?{ARALIK}&sahip={ka}").json()}
    assert set(ol) == {"Bütçe", "Meşgul"}
    assert ol["Bütçe"]["extendedProps"]["yer"] == "Oda 3" and not ol["Bütçe"]["extendedProps"]["duzenlenebilir"]
    kayit = ol["Bütçe"]["extendedProps"]["kayit"]
    assert b.post("/api/takvim/olaylar", json={"kayit": kayit, "baslik": "x", "baslangic": "2026-12-22T10:00",
                                               "sahip": ka}).status_code == 403
    assert b.delete(f"/api/takvim/olaylar/{kayit}?sahip={ka}").status_code == 403
    # Sahip kendi takviminde her şeyi görür; Burak'ın kendi takvimi değişmez
    assert {o["title"] for o in a.get(f"/api/takvim/olaylar?{ARALIK}").json()} >= {"Bütçe", "Doktor"}
    assert b.get(f"/api/takvim/olaylar?{ARALIK}").json() == []

    # Ayşe'nin listesinde Burak görünür; kapatınca erişim biter
    assert [x["kullanici_id"] for x in a.get("/api/takvim/paylasimlar").json()["verdiklerim"]] == [kb]
    assert a.delete(f"/api/takvim/paylasimlar/{kb}").status_code == 200
    assert b.get(f"/api/takvim/olaylar?{ARALIK}&sahip={ka}").status_code == 404
    assert b.get("/api/takvim/paylasimlar").json()["bana_acilan"] == []


def test_duzenleme_yetkisi(uygulama):
    a = istemci_ac(uygulama, "tk-sahip@example.com")
    b = istemci_ac(uygulama, "tk-asistan@example.com")
    ka = _kid(a)
    ha = a.get("/api/ben").json()["hesaplar"][0]["id"]
    a.put("/api/takvim/paylasimlar", json={"email": "tk-asistan@example.com", "yetki": "duzenle"})
    # Davetli toplantı (Ayşe'nin hesabından davet gitti): asistan görür ama değiştiremez
    a.post("/api/takvim/olaylar", json={"baslik": "Müşteri", "baslangic": "2026-12-28T14:00", "hesap": ha,
                                        "katilimcilar": "musteri@x.com"})

    # Asistan Ayşe'nin takvimine etkinlik ekler, değiştirir, siler
    r = b.post("/api/takvim/olaylar", json={"baslik": "Uçuş", "baslangic": "2026-12-27T08:00", "sahip": ka})
    assert r.status_code == 200, r.text
    ol = {o["title"]: o for o in a.get(f"/api/takvim/olaylar?{ARALIK}").json()}
    assert "Uçuş" in ol
    ol_b = {o["title"]: o for o in b.get(f"/api/takvim/olaylar?{ARALIK}&sahip={ka}").json()}
    assert ol_b["Uçuş"]["extendedProps"]["duzenlenebilir"] and not ol_b["Müşteri"]["extendedProps"]["duzenlenebilir"]
    ucus = ol_b["Uçuş"]["extendedProps"]["kayit"]
    assert b.post("/api/takvim/olaylar", json={"kayit": ucus, "baslik": "Uçuş TK2412", "baslangic": "2026-12-27T08:30",
                                               "sahip": ka}).status_code == 200
    assert "Uçuş TK2412" in {o["title"] for o in a.get(f"/api/takvim/olaylar?{ARALIK}").json()}
    musteri = ol_b["Müşteri"]["extendedProps"]["kayit"]
    assert b.post("/api/takvim/olaylar", json={"kayit": musteri, "baslik": "x", "baslangic": "2026-12-28T14:00",
                                               "sahip": ka}).status_code == 403
    assert b.delete(f"/api/takvim/olaylar/{musteri}?sahip={ka}").status_code == 403
    # Başkasının takviminden davet gönderilmez
    hb = b.get("/api/ben").json()["hesaplar"][0]["id"]
    assert b.post("/api/takvim/olaylar", json={"baslik": "y", "baslangic": "2026-12-29T10:00", "sahip": ka,
                                               "hesap": hb, "katilimcilar": "z@x.com"}).status_code == 400
    assert b.delete(f"/api/takvim/olaylar/{ucus}?sahip={ka}").status_code == 200
    assert "Uçuş TK2412" not in {o["title"] for o in a.get(f"/api/takvim/olaylar?{ARALIK}").json()}

    # Asistan listeden çıkarırsa paylaşım biter
    assert b.delete(f"/api/takvim/bana-acilan/{ka}").status_code == 200
    assert b.post("/api/takvim/olaylar", json={"baslik": "z", "baslangic": "2026-12-27T08:00", "sahip": ka}).status_code == 404


def test_gorusme_baglantisi_davette(uygulama):
    c = istemci_ac(uygulama, "tk-toplanti@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    adres = "https://meet.example.com/lepus-abc123"
    assert c.post("/api/takvim/olaylar", json={"baslik": "x", "baslangic": "2026-12-24T10:00",
                                               "toplanti": "javascript:alert(1)"}).status_code == 400
    onceki = len(SUNUCU.giden)
    r = c.post("/api/takvim/olaylar", json={"baslik": "Haftalık", "baslangic": "2026-12-24T10:00", "aciklama": "Gündem",
                                            "toplanti": adres, "hesap": hid, "katilimcilar": "ekip@example.org"})
    assert r.status_code == 200 and r.json()["davet_gonderildi"]
    msg = SUNUCU.giden[onceki][1]
    assert adres in msg.get_body(("plain",)).get_content()
    ics = next(p for p in msg.walk() if p.get_content_type() == "text/calendar").get_content()
    ev = icalendar.Calendar.from_ical(ics).walk("VEVENT")[0]
    assert str(ev["X-LEPUSPOSTA-TOPLANTI"]) == adres and adres in str(ev["DESCRIPTION"])
    # Takvimde bağlantı ayrı alan; açıklamada tekrar edilmez (düzenlerken çoğalmasın)
    o = next(o for o in c.get(f"/api/takvim/olaylar?{ARALIK}").json() if o["title"] == "Haftalık")
    assert o["extendedProps"]["toplanti"] == adres and o["extendedProps"]["aciklama"] == "Gündem"


def test_gelen_davette_gorusme_bulunur():
    def ev(**alanlar):
        e = icalendar.Event()
        for k, v in alanlar.items():
            e.add(k.replace("_", "-"), v)
        return e
    assert takvim.toplanti_bul(ev(DESCRIPTION="Katılmak için: https://teams.microsoft.com/l/meetup-join/19%3a. Teşekkürler")) \
        == "https://teams.microsoft.com/l/meetup-join/19%3a"
    assert takvim.toplanti_bul(ev(LOCATION="https://meet.jit.si/ProjeX")) == "https://meet.jit.si/ProjeX"
    assert takvim.toplanti_bul(ev(X_GOOGLE_CONFERENCE="https://meet.google.com/abc-defg-hij")) == "https://meet.google.com/abc-defg-hij"
    assert takvim.toplanti_bul(ev(DESCRIPTION="Menü: https://restoran.com/menu", URL="https://firma.com/etkinlik")) == ""
    assert takvim.toplanti_bul(ev(X_MICROSOFT_SKYPETEAMSMEETINGURL="javascript:alert(1)")) == ""


def test_davet_ozeti_ve_paylasilan_gorunum(uygulama):
    """Postadan gelen davetin görüşme bağlantısı hem okuma bölmesinde hem takvimde görünür."""
    c = istemci_ac(uygulama, "tk-davetli@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    cal = icalendar.Calendar()
    cal.add("METHOD", "REQUEST")
    e = icalendar.Event()
    e.add("UID", "dis-123@baska")
    e.add("SUMMARY", "Tanışma")
    e.add("DTSTART", takvim._dt("2026-12-26T15:00", False))
    e.add("DTEND", takvim._dt("2026-12-26T16:00", False))
    e.add("LOCATION", "https://meet.jit.si/Tanisma")
    e.add("ORGANIZER", "mailto:dis@baska.com")
    cal.add_component(e)
    m = email.message.EmailMessage()
    m["From"], m["Subject"] = "dis@baska.com", "Davet: Tanışma"
    m.set_content("Davet")
    m.add_alternative(cal.to_ical().decode(), subtype="calendar", params={"method": "REQUEST"})
    kutu = SUNUCU.kutu("tk-davetli@example.com")["INBOX"]
    uid = max(kutu, default=0) + 1
    kutu[uid] = ["dis@baska.com", "Davet: Tanışma", set(), m.as_bytes()]
    d = c.get(f"/api/hesaplar/{hid}/mesajlar/{uid}").json()["davetler"]
    assert d and d[0]["toplanti"] == "https://meet.jit.si/Tanisma"
    o = next(o for o in c.get(f"/api/takvim/olaylar?{ARALIK}").json() if o["title"] == "Tanışma")
    assert o["extendedProps"]["toplanti"] == "https://meet.jit.si/Tanisma" and o["extendedProps"]["kaynak"] == "posta"


def test_jitsi_odasi(uygulama, monkeypatch):
    c = istemci_ac(uygulama, "tk-jitsi@example.com")
    assert c.get("/api/takvim/ayar").json() == {"jitsi": False}
    assert c.post("/api/takvim/jitsi").status_code == 404
    monkeypatch.setattr(ayar, "JITSI_ADRES", "https://gorusme.example.com")
    assert c.get("/api/takvim/ayar").json() == {"jitsi": True}
    a1, a2 = c.post("/api/takvim/jitsi").json()["adres"], c.post("/api/takvim/jitsi").json()["adres"]
    assert a1.startswith("https://gorusme.example.com/lepus-") and a1 != a2
    # Kendi sunucusundaki bağlantı gelen davette de tanınır
    e = icalendar.Event()
    e.add("DESCRIPTION", f"Bağlantı: {a1}")
    assert takvim.toplanti_bul(e) == a1
