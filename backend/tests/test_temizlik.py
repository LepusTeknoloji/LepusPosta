"""Gece temizliği: Gelen Kutusu'ndaki eski, yıldızsız, etiketsiz postalar silinir; ayar hesap başına."""
from datetime import datetime, timedelta

from lepusposta import db, temizlik
from lepusposta.gorev import TZ
from tests.conftest import SUNUCU, istemci_ac


def _posta(kutu, uid, gun_once, bayraklar=()):
    tarih = (datetime.now(TZ) - timedelta(days=gun_once)).strftime("%a, %d %b %Y 10:00:00 +0300")
    kutu[uid] = ["a@example.org", f"posta {uid}", set(bayraklar),
                 f"From: a@example.org\r\nSubject: posta {uid}\r\nDate: {tarih}\r\n\r\nmerhaba".encode()]


def _hazirla(email):
    k = SUNUCU.kutu(email)
    k["INBOX"].clear()
    k["INBOX.Trash"].clear()
    _posta(k["INBOX"], 1, 45)                          # eski → silinir
    _posta(k["INBOX"], 2, 45, ["\\Seen"])              # eski, okunmuş → silinir
    _posta(k["INBOX"], 3, 45, ["\\Flagged"])           # yıldızlı → kalır
    _posta(k["INBOX"], 4, 45, ["lepus_e7"])            # etiketli → kalır
    _posta(k["INBOX"], 5, 10)                          # yeni → kalır
    k.setdefault("INBOX.Projeler", {})
    _posta(k["INBOX.Projeler"], 1, 400)                # klasöre taşınmış → kalır
    return k


def _ayarla(c, hid, **x):
    h = next(h for h in c.get("/api/hesaplar").json() if h["id"] == hid)
    govde = {a: h[a] for a in ("email", "ad", "kullanici", "imap_host", "imap_port", "smtp_host", "smtp_port",
                               "ad_denetimi", "renk", "oto_sil_gun", "oto_sil_kalici")}
    return c.put(f"/api/hesaplar/{hid}", json={**govde, **x})


def test_gece_temizligi(uygulama):
    c = istemci_ac(uygulama, "temiz@example.com")
    hid = c.get("/api/ben").json()["hesaplar"][0]["id"]
    k = _hazirla("temiz@example.com")
    gece = datetime.now(TZ).replace(hour=0, minute=1)

    assert temizlik.gece_temizligi(gece + timedelta(days=1)) == 0            # kapalıyken dokunmaz
    assert _ayarla(c, hid, oto_sil_gun=3).status_code == 422                 # en az 7 gün
    assert _ayarla(c, hid, oto_sil_gun=30).status_code == 200
    h = next(h for h in c.get("/api/hesaplar").json() if h["id"] == hid)
    assert h["oto_sil_gun"] == 30 and h["oto_sil_kalici"] and h["oto_sil_son"] == str(gece.date())

    assert temizlik.gece_temizligi(gece) == 0                                # açıldığı gün çalışmaz
    assert temizlik.gece_temizligi(gece + timedelta(days=1, hours=8)) == 0   # sabah 6'dan sonra çalışmaz
    assert temizlik.gece_temizligi(gece + timedelta(days=1)) == 2            # ertesi gece
    assert sorted(k["INBOX"]) == [3, 4, 5] and not k["INBOX.Trash"] and k["INBOX.Projeler"]
    assert temizlik.gece_temizligi(gece + timedelta(days=1, hours=1)) == 0   # aynı gece ikinci kez yok
    h = db.tek("SELECT oto_sil_son_sayi, oto_sil_hata FROM hesaplar WHERE id=%s", (hid,))
    assert h == {"oto_sil_son_sayi": 2, "oto_sil_hata": None}

    # Çöp kutusuna taşıma kipi
    k = _hazirla("temiz@example.com")
    assert _ayarla(c, hid, oto_sil_gun=30, oto_sil_kalici=False).status_code == 200
    assert temizlik.gece_temizligi(gece + timedelta(days=2)) == 2
    assert sorted(k["INBOX"]) == [3, 4, 5] and sorted(k["INBOX.Trash"]) == [1, 2]

    # Kapatınca durur
    k = _hazirla("temiz@example.com")
    assert _ayarla(c, hid, oto_sil_gun=None).status_code == 200
    assert temizlik.gece_temizligi(gece + timedelta(days=3)) == 0 and len(k["INBOX"]) == 5
