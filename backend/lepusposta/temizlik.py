"""Gece temizliği: hesap ayarında açıksa Gelen Kutusu'ndaki eski, taşınmamış, etiketsiz postaları siler.
Her gece 00:00'dan sonraki ilk işçi turunda (en geç 06:00'ya kadar) hesap başına günde bir kez çalışır."""
import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta

from . import ayar, db, depo
from .gorev import TZ
from .posta import istemci

log = logging.getLogger("temizlik")
SON_SAAT = 6   # gece kaçırılırsa (sunucu kapalıysa) sabah 6'dan sonra o gün çalışmaz, ertesi gece çalışır


def gece_temizligi(simdi: datetime | None = None) -> int:
    simdi = simdi or datetime.now(TZ)
    if simdi.hour >= SON_SAAT:
        return 0
    bugun = simdi.date()
    satirlar = db.sorgu(
        "SELECT h.id, h.oto_sil_gun, h.oto_sil_kalici FROM hesaplar h JOIN kullanicilar k ON k.id=h.kullanici_id "
        "WHERE k.aktif AND h.sifre_enc IS NOT NULL AND h.oto_sil_gun IS NOT NULL "
        "AND (h.oto_sil_son IS NULL OR h.oto_sil_son < %s) ORDER BY h.id", (bugun,))

    def bir(s) -> int:
        n, hata = 0, None
        try:
            n = istemci.eski_temizle(depo.hesap(s["id"]), bugun - timedelta(days=s["oto_sil_gun"]), s["oto_sil_kalici"])
            if n:
                log.info("Hesap %s: %d eski posta %s", s["id"], n, "silindi" if s["oto_sil_kalici"] else "çöpe taşındı")
        except istemci.PostaHatasi as e:
            hata = str(e)
            log.warning("%s", e)
        except Exception as e:
            hata = "Beklenmeyen hata"
            log.exception("Gece temizliği: hesap %s: %s", s["id"], e)
        db.calistir("UPDATE hesaplar SET oto_sil_son=%s, oto_sil_son_sayi=%s, oto_sil_hata=%s WHERE id=%s",
               (bugun, n, hata, s["id"]))
        return n

    if not satirlar:
        return 0
    with ThreadPoolExecutor(min(ayar.ISCI_PARALEL, 8), thread_name_prefix="temizlik") as ex:
        return sum(ex.map(bir, satirlar))


def bugun():
    return datetime.now(TZ).date()
