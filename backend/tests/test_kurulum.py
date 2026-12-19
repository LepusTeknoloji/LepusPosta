"""İlk kurulum sihirbazı: kod, sunucu bulma, kurulum."""
import psycopg

from lepusposta import ayar, db
from lepusposta.api import kurulum
from tests.conftest import SIFRE, TEST_DB


def test_kurulu_iken_kapali(uygulama):
    from fastapi.testclient import TestClient
    c = TestClient(uygulama)
    c.headers["X-LP"] = "1"
    assert c.get("/api/kurulum").json() == {"kurulu": True}
    assert c.post("/api/kurulum/bul", json={"kod": kurulum.kod(), "alan": "example.com"}).status_code == 409


def test_kurulum_akisi(uygulama, monkeypatch):
    """Boş veritabanında: yanlış kod, sunucu bulma, kurulum, ikinci kurulum reddi."""
    from fastapi.testclient import TestClient
    # Ayrı şemada boş bir LepusPosta: firmalar boş
    with psycopg.connect(TEST_DB, autocommit=True) as c:
        c.execute("DROP SCHEMA IF EXISTS kurulum_test CASCADE; CREATE SCHEMA kurulum_test")
    eski = db._havuz if hasattr(db, "_havuz") else None
    monkeypatch.setattr(ayar, "DB_URL", TEST_DB + ("&" if "?" in TEST_DB else "?") + "options=-csearch_path%3Dkurulum_test")
    monkeypatch.setattr(db, "_havuz", None, raising=False)
    try:
        db.goc()
        (ayar.VERI / kurulum.KOD_DOSYA).unlink(missing_ok=True)
        kurulum.acilista_duyur()
        kod = kurulum.kod()
        assert len(kod) == 14 and (ayar.VERI / kurulum.KOD_DOSYA).exists()
        c = TestClient(uygulama)
        c.headers["X-LP"] = "1"
        assert c.get("/api/kurulum").json() == {"kurulu": False}
        assert c.post("/api/kurulum/bul", json={"kod": "YANLIS", "alan": "example.net"}).status_code == 403
        monkeypatch.setattr(kurulum, "_dene", lambda h, p: {"host": h, "port": p, "ad_denetimi": h != "example.net"}
                            if (h, p) in {("mail.example.net", 993), ("example.net", 587)} else None)
        b = c.post("/api/kurulum/bul", json={"kod": kod.lower(), "alan": "example.net"}).json()
        assert b["imap"] == {"host": "mail.example.net", "port": 993, "ad_denetimi": True}
        assert b["smtp"] == {"host": "example.net", "port": 587, "ad_denetimi": False}
        govde = {"kod": kod, "firma": "Örnek Ltd.", "email": "Yonetici@Example.net", "sifre": SIFRE,
                 "alanlar": [{"alan": "example.net", "imap_host": "mail.example.net", "smtp_host": "example.net", "smtp_port": 587}]}
        assert c.post("/api/kurulum", json={**govde, "email": "x@baska.com"}).status_code == 400
        assert c.post("/api/kurulum", json={**govde, "sifre": "yanlis"}).status_code == 400
        r = c.post("/api/kurulum", json=govde)
        assert r.status_code == 200, r.text
        assert r.json()["kullanici"]["rol"] == "yonetici" and r.json()["kullanici"]["email"] == "yonetici@example.net"
        assert c.get("/api/ben").status_code == 200                         # oturum açıldı
        assert not (ayar.VERI / kurulum.KOD_DOSYA).exists()
        assert c.post("/api/kurulum", json=govde).status_code == 409        # ikinci kez olmaz
        assert db.tek("SELECT smtp_port FROM alan_adlari WHERE alan='example.net'")["smtp_port"] == 587
    finally:
        db.kapat()
        monkeypatch.setattr(db, "_havuz", eski, raising=False)
