"""Ek modül altyapısı: keşif, lisans, açma/kapama, göç, işçi kancası. Ana kod hiçbir gerçek modülü bilmez;
burada geçici bir "deneme" modülü kurulur."""
import base64
import json
import textwrap
from datetime import date

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from lepusposta import ayar, db, moduller

from .conftest import istemci_ac


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def lisans_yap(gizli, **bilgi) -> str:
    govde = "LPL1." + _b64(json.dumps(bilgi).encode())
    return govde + "." + _b64(gizli.sign(govde.encode()))


@pytest.fixture
def anahtar(monkeypatch):
    gizli = Ed25519PrivateKey.generate()
    acik = gizli.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
    monkeypatch.setattr(moduller, "LISANS_ACIK_ANAHTARLARI", [base64.b64encode(acik).decode()])
    moduller.onbellek_temizle()
    yield gizli
    moduller.onbellek_temizle()


@pytest.fixture(scope="module")
def deneme_modulu(tmp_path_factory, uygulama):
    kok = tmp_path_factory.mktemp("moduller")
    k = kok / "deneme-modul"
    (k / "lp_deneme" / "gocler").mkdir(parents=True)
    (k / "lp_deneme" / "on_yuz").mkdir()
    (k / "modul.json").write_text('{"paket": "lp_deneme"}')
    (k / "lp_deneme" / "gocler" / "001_deneme.sql").write_text("CREATE TABLE deneme_kayit (id serial PRIMARY KEY);")
    (k / "lp_deneme" / "on_yuz" / "index.js").write_text("export default function bagla(el) { el.textContent = 'x' }")
    (k / "lp_deneme" / "__init__.py").write_text(textwrap.dedent('''
        from pathlib import Path
        from fastapi import APIRouter
        from lepusposta.moduller import Modul
        r = APIRouter()
        SAYAC = []

        @r.get("/selam")
        def selam():
            return {"selam": True}

        acik = APIRouter()

        @acik.get("/{kod}")
        def herkese(kod: str):
            return {"kod": kod}

        MODUL = Modul(ad="deneme", baslik="Deneme", router=r, gocler=Path(__file__).parent / "gocler",
                      acik_router=acik, acik_onek="deneme-sayfa",
                      on_yuz=Path(__file__).parent / "on_yuz", isci=lambda: SAYAC.append(1) or 1,
                      menu=[{"baslik": "Deneme", "yol": "/m/deneme"}])
    '''))
    (kok / "bozuk").mkdir()
    (kok / "bozuk" / "modul.json").write_text('{"paket": "boyle_paket_yok"}')
    eski = ayar.MODUL_DIZINI
    ayar.MODUL_DIZINI = str(kok)
    moduller.kesfet(yenile=True)
    moduller.baglan(uygulama)
    yield
    ayar.MODUL_DIZINI = eski
    moduller.kesfet(yenile=True)


def test_lisans_dogrulama(anahtar):
    l = lisans_yap(anahtar, modul="deneme", musteri="Acme", bitis="2030-01-01", alanlar=["example.com"])
    assert moduller.lisans_coz(l, "deneme", ["example.com"])["musteri"] == "Acme"
    with pytest.raises(ValueError, match="başka bir modül"):
        moduller.lisans_coz(l, "crm", ["example.com"])
    with pytest.raises(ValueError, match="alan adları"):
        moduller.lisans_coz(l, "deneme", ["baska.com"])
    with pytest.raises(ValueError, match="süresi"):
        moduller.lisans_coz(l, "deneme", ["example.com"], bugun=date(2031, 1, 1))
    sahte = lisans_yap(Ed25519PrivateKey.generate(), modul="deneme")
    with pytest.raises(ValueError, match="doğrulanamadı"):
        moduller.lisans_coz(sahte, "deneme")
    with pytest.raises(ValueError, match="biçimi"):
        moduller.lisans_coz("rastgele", "deneme")


def test_anahtar_yoksa_hicbir_lisans_gecmez(monkeypatch, anahtar):
    l = lisans_yap(anahtar, modul="deneme")
    monkeypatch.setattr(moduller, "LISANS_ACIK_ANAHTARLARI", [])
    with pytest.raises(ValueError, match="tanımlı değil"):
        moduller.lisans_coz(l, "deneme")


def test_modul_kapaliyken_gorunmez_lisansla_acilir(uygulama, deneme_modulu, anahtar):
    yon = istemci_ac(uygulama, "modul.yonetici@example.com", yonetici=True)
    uye = istemci_ac(uygulama, "modul.uye@example.com")

    # Kurulu ama kapalı: uç 404, menüde yok, işçi çalışmaz
    assert yon.get("/api/m/deneme/selam").status_code == 404
    assert uye.get("/api/moduller").json() == []
    from fastapi.testclient import TestClient
    anonim = TestClient(uygulama)
    assert anonim.get("/deneme-sayfa/abc").status_code == 404        # modül kapalı: açık sayfa da yok
    assert moduller.isci_turu() == 0
    y = yon.get("/api/moduller/yonetim").json()
    assert [m["ad"] for m in y["moduller"]] == ["deneme"]
    assert any("bozuk" in yol for yol in y["hatalar"])
    assert uye.get("/api/moduller/yonetim").status_code == 403

    # Yanlış lisans reddedilir, tablo kurulmaz
    r = yon.post("/api/moduller/deneme/ac", json={"lisans": lisans_yap(anahtar, modul="baska")})
    assert r.status_code == 400 and "başka" in r.json()["hata"]
    assert not db.tek("SELECT to_regclass('deneme_kayit') AS t")["t"]

    # Doğru lisans: göç uygulanır, uç ve menü açılır, işçi kancası çalışır
    r = yon.post("/api/moduller/deneme/ac", json={"lisans": lisans_yap(anahtar, modul="deneme", musteri="Acme")})
    assert r.status_code == 200, r.text
    assert db.tek("SELECT to_regclass('deneme_kayit') AS t")["t"]
    assert db.tek("SELECT 1 AS x FROM sema_gocleri WHERE ad='modul:deneme/001_deneme.sql'")
    assert uye.get("/api/m/deneme/selam").json() == {"selam": True}
    assert anonim.get("/deneme-sayfa/abc").json() == {"kod": "abc"}   # oturumsuz açılır
    acik = uye.get("/api/moduller").json()
    assert acik[0]["ad"] == "deneme" and acik[0]["menu"][0]["yol"] == "/m/deneme"
    assert "bagla" in uye.get(acik[0]["on_yuz"]).text
    assert uye.get("/api/moduller/deneme/on-yuz/../__init__.py").status_code == 404
    assert moduller.isci_turu() == 1

    # Kapatınca yine 404; kayıtlı lisansla yeniden açılır
    assert yon.post("/api/moduller/deneme/kapat").status_code == 200
    assert uye.get("/api/m/deneme/selam").status_code == 404
    assert yon.post("/api/moduller/deneme/ac", json={}).status_code == 200
    assert uye.get("/api/m/deneme/selam").status_code == 200
