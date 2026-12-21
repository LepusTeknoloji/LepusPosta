"""Hesap, etiket ve kullanıcı verisine erişim. Her okuma kullanıcıya süzülür."""
from . import db, guvenlik

HESAP_ALANLARI = ("ad", "email", "kullanici", "imap_host", "imap_port", "smtp_host", "smtp_port",
                  "ad_denetimi", "renk")


def etiket_anahtar(eid) -> str:
    """IMAP anahtar kelimesi; posta sunucusunda mesajın bayrağı olarak durur."""
    return f"lepus_e{eid}"


def hesaplar(kid: int) -> list[dict]:
    return db.sorgu(
        "SELECT id, kullanici_id, ad, email, kullanici, imap_host, imap_port, smtp_host, smtp_port, ad_denetimi, "
        "renk, birincil, sira, oto_sil_gun, oto_sil_kalici, oto_sil_son, oto_sil_son_sayi, oto_sil_hata, "
        "spam_sil_gun, spam_sil_son, spam_sil_son_sayi, spam_sil_hata, "
        "sifre_enc IS NOT NULL AS sifre_var FROM hesaplar WHERE kullanici_id=%s "
        "ORDER BY birincil DESC, sira, id", (kid,))


def hesap(hid: int, kid: int | None = None) -> dict | None:
    """Şifresi çözülmüş hesap. kid verilirse yalnız o kullanıcının hesabı döner."""
    if kid is None:
        r = db.tek("SELECT * FROM hesaplar WHERE id=%s", (hid,))
    else:
        r = db.tek("SELECT * FROM hesaplar WHERE id=%s AND kullanici_id=%s", (hid, kid))
    if not r:
        return None
    r["sifre"] = guvenlik.coz(r.pop("sifre_enc"))
    return r


def etiketler(kid: int) -> list[dict]:
    return [r | {"anahtar": etiket_anahtar(r["id"])}
            for r in db.sorgu("SELECT id, ad, renk FROM etiketler WHERE kullanici_id=%s ORDER BY ad", (kid,))]


def kullanici(kid: int) -> dict | None:
    return db.tek("SELECT k.*, f.ad AS firma_ad FROM kullanicilar k JOIN firmalar f ON f.id=k.firma_id WHERE k.id=%s",
                  (kid,))


def calisan_hesaplar() -> list[dict]:
    """Arka plan işleri için: etkin kullanıcıların şifresi kayıtlı hesapları."""
    return db.sorgu("SELECT h.id FROM hesaplar h JOIN kullanicilar k ON k.id=h.kullanici_id "
                    "WHERE k.aktif AND h.sifre_enc IS NOT NULL ORDER BY h.id")
