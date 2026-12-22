"""Telefon uygulaması: native giriş, geçiş kodu, anahtar yenileme ve yeni posta bildirimi."""
import json

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient

from lepusposta import bildirim, db, depo

from .conftest import SIFRE, SUNUCU, istemci_ac


def _tel(uygulama):
    c = TestClient(uygulama)
    c.headers["X-LP"] = "1"
    return c


def _giris(c, email, **ek):
    r = c.post("/api/mobil/giris", json={"email": email, "sifre": SIFRE, "cihaz": {"ad": "S23"}, **ek})
    assert r.status_code == 200, r.text
    return r.json()


def _gir(uygulama, gecis, sonra=None):
    w = TestClient(uygulama, follow_redirects=False)
    r = w.get("/api/mobil/gir" + (f"?sonra={sonra}" if sonra else ""), headers={"X-Lepus-Gecis": gecis})
    return w, r


def test_giris_gecis_kodu_tek_kullanimlik(uygulama):
    c = _tel(uygulama)
    assert c.post("/api/mobil/giris", json={"email": "tel@example.com", "sifre": "yanlis"}).status_code == 401
    g = _giris(c, "tel@example.com")
    assert g["kullanici"]["email"] == "tel@example.com" and g["hesaplar"][0]["email"] == "tel@example.com"
    w, r = _gir(uygulama, g["gecis"], "/posta?h=1")
    assert r.status_code == 303 and r.headers["location"] == "/posta?h=1"
    assert w.get("/api/ben").status_code == 200
    # Aynı kod ikinci kez işe yaramaz; kodsuz da girilmez
    w2, r2 = _gir(uygulama, g["gecis"])
    assert r2.headers["location"] == "/" and w2.get("/api/ben").status_code == 401
    assert _gir(uygulama, "")[1].headers["location"] == "/"


def test_gir_baska_siteye_yonlendirmez(uygulama):
    c = _tel(uygulama)
    for kotu in ("//kotu.com", "/\\kotu.com", "https://kotu.com", "/api/ben"):
        g = _giris(c, "yon@example.com")
        assert _gir(uygulama, g["gecis"], kotu)[1].headers["location"] == "/posta", kotu


def test_anahtar_yenilenir_ve_cikis(uygulama):
    c = _tel(uygulama)
    g = _giris(c, "anahtar@example.com", push_token="tok-1")
    y = c.post("/api/mobil/yenile", json={"anahtar": g["anahtar"]})
    assert y.status_code == 200 and y.json()["anahtar"] != g["anahtar"]
    assert _gir(uygulama, y.json()["gecis"])[0].get("/api/ben").status_code == 200
    # Eski anahtar artık geçmez
    assert c.post("/api/mobil/yenile", json={"anahtar": g["anahtar"]}).status_code == 401
    yeni = y.json()["anahtar"]
    assert db.tek("SELECT push_token FROM mobil_cihazlar WHERE kullanici_id=(SELECT id FROM kullanicilar "
                  "WHERE email='anahtar@example.com')")["push_token"] == "tok-1"
    assert c.post("/api/mobil/cikis", json={"anahtar": yeni}).status_code == 200
    assert c.post("/api/mobil/yenile", json={"anahtar": yeni}).status_code == 401


def test_kapatilan_kullanici_yenileyemez(uygulama):
    c = _tel(uygulama)
    g = _giris(c, "kapali@example.com")
    db.calistir("UPDATE kullanicilar SET aktif=false WHERE email='kapali@example.com'")
    assert c.post("/api/mobil/yenile", json={"anahtar": g["anahtar"]}).status_code == 401


def test_ayni_telefon_tek_kayitta_bildirim_alir(uygulama):
    c = _tel(uygulama)
    _giris(c, "cift@example.com", push_token="tok-ayni")
    _giris(c, "cift@example.com", push_token="tok-ayni")
    assert db.tek("SELECT count(*) AS n FROM mobil_cihazlar WHERE push_token='tok-ayni'")["n"] == 1


