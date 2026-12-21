import io

from fastapi.testclient import TestClient

from lepusposta import db
from tests.conftest import SIFRE, SUNUCU, istemci_ac


def test_giris_kurallari(uygulama):
    c = TestClient(uygulama)
    c.headers["X-LP"] = "1"
    assert c.post("/api/giris", json={"email": "a@baska.com", "sifre": SIFRE}).status_code == 403
    assert c.post("/api/giris", json={"email": "ali@example.com", "sifre": "yanlis"}).status_code == 401
    assert c.get("/api/ben").status_code == 401
    r = c.post("/api/giris", json={"email": "Ali@Example.com", "sifre": SIFRE})
    assert r.status_code == 200 and r.json()["kullanici"]["email"] == "ali@example.com"
    ben = c.get("/api/ben").json()
    assert [h["email"] for h in ben["hesaplar"]] == ["ali@example.com"]
    assert ben["hesaplar"][0]["birincil"] and ben["hesaplar"][0]["sifre_var"]
    # Tekrar giriş yeni kullanıcı/hesap açmaz
    c.post("/api/giris", json={"email": "ali@example.com", "sifre": SIFRE})
    assert db.tek("SELECT count(*) AS n FROM hesaplar h JOIN kullanicilar k ON k.id=h.kullanici_id "
                  "WHERE k.email='ali@example.com'")["n"] == 1


def test_csrf_basligi(uygulama):
    c = istemci_ac(uygulama, "csrf@example.com")
    del c.headers["X-LP"]
    assert c.post("/api/etiketler", json={"ad": "x"}).status_code == 403


def test_kullanicilar_birbirinin_verisini_goremez(uygulama):
    a = istemci_ac(uygulama, "ayse@example.com")
    b = istemci_ac(uygulama, "burak@example.com")
    ha = a.get("/api/ben").json()["hesaplar"][0]["id"]
    assert b.get(f"/api/hesaplar/{ha}/klasorler").status_code == 404
    assert b.get(f"/api/hesaplar/{ha}/mesajlar").status_code == 404
    assert b.post("/api/hesaplar/" + str(ha) + "/dene").status_code == 404
    assert b.delete(f"/api/hesaplar/{ha}").status_code == 404
    eid = a.post("/api/etiketler", json={"ad": "Gizli"}).json()["id"]
    assert b.delete(f"/api/etiketler/{eid}").status_code == 404
    assert "Gizli" not in [e["ad"] for e in b.get("/api/etiketler").json()]
    kid = a.post("/api/kisiler", json={"email": "musteri@x.com", "ad": "Müşteri"}).json()["id"]
    assert b.put(f"/api/kisiler/{kid}", json={"email": "z@x.com"}).status_code == 404
    assert b.get("/api/kisiler").json() == []
    a.post("/api/takvim/olaylar", json={"baslik": "A toplantı", "baslangic": "2026-12-24T10:00"})
    olay = a.get("/api/takvim/olaylar?start=2026-12-20&end=2026-12-31").json()[0]
    assert b.get("/api/takvim/olaylar?start=2026-12-20&end=2026-12-31").json() == []
    assert b.delete(f"/api/takvim/olaylar/{olay['extendedProps']['kayit']}").status_code == 404
    # Başkasının hesabıyla kural / etiketle işlem yapılamaz
    hb = b.get("/api/ben").json()["hesaplar"][0]["id"]
    assert b.post("/api/kurallar", json={"hesap_id": ha, "alan": "kimden", "deger": "x", "eylem": "okundu"}).status_code == 404
    assert b.post("/api/kurallar", json={"hesap_id": hb, "alan": "kimden", "deger": "x", "eylem": "etiket",
                                         "hedef": str(eid)}).status_code == 400


