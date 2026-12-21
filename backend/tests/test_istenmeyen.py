"""İstenmeyen (Junk): işaretleme klasörü yoksa oluşturur, gönderen kuralı, klasörün gece temizliği."""
from datetime import datetime, timedelta

from lepusposta import db, temizlik
from lepusposta.gorev import TZ
from tests.conftest import SUNUCU, istemci_ac
from tests.test_temizlik import _ayarla, _posta


def test_istenmeyen_isaretle_ve_kural(uygulama):
    c = istemci_ac(uygulama, "junk@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    kutu = SUNUCU.kutu("junk@example.com")
    kutu["INBOX"].update({1: ["kampanya@reklam.example.net", "Fırsat", set()], 2: ["ali@example.com", "Toplantı", set()],
                          3: ["haber@reklam.example.net", "Bülten", set()]})
    assert "INBOX.Junk" not in kutu
    liste = c.get(f"/api/hesaplar/{hid}/mesajlar").json()["mesajlar"]
    assert {m["uid"]: m["kimden_adres"] for m in liste}[1] == "kampanya@reklam.example.net"
    # Toplu işaretleme: klasör yoksa oluşturulur
    r = c.post(f"/api/hesaplar/{hid}/toplu", json={"klasor": "INBOX", "uidler": [1], "islem": "spam"})
    assert r.status_code == 200, r.text
    assert 1 in kutu["INBOX.Junk"] and 1 not in kutu["INBOX"]
    tur = {k["ad"]: k["tur"] for k in c.get(f"/api/hesaplar/{hid}/klasorler?tazele=true").json()}
    assert tur["INBOX.Junk"] == "spam"
    # Tek posta
    assert c.post(f"/api/hesaplar/{hid}/mesajlar/3/islem", json={"klasor": "INBOX", "islem": "spam"}).status_code == 200
    assert 3 in kutu["INBOX.Junk"]
    # Alan adına göre kural: yeni gelenler İstenmeyen'e
    r = c.post("/api/kurallar", json={"hesap_id": hid, "alan": "kimden", "deger": "@reklam.example.net", "eylem": "spam"})
    assert r.status_code == 200, r.text
    assert c.get(f"/api/hesaplar/{hid}/kurallar").json()[0]["ad"] == 'Kimden "@reklam.example.net" → İstenmeyen\'e taşı'
    kutu["INBOX"][4] = ["yeni@reklam.example.net", "Yine fırsat", set()]
    kutu["INBOX"][5] = ["ayse@example.com", "Merhaba", set()]
    c.get(f"/api/hesaplar/{hid}/mesajlar")
    assert 4 in kutu["INBOX.Junk"] and sorted(kutu["INBOX"]) == [2, 5]


def test_istenmeyen_gece_temizligi(uygulama):
    c = istemci_ac(uygulama, "junktemiz@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    k = SUNUCU.kutu("junktemiz@example.com")
    gece = datetime.now(TZ).replace(hour=0, minute=1)

    def hazirla():
        k["INBOX.Junk"] = {}
        _posta(k["INBOX.Junk"], 1, 3)
        _posta(k["INBOX.Junk"], 2, 1, ["\\Seen"])
        _posta(k["INBOX.Junk"], 3, 3, ["\\Flagged"])     # yıldızlı → kalır
        _posta(k["INBOX.Junk"], 4, 0)                    # bugün gelen → kalır
        k["INBOX"].clear()
        _posta(k["INBOX"], 1, 40)                        # Gelen Kutusu'na dokunulmaz
    hazirla()

    assert temizlik.istenmeyen_temizligi(gece + timedelta(days=1)) == 0          # kapalıyken dokunmaz
    assert _ayarla(c, hid, spam_sil_gun=-1).status_code == 422
    assert _ayarla(c, hid, spam_sil_gun=0).status_code == 200
    h = next(h for h in c.get("/api/hesaplar").json() if h["id"] == hid)
    assert h["spam_sil_gun"] == 0 and h["spam_sil_son"] == str(gece.date()) and h["oto_sil_gun"] is None
    assert temizlik.istenmeyen_temizligi(gece) == 0                              # açıldığı gün çalışmaz
    assert temizlik.istenmeyen_temizligi(gece + timedelta(days=1)) == 3          # ertesi gece: 1, 2 ve dünkü 4
    assert sorted(k["INBOX.Junk"]) == [3] and list(k["INBOX"]) == [1]
    assert db.tek("SELECT spam_sil_son_sayi, spam_sil_hata FROM hesaplar WHERE id=%s", (hid,)) == \
        {"spam_sil_son_sayi": 3, "spam_sil_hata": None}

    # 2 günden eskiler kipi
    hazirla()
    assert _ayarla(c, hid, spam_sil_gun=2).status_code == 200
    assert temizlik.istenmeyen_temizligi(gece + timedelta(days=2)) == 2          # 2 günden eski olan 1 ve 2
    assert sorted(k["INBOX.Junk"]) == [3, 4]
