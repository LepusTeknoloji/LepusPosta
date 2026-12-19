"""Yapılacaklar: metin çözme, görev uçları, takvim, hatırlatma, postadan görev."""
from datetime import date, datetime, time, timedelta

from lepusposta import db, gorev
from tests.conftest import SUNUCU, istemci_ac

CUMA = date(2026, 12, 18)


def coz(m):
    return gorev.metin_coz(m, CUMA)


def test_metin_coz():
    assert coz("Ayşe Hanım'ı ara yarın 10:00") == {"baslik": "Ayşe Hanım'ı ara", "tarih": date(2026, 12, 19), "saat": time(10), "onemli": False}
    assert coz("Toplantı pazartesi saat 14") ["tarih"] == date(2026, 12, 21)
    assert coz("Toplantı pazartesi saat 14")["saat"] == time(14)
    assert coz("rapor cumaya")["tarih"] == date(2026, 12, 25)          # bugün cuma → gelecek cuma
    assert coz("haftaya salı sunum")["tarih"] == date(2026, 12, 29)
    assert coz("Fatura öde 28.12 !") == {"baslik": "Fatura öde", "tarih": date(2026, 12, 28), "saat": None, "onemli": True}
    assert coz("yedek 5 ocak")["tarih"] == date(2027, 1, 5)
    assert coz("yedek 03.01.2027 9.30")["saat"] == time(9, 30)
    assert coz("teklif 10.12")["tarih"] == date(2027, 12, 10)          # geçmiş gün → gelecek yıl
    assert coz("v2.0 sürümünü incele") == {"baslik": "v2.0 sürümünü incele", "tarih": None, "saat": None, "onemli": False}
    assert coz("Cumartesi pazarı") ["tarih"] == date(2026, 12, 19) and coz("Cumartesi pazarı")["baslik"] == "pazarı"


def test_gorev_akisi_takvim_ve_hatirlatma(uygulama):
    c = istemci_ac(uygulama, "gorev@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    lid = c.post("/api/gorev-listeleri", json={"ad": "İş"}).json()["id"]
    assert c.post("/api/gorev-listeleri", json={"ad": "İş"}).status_code == 409
    bugun = datetime.now(gorev.TZ).date()
    g = c.post("/api/gorevler/hizli", json={"metin": "Rapor yaz yarın 10:00 !", "liste_id": lid, "takvimde": True}).json()
    assert g["baslik"] == "Rapor yaz" and g["saat"] == "10:00" and g["onemli"] and g["takvimde"]
    t = c.post("/api/gorevler/hizli", json={"metin": "Bugünlük iş", "tarih": str(bugun)}).json()
    assert t["tarih"] == str(bugun) and not t["takvimde"]
    assert c.post("/api/gorevler", json={"baslik": "x", "takvimde": True}).status_code == 400  # tarihsiz takvim
    assert [x["id"] for x in c.get("/api/gorevler?gorunum=bugun").json()] == [t["id"]]
    assert [x["id"] for x in c.get("/api/gorevler?gorunum=yaklasan").json()] == [g["id"]]
    assert c.get("/api/onaylar/sayi").json()["gorev"] == 1
    oz = c.get("/api/gorevler/ozet").json()
    assert oz["bugun"] == 1 and oz["listeler"][0]["sayi"] == 1
    # takvimde yalnız işaretli görev
    s = c.get(f"/api/takvim/olaylar?start={bugun}T00:00:00Z&end={bugun + timedelta(days=3)}T00:00:00Z").json()
    gorevli = [o for o in s if o.get("extendedProps", {}).get("kaynak") == "gorev"]
    assert len(gorevli) == 1 and gorevli[0]["title"] == "☐ Rapor yaz" and gorevli[0]["start"].endswith("10:00:00+03:00")
    assert not [o for o in c.get(f"/api/takvim/olaylar?start={bugun}T00:00:00Z&end={bugun + timedelta(days=3)}T00:00:00Z&gorevler=false").json()
                if o.get("extendedProps", {}).get("kaynak") == "gorev"]
    # tamamla → bugün görünümünde üstü çizili kalır, sayıdan düşer
    c.patch(f"/api/gorevler/{t['id']}/tamam", json={"tamam": True})
    assert c.get("/api/onaylar/sayi").json()["gorev"] == 0
    assert c.get("/api/gorevler?gorunum=tamamlanan").json()[0]["id"] == t["id"]
    # hatırlatma: 30 dk önce
    d = c.put(f"/api/gorevler/{g['id']}", json={**{a: g[a] for a in ("baslik", "notlar", "liste_id", "tarih", "saat", "takvimde", "onemli")},
                                                 "hatirlatma_dk": 30}).json()
    zaman = datetime.combine(date.fromisoformat(d["tarih"]), time(10), gorev.TZ)
    giden = len(SUNUCU.giden)
    assert gorev.hatirlatmalari_gonder(zaman - timedelta(minutes=31)) == 0
    assert gorev.hatirlatmalari_gonder(zaman - timedelta(minutes=29)) == 1
    assert gorev.hatirlatmalari_gonder(zaman) == 0                     # bir kez
    _, msg = SUNUCU.giden[-1]
    assert len(SUNUCU.giden) == giden + 1 and msg["Subject"] == "Hatırlatma: Rapor yaz" and "gorev@example.com" in msg["To"]
    assert db.tek("SELECT count(*) AS n FROM bildirimler WHERE baslik LIKE '⏰ Rapor%%'")["n"] == 1
    # saat değişince yeniden hatırlatılır
    c.put(f"/api/gorevler/{g['id']}", json={**{a: d[a] for a in ("baslik", "notlar", "liste_id", "tarih", "takvimde", "onemli", "hatirlatma_dk")}, "saat": "11:00"})
    assert not db.tek("SELECT hatirlatildi FROM gorevler WHERE id=%s", (g["id"],))["hatirlatildi"]
    # ertele, liste silinince görev kalır, başkası göremez
    assert c.post(f"/api/gorevler/{g['id']}/ertele", json={"gun": 1}).json()["tarih"] == str(date.fromisoformat(d["tarih"]) + timedelta(days=1))
    c.delete(f"/api/gorev-listeleri/{lid}")
    assert c.get(f"/api/gorevler/{g['id']}").json()["liste_id"] is None
    o = istemci_ac(uygulama, "baskasi@example.com")
    assert o.get(f"/api/gorevler/{g['id']}").status_code == 404
    assert o.post("/api/gorevler", json={"baslik": "x", "posta_hesap_id": hid, "posta_uid": 1}).status_code == 404
    # gelen postadan görev
    p = c.post("/api/gorevler", json={"baslik": "Siparişe dön", "tarih": str(bugun), "posta_hesap_id": hid, "posta_klasor": "INBOX",
                                      "posta_uid": 7, "posta_konu": "Sipariş gecikti!", "posta_kimden": "Mehmet Kaya"}).json()
    assert p["posta_uid"] == 7 and p["posta_konu"] == "Sipariş gecikti!"
    assert c.delete(f"/api/gorevler/{p['id']}").status_code == 200