def test_kurallar_ve_etiketler(uygulama):
    c = istemci_ac(uygulama, "kural@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    kutu = SUNUCU.kutu("kural@example.com")
    kutu["INBOX"].update({1: ["fatura@example.net", "Fatura", set()], 2: ["ali@okul.example.edu", "Ders programı", set()]})
    assert c.post(f"/api/hesaplar/{hid}/klasorler", json={"ad": "Faturalar"}).json()["ad"] == "INBOX.Faturalar"
    eid = c.post("/api/etiketler", json={"ad": "Okul", "renk": "#16a34a"}).json()["id"]
    r = c.post("/api/kurallar", json={"hesap_id": hid, "alan": "kimden", "deger": "fatura@", "eylem": "tasi",
                                     "hedef": "INBOX.Faturalar", "okundu": True})
    assert r.status_code == 200 and r.json()["uygulanan"] is None
    c.post("/api/kurallar", json={"hesap_id": hid, "alan": "konu", "deger": "programı", "eylem": "etiket", "hedef": str(eid)})
    # Varsayılan: yalnız yeni gelenler
    kutu["INBOX"][3] = ["fatura@iski.gov.tr", "Su faturası", set()]
    liste = c.get(f"/api/hesaplar/{hid}/mesajlar")  # Gelen Kutusu açılınca kural çalışır
    assert 3 in kutu["INBOX.Faturalar"] and "\\Seen" in kutu["INBOX.Faturalar"][3][2]
    assert 1 in kutu["INBOX"]
    assert c.post(f"/api/hesaplar/{hid}/kurallar/uygula").json()["uygulanan"] == 2
    assert 1 in kutu["INBOX.Faturalar"] and f"lepus_e{eid}" in kutu["INBOX"][2][2]
    assert len(c.get(f"/api/hesaplar/{hid}/kurallar").json()) == 2
    # Etiket silinince ona bağlı kural da silinir
    c.delete(f"/api/etiketler/{eid}")
    assert len(c.get(f"/api/hesaplar/{hid}/kurallar").json()) == 1
    assert liste.status_code == 200 and {m["konu"] for m in liste.json()["mesajlar"]} == {"Fatura", "Ders programı"}
    # Arka plan işçisi: yeni gelen postaya paralel turda da uygulanır
    from lepusposta.posta import kurallar
    kutu["INBOX"][4] = ["fatura@elektrik.example", "Elektrik", set()]
    assert kurallar.hepsini_uygula(4) >= 1 and 4 in kutu["INBOX.Faturalar"]


def test_mesaj_islemleri(uygulama, monkeypatch):
    from email.message import EmailMessage
    from lepusposta.posta import istemci
    c = istemci_ac(uygulama, "islem@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    kutu = SUNUCU.kutu("islem@example.com")
    kutu["INBOX"][5] = ["x@y.com", "Merhaba", set()]
    m = EmailMessage()
    m["From"], m["To"], m["Subject"], m["Message-ID"] = "X <x@y.com>", "islem@example.com", "Merhaba", "<5@y>"
    m.set_content("Selam\nnasılsın")
    m.add_attachment(b"%PDF", maintype="application", subtype="pdf", filename="teklif.pdf")
    monkeypatch.setattr(istemci, "ham", lambda h, k, u, okundu_isaretle=True, bayrak_dondur=False:
                        (m.as_bytes(), ["\\Seen", "lepus_e999"]) if bayrak_dondur else m.as_bytes())
    d = c.get(f"/api/hesaplar/{hid}/mesajlar/5").json()
    assert d["konu"] == "Merhaba" and d["ekler"][0]["ad"] == "teklif.pdf" and d["etiketler"] == []
    r = c.get(f"/api/hesaplar/{hid}/mesajlar/5/ekler/{d['ekler'][0]['i']}")
    assert r.content == b"%PDF" and "attachment" in r.headers["content-disposition"]
    y = c.get(f"/api/hesaplar/{hid}/mesajlar/5/yanit?mod=yanitla").json()
    assert y["kime"] == "X <x@y.com>" and y["konu"] == "Re: Merhaba" and "> Selam" in y["govde"]
    assert c.post(f"/api/hesaplar/{hid}/mesajlar/5/islem", json={"islem": "tasi", "hedef": "INBOX.Yok"}).status_code == 400
    assert c.post(f"/api/hesaplar/{hid}/mesajlar/5/islem", json={"islem": "okunmadi"}).status_code == 200
    r = c.post("/api/gonder", data={"hesap_id": hid, "kime": "Ayşe <ayse@musteri.com>, b@c.com", "konu": "Test",
                                     "govde": "x"}, files={"ekler": ("not.txt", io.BytesIO(b"abc"), "text/plain")})
    assert r.status_code == 200, r.text
    gonderen, msg = SUNUCU.giden[-1]
    assert gonderen == "islem@example.com" and msg["To"] == "Ayşe <ayse@musteri.com>, b@c.com"
    assert [p.get_filename() for p in msg.iter_attachments()] == ["not.txt"]
    sik = c.get("/api/kisiler/sik").json()
    assert {s["email"] for s in sik} == {"ayse@musteri.com", "b@c.com"}


def test_adres_defteri(uygulama):
    a = istemci_ac(uygulama, "selin@example.com")
    istemci_ac(uygulama, "deniz@example.com")
    istemci_ac(uygulama, "yabanci@example.org")
    a.put("/api/profil", json={"ad": "Selin Aksoy", "unvan": "Muhasebe", "telefon": "0212", "imza": "S."})
    rehber = {x["email"] for x in a.get("/api/kisiler/rehber").json()}
    assert "deniz@example.com" in rehber and "yabanci@example.org" not in rehber
    assert a.post("/api/kisiler", json={"email": "gecersiz"}).status_code == 400
    a.post("/api/kisiler", json={"ad": "Ayşe Demir", "email": "Ayse.Demir@musteri.com.tr", "firma": "Müşteri A.Ş."})
    assert a.post("/api/kisiler", json={"email": "ayse.demir@musteri.com.tr"}).status_code == 409
    oneri = a.get("/api/kisiler/oneri?q=de").json()
    assert ("Firma rehberi", "deniz@example.com") in [(o["grup"], o["email"]) for o in oneri]
    assert ("Kişilerim", "ayse.demir@musteri.com.tr") in [(o["grup"], o["email"]) for o in oneri]
    assert all(o["email"] != "selin@example.com" for o in oneri)  # kendisi önerilmez
    vcf = a.get("/api/kisiler/vcard").text
    assert "FN:Ayşe Demir" in vcf and "ORG:Müşteri A.Ş." in vcf
    b = istemci_ac(uygulama, "vcard@example.com")
    r = b.post("/api/kisiler/vcard", files={"dosya": ("k.vcf", io.BytesIO(
        (vcf + "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Kaya\\, M.\r\nEMAIL;TYPE=WORK:mk@hukuk.av.tr\r\nTITLE:Avukat\r\nEND:VCARD\r\n").encode()),
        "text/vcard")}).json()
    assert r == {"okunan": 2, "eklenen": 2}
    assert {k["ad"] for k in b.get("/api/kisiler").json()} == {"Ayşe Demir", "Kaya, M."}


def test_yonetim_ve_oturum_dusurme(uygulama):
    y = istemci_ac(uygulama, "yonetici@example.com", yonetici=True)
    u = istemci_ac(uygulama, "calisan@example.com")
    assert u.get("/api/yonetim/kullanicilar").status_code == 403
    kul = {x["email"]: x for x in y.get("/api/yonetim/kullanicilar").json()}
    ben = kul["yonetici@example.com"]["id"]
    assert y.patch(f"/api/yonetim/kullanicilar/{ben}", json={"aktif": False}).status_code == 400
    assert y.patch(f"/api/yonetim/kullanicilar/{kul['calisan@example.com']['id']}", json={"aktif": False}).status_code == 200
    assert u.get("/api/ben").status_code == 401           # açık oturum düştü
    assert u.post("/api/giris", json={"email": "calisan@example.com", "sifre": SIFRE}).status_code == 403
    assert y.post("/api/yonetim/alan-adlari", json={"alan": "ornek.com.tr", "imap_host": "mail.ornek.com.tr",
                                                    "smtp_host": "mail.ornek.com.tr"}).status_code == 200
    assert "ornek.com.tr" in [a["alan"] for a in y.get("/api/yonetim/alan-adlari").json()]


def test_yapay_zeka_anahtari_acik_donmez(uygulama):
    c = istemci_ac(uygulama, "ai@example.com")
    assert c.put("/api/profil/yapay-zeka", json={"anahtar": "abc"}).status_code == 400
    r = c.put("/api/profil/yapay-zeka", json={"anahtar": "sk-ant-gizli-1234567890-7Qx2", "aylik_sinir": 5}).json()
    assert r["bagli"] and r["son4"] == "7Qx2" and "gizli" not in str(r)
    assert db.tek("SELECT anahtar_enc FROM ai_ayarlari a JOIN kullanicilar k ON k.id=a.kullanici_id "
                  "WHERE k.email='ai@example.com'")["anahtar_enc"] is not None
    # Sağlayıcı değişince yeni anahtar şart; DeepSeek seçilebilir
    assert c.put("/api/profil/yapay-zeka", json={"saglayici": "deepseek", "model": "deepseek-chat"}).status_code == 400
    r = c.put("/api/profil/yapay-zeka", json={"saglayici": "deepseek", "model": "deepseek-chat",
                                              "anahtar": "sk-deepseek-anahtar-000000-AbCd"}).json()
    assert r["saglayici"] == "deepseek" and r["son4"] == "AbCd" and "deepseek-anahtar" not in str(r)
    assert c.put("/api/profil/yapay-zeka", json={"saglayici": "yok"}).status_code == 400
    assert c.delete("/api/profil/yapay-zeka/anahtar").json()["bagli"] is False


def test_hesap_ekle_ve_birincil_korunur(uygulama):
    c = istemci_ac(uygulama, "coklu@example.com")
    birincil = c.get("/api/ben").json()["hesaplar"][0]["id"]
    assert c.delete(f"/api/hesaplar/{birincil}").status_code == 400
    r = c.post("/api/hesaplar", json={"email": "coklu@example.org", "sifre": SIFRE,
                                      "imap_host": "mail.example.org", "smtp_host": "mail.example.org"})
    assert r.status_code == 200 and r.json()["baglanti_hatasi"] is None
    assert len(c.get("/api/ben").json()["hesaplar"]) == 2
    assert c.get("/api/okunmamis").json() == {str(birincil): 0, str(r.json()["id"]): 0}


def test_beni_hatirla(uygulama, monkeypatch):
    """İşaretsiz giriş kalıcı çerez vermez ve 12 saat sonra düşer; işaretli olan kullanıldıkça yenilenir."""
    from datetime import datetime, timedelta
    from lepusposta import guvenlik
    c = TestClient(uygulama)
    c.headers["X-LP"] = "1"
    r = c.post("/api/giris", json={"email": "ali@example.com", "sifre": SIFRE, "hatirla": False})
    assert r.status_code == 200 and "max-age" not in r.headers["set-cookie"].lower()
    assert c.get("/api/ben").status_code == 200

    gercek = datetime.now
    ileri = {"saat": 13}
    class Ileri(datetime):
        @classmethod
        def now(cls, tz=None):
            return gercek(tz) + timedelta(hours=ileri["saat"])
    monkeypatch.setattr(guvenlik, "datetime", Ileri)
    assert c.get("/api/ben").status_code == 401

    monkeypatch.setattr(guvenlik, "datetime", datetime)
    r = c.post("/api/giris", json={"email": "ali@example.com", "sifre": SIFRE, "hatirla": True})
    assert "max-age=2592000" in r.headers["set-cookie"].lower()
    ileri["saat"] = 25
    monkeypatch.setattr(guvenlik, "datetime", Ileri)
    r = c.get("/api/ben")
    assert r.status_code == 200 and "lp_oturum=" in r.headers.get("set-cookie", "")  # yenilendi


def test_zengin_metin_ve_taslak(uygulama):
    """HTML gövde: düz metin alternatifi + gömülü resim (cid); taslak kaydet → aç → gönder → taslak silinir."""
    import base64
    c = istemci_ac(uygulama, "zengin@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    kutu = SUNUCU.kutu("zengin@example.com")
    png = base64.b64encode(b"\x89PNG\r\n\x1a\nsahte").decode()
    html = (f'<p>Merhaba <b>Ayşe</b>,</p><ul><li>bir</li><li>iki</li></ul>'
            f'<table><tr><th>Ürün</th><th>Adet</th></tr><tr><td>OM</td><td>5</td></tr></table>'
            f'<p><img src="data:image/png;base64,{png}" alt="logo"></p><blockquote><p>eski ileti</p></blockquote>')
    # Taslak
    r = c.post("/api/taslak", data={"hesap_id": hid, "kime": "ayse@musteri.com", "konu": "Plan", "html": html})
    assert r.status_code == 200, r.text
    tuid = max(kutu["INBOX.Drafts"])
    assert "\\Draft" in kutu["INBOX.Drafts"][tuid][2]
    t = c.get(f"/api/hesaplar/{hid}/mesajlar/{tuid}/taslak?k=INBOX.Drafts").json()
    assert t["kime"] == "ayse@musteri.com" and t["konu"] == "Plan" and "<b>Ayşe</b>" in t["html"]
    assert t["taslak_uid"] == tuid
    # Taslaktan gönder
    r = c.post("/api/gonder", data={"hesap_id": hid, "kime": t["kime"], "konu": t["konu"], "html": html,
                                     "taslak_k": "INBOX.Drafts", "taslak_uid": tuid})
    assert r.status_code == 200, r.text
    assert tuid not in kutu["INBOX.Drafts"]
    _, msg = SUNUCU.giden[-1]
    duz = msg.get_body(preferencelist=("plain",)).get_content()
    htm = msg.get_body(preferencelist=("html",))
    assert "Merhaba Ayşe" in duz and "• bir" in duz and "> eski ileti" in duz
    assert "data:image" not in htm.get_content() and "cid:" in htm.get_content()
    resim = [p for p in msg.walk() if p.get_content_type() == "image/png"]
    assert len(resim) == 1 and resim[0]["Content-ID"] and resim[0].get_payload(decode=True).startswith(b"\x89PNG")
    # Yanıtta HTML alıntı + imza
    c.put("/api/profil", json={"ad": "Zengin", "imza": "Lepus <Teknoloji>"})
    sid = max(kutu["INBOX.Sent"])
    y = c.get(f"/api/hesaplar/{hid}/mesajlar/{sid}/yanit?mod=yanitla&k=INBOX.Sent").json()
    assert "<blockquote>" in y["html"] and "Lepus &lt;Teknoloji&gt;" in y["html"] and "<script" not in y["html"]


def test_onizleme_ve_toplu_islem(uygulama):
    from email.message import EmailMessage
    from tests.conftest import SUNUCU, istemci_ac
    from lepusposta.posta import istemci
    c = istemci_ac(uygulama, "liste@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    kutu = SUNUCU.kutu("liste@example.com")
    kutu["INBOX.Archive"] = {}
    istemci._klasor_onbellek.clear()

    def koy(uid, govde, html=None, cte=None):
        m = EmailMessage()
        m["From"], m["Subject"] = "a@b.com", f"Konu {uid}"
        m.set_content(govde, cte=cte) if cte else m.set_content(govde)
        if html:
            m.add_alternative(html, subtype="html")
        kutu["INBOX"][uid] = ["a@b.com", f"Konu {uid}", set(), m.as_bytes()]
    koy(1, "Merhaba,\n\nToplantı salı 14:00'te.\n> eski alıntı\n-- \nimza")
    koy(2, "Çok uzun ğüşiöç " * 300, cte="base64")
    koy(3, "düz", html="<html><head><style>p{}</style></head><body><p>Fiyat &amp; teslim</p></body></html>")
    kutu["INBOX"][3][3] = kutu["INBOX"][3][3]  # çok parçalı: ilk düz metin seçilir
    m = {x["uid"]: x["onizleme"] for x in c.get(f"/api/hesaplar/{hid}/mesajlar").json()["mesajlar"]}
    assert m[1] == "Merhaba, Toplantı salı 14:00'te."
    assert m[2].startswith("Çok uzun ğüşiöç") and len(m[2]) == 200
    assert m[3] == "düz"
    assert istemci.onizleme(b"Content-Type: text/html; charset=utf-8\r\n", b"<style>x{}</style><b>Fiyat &amp; teslim</b>") == "Fiyat & teslim"
    # Toplu işlemler
    yol = f"/api/hesaplar/{hid}/toplu"
    assert c.post(yol, json={"uidler": [1, 2], "islem": "okundu"}).json()["sayi"] == 2
    assert "\\Seen" in kutu["INBOX"][1][2] and "\\Seen" in kutu["INBOX"][2][2]
    eid = c.post("/api/etiketler", json={"ad": "Toplu", "renk": "#ff0000"}).json()["id"]
    c.post(yol, json={"uidler": [1, 3], "islem": "etiket_ekle", "etiket": eid})
    assert f"lepus_e{eid}" in kutu["INBOX"][3][2]
    assert c.post(yol, json={"uidler": [1], "islem": "spam"}).status_code == 200  # Spam klasörü yoksa oluşturulur
    assert 1 in kutu["INBOX.Junk"] and 1 not in kutu["INBOX"]
    assert c.post(yol, json={"klasor": "INBOX.Junk", "uidler": [1], "islem": "tasi", "hedef": "INBOX"}).status_code == 200
    assert c.post(yol, json={"uidler": [1], "islem": "arsiv"}).status_code == 200 and 1 in kutu["INBOX.Archive"]
    assert c.post(yol, json={"uidler": [2, 3], "islem": "sil"}).status_code == 200
    assert not kutu["INBOX"] and {2, 3} <= set(kutu["INBOX.Trash"])
    assert c.post(yol, json={"uidler": [9], "islem": "uçur"}).status_code == 400
    assert c.post(yol, json={"uidler": [], "islem": "sil"}).status_code == 422