def test_yeni_postalar(uygulama):
    istemci_ac(uygulama, "bil@example.com")
    k = db.tek("SELECT id FROM kullanicilar WHERE email='bil@example.com'")
    h = depo.hesap(depo.hesaplar(k["id"])[0]["id"])
    kutu = SUNUCU.kutu("bil@example.com")["INBOX"]
    kutu[1] = ["Eski <eski@x.com>", "Eski posta", set()]
    assert bildirim.yeni_postalar(h) == []           # ilk bakış: yalnız iz
    kutu[2] = ["Ayşe Yılmaz <ayse@x.com>", "Teklif", set()]
    kutu[3] = ["Okunmuş <o@x.com>", "Okundu", {"\\Seen"}]
    assert bildirim.yeni_postalar(h) == [{"uid": 2, "kimden": "Ayşe Yılmaz", "konu": "Teklif"}]
    assert bildirim.yeni_postalar(h) == []


def test_tur_bildirim_gonderir_ve_gecersiz_belirteci_siler(uygulama, monkeypatch):
    c = _tel(uygulama)
    _giris(c, "tur@example.com", push_token="tok-tur")
    giden = []

    def gonder(a, token, baslik, metin, veri, kanal, etiket):
        giden.append((token, baslik, metin, veri, kanal))
        return "gecersiz" if len(giden) > 1 else "tamam"
    monkeypatch.setattr(bildirim, "anahtar_oku", lambda: {"project_id": "p"})
    monkeypatch.setattr(bildirim, "gonder", gonder)
    kutu = SUNUCU.kutu("tur@example.com")["INBOX"]
    bildirim.turu(1)                                  # iz bırakır
    kutu[5] = ["Mehmet <m@x.com>", "Merhaba", set()]
    assert bildirim.turu(1) == 1
    token, baslik, metin, veri, kanal = giden[0]
    assert (token, baslik, metin, veri["uid"]) == ("tok-tur", "Mehmet", "Merhaba", 5) and kanal == f"hesap-{veri['hesap']}"
    # Çok posta: tek özet; belirteç geçersizse silinir
    for u in range(6, 11):
        kutu[u] = [f"K{u} <k{u}@x.com>", "x", set()]
    bildirim.turu(1)
    assert giden[1][1] == "5 yeni posta"
    assert db.tek("SELECT push_token FROM mobil_cihazlar WHERE kullanici_id=(SELECT id FROM kullanicilar "
                  "WHERE email='tur@example.com')")["push_token"] is None


def test_bildirim_kapaliysa_taranmaz(uygulama, monkeypatch):
    c = _tel(uygulama)
    _giris(c, "sessiz@example.com", push_token="tok-sessiz", bildirim=False)
    monkeypatch.setattr(bildirim, "anahtar_oku", lambda: {"project_id": "p"})
    assert all(x["kullanici_id"] != db.tek("SELECT id FROM kullanicilar WHERE email='sessiz@example.com'")["id"]
               for x in bildirim.izlenen_hesaplar())


def test_yonetim_fcm_anahtari(uygulama):
    y = istemci_ac(uygulama, "fcmyon@example.com", yonetici=True)
    u = istemci_ac(uygulama, "fcmuye@example.com")
    assert u.get("/api/yonetim/bildirim").status_code == 403
    assert y.put("/api/yonetim/bildirim", json={"anahtar": "{}"}).status_code == 400
    assert y.put("/api/yonetim/bildirim", json={"anahtar": "bozuk"}).status_code == 400
    pem = rsa.generate_private_key(public_exponent=65537, key_size=2048).private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    a = {"type": "service_account", "project_id": "lepusposta", "client_email": "x@lepusposta.iam.gserviceaccount.com",
         "private_key": pem}
    assert y.put("/api/yonetim/bildirim", json={"anahtar": json.dumps(a)}).status_code == 200
    d = y.get("/api/yonetim/bildirim").json()
    assert d["var"] and d["proje"] == "lepusposta"
    # Anahtar veritabanında açık durmaz
    assert b"PRIVATE KEY" not in bytes(db.tek("SELECT deger FROM sistem_ayarlari WHERE ad='fcm'")["deger"])
    assert y.post("/api/yonetim/bildirim/dene").status_code == 409     # telefonu yok
    assert y.delete("/api/yonetim/bildirim").status_code == 200 and not y.get("/api/yonetim/bildirim").json()["var"]
