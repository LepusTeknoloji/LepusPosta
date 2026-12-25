"""Yönetim › Yapay zekâ istekleri: her sağlayıcı isteği metinsiz kaydedilir, yalnız yönetici ve kendi firması görür."""
import httpx
import openai
import pytest

from lepusposta import db
from lepusposta.yz import istek_kaydi, saglayici

from .conftest import istemci_ac
from .test_yz_imza import _yanit, _Sahte

ANAHTAR = "gizli-anahtar-123456"


class _Hatali(_Sahte):
    def create(self, **istek):
        if not self.yanitlar:
            r = httpx.Response(400, text='{"error": {"message": "missing thought_signature gizli-anahtar-123456"}}',
                               request=httpx.Request("POST", "https://x"))
            raise openai.BadRequestError("400", response=r, body=None)
        return super().create(**istek)


def test_kayit_ve_yetki(uygulama):
    yon, uye = istemci_ac(uygulama, "istekyon@example.com", yonetici=True), istemci_ac(uygulama, "istekuye@example.com")
    kid = db.tek("SELECT id FROM kullanicilar WHERE email='istekuye@example.com'")["id"]
    k = saglayici.OpenAIKonusma({"kid": kid, "saglayici": "gemini", "model": "gemini-3.1-flash-lite", "anahtar": ANAHTAR}, "sistem",
                                [saglayici.Arac("posta_ara", "ara", {"type": "object", "properties": {}})], 100)
    k.istemci, k.is_turu = _Hatali([_yanit({})]), "ajan"
    k.kullanici("ÇOK ÖZEL METİN")
    k.adim()
    k.arac_sonuclari([("c1", "BAŞKA ÖZEL METİN", False)])
    with pytest.raises(saglayici.YZHatasi):
        k.adim()

    U = "/api/yonetim/yz-istekler"
    assert uye.get(U).status_code == 403
    s = yon.get(U, params={"kullanici": kid}).json()["satirlar"]
    assert [(x["adim"], x["basarili"], x["http_durum"]) for x in s] == [(2, False, 400), (1, True, None)]
    assert s[1]["giris_token"] == 10 and s[1]["tutar_usd"] == pytest.approx((10 * .25 + 5 * 1.5) / 1e6)
    assert len(yon.get(U, params={"kullanici": kid, "hatali": True}).json()["satirlar"]) == 1
    assert uye.get(f"{U}/{s[0]['id']}").status_code == 403
    r = yon.get(f"{U}/{s[0]['id']}")
    assert "thought_signature" in r.json()["hata_yaniti"] and ANAHTAR not in r.text and "ÖZEL" not in r.text
    assert [m["rol"] for m in r.json()["yapi"]["mesajlar"]] == ["system", "user", "assistant", "tool"]
    assert r.json()["yapi"]["mesajlar"][2]["araclar"] == ["posta_ara"]

    # Başka firmanın kaydı görünmez
    with db.baglanti() as c:
        f = c.execute("INSERT INTO firmalar (ad) VALUES ('Diğer') RETURNING id").fetchone()["id"]
        c.execute("UPDATE kullanicilar SET firma_id=%s WHERE id=%s", (f, kid))
    assert yon.get(U, params={"kullanici": kid}).json()["satirlar"] == []
    assert yon.get(f"{U}/{s[0]['id']}").status_code == 404

    db.calistir("UPDATE yz_istekler SET zaman = now() - interval '31 days' WHERE kullanici_id=%s", (kid,))
    assert istek_kaydi.temizle() >= 2


def test_kayit_hatasi_isi_durdurmaz(monkeypatch):
    def patla(*a):
        raise RuntimeError("db yok")
    monkeypatch.setattr(istek_kaydi.db, "calistir", patla)
    k = saglayici.OpenAIKonusma({"kid": 1, "saglayici": "gemini", "model": "m", "anahtar": "x"}, "s", [], 10)
    k.istemci = _Sahte([_yanit({})])
    k.kullanici("x")
    assert k.adim().cagrilar
