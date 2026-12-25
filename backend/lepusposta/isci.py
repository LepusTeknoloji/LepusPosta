"""Arka plan işçisi: kurallar (2 dk), telefon bildirimleri (1 dk), ajanlar, hatırlatmalar, gece temizliği ve takvim davet taraması (10 dk). Tek kopya çalışır (PG kilidi).
Çalıştırma: uv run python -m lepusposta.isci"""
import logging
import time
from concurrent.futures import ThreadPoolExecutor

from . import ayar, db, depo
from .posta import kurallar, takvim
from . import bildirim, gorev, moduller, temizlik
from .yz import ajan, istek_kaydi
from .posta.istemci import PostaHatasi

log = logging.getLogger("isci")
KURAL_ARALIK, TAKVIM_ARALIK, TUR = 120, 600, 60


def davetleri_tara():
    def bir(hid):
        try:
            takvim.tara(depo.hesap(hid))
        except PostaHatasi as e:
            log.warning("%s", e)
        except Exception:
            log.exception("Davet taraması: hesap %s", hid)
    with ThreadPoolExecutor(ayar.ISCI_PARALEL, thread_name_prefix="davet") as ex:
        list(ex.map(bir, [x["id"] for x in depo.calisan_hesaplar()]))


def calis():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    db.goc()
    moduller.acilista_goc()
    with db.havuz().connection() as kilit:
        kilit.autocommit = True
        if not kilit.execute("SELECT pg_try_advisory_lock(724200) AS ok").fetchone()["ok"]:
            log.info("Başka bir işçi çalışıyor; çıkılıyor.")
            return
        log.info("İşçi başladı")
        son_takvim = son_kural = 0.0
        while True:
            bas = time.time()
            try:
                if bas - son_kural >= KURAL_ARALIK:
                    son_kural = bas
                    n = kurallar.hepsini_uygula(ayar.ISCI_PARALEL)
                    if time.time() - bas > KURAL_ARALIK:
                        log.warning("Kural turu %.0f sn sürdü; LEPUSPOSTA_ISCI_PARALEL artırılabilir", time.time() - bas)
                    if n:
                        log.info("Kurallar %d postaya uygulandı", n)
                # Ajanlar her turda: zamanı gelenler, kural kuyruğu; yeni posta ajanları 2 dakikada bir
                # Telefon bildirimleri her turda; kuralı olan hesaplar yalnız kurallar uygulandıktan sonra
                try:
                    if n := bildirim.turu(min(ayar.ISCI_PARALEL, 8), kurallar_calisti=(son_kural == bas)):
                        log.info("%d telefon bildirimi gönderildi", n)
                except Exception:
                    log.exception("Telefon bildirimleri")
                n = ajan.isci_turu(min(ayar.ISCI_PARALEL, 8), yeni_posta=(son_kural == bas))
                if n:
                    log.info("%d ajan çalıştı", n)
                if n := gorev.hatirlatmalari_gonder():
                    log.info("%d görev hatırlatması gönderildi", n)
                if n := temizlik.gece_temizligi():
                    log.info("Gece temizliği: %d eski posta", n)
                if n := temizlik.istenmeyen_temizligi():
                    log.info("Gece temizliği: İstenmeyen klasörlerinden %d posta", n)
                if n := moduller.isci_turu():
                    log.info("Ek modüller: %d iş", n)
                if time.time() - son_takvim > TAKVIM_ARALIK:
                    davetleri_tara()
                    istek_kaydi.temizle()
                    son_takvim = time.time()
            except Exception:
                log.exception("İşçi döngüsü")
            time.sleep(max(5.0, TUR - (time.time() - bas)))

if __name__ == "__main__":
    calis()
