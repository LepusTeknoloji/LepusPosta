"""PostgreSQL havuzu, kısa yardımcılar ve numaralı SQL göçleri."""
from contextlib import contextmanager
from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from . import ayar

GOC_KLASORU = Path(__file__).parent / "gocler"
_havuz: ConnectionPool | None = None


def havuz() -> ConnectionPool:
    global _havuz
    if _havuz is None:
        _havuz = ConnectionPool(ayar.DB_URL, min_size=1, max_size=ayar.DB_HAVUZ, open=True,
                                kwargs={"row_factory": dict_row})
    return _havuz


def kapat():
    global _havuz
    if _havuz is not None:
        _havuz.close()
        _havuz = None


@contextmanager
def baglanti():
    """İşlem: hata yoksa commit, varsa rollback."""
    with havuz().connection() as c:
        yield c


def sorgu(sql: str, p=()) -> list[dict]:
    with baglanti() as c:
        return c.execute(sql, p).fetchall()


def tek(sql: str, p=()) -> dict | None:
    with baglanti() as c:
        return c.execute(sql, p).fetchone()


def calistir(sql: str, p=()) -> int:
    with baglanti() as c:
        return c.execute(sql, p).rowcount


def goc(klasor: Path | None = None, onek: str = "") -> list[str]:
    """Uygulanmamış göçleri sırayla uygular. Aynı anda iki süreç çalışırsa kilit bekler.
    Ek modüller kendi klasörlerini onek ile verir (ör. "modul:crm/"); kayıtlar ana göçlerle karışmaz."""
    uygulanan = []
    with baglanti() as c:
        c.execute("SELECT pg_advisory_xact_lock(724001)")
        c.execute("CREATE TABLE IF NOT EXISTS sema_gocleri (ad text PRIMARY KEY, zaman timestamptz NOT NULL DEFAULT now())")
        var = {r["ad"] for r in c.execute("SELECT ad FROM sema_gocleri")}
        for dosya in sorted((klasor or GOC_KLASORU).glob("*.sql")):
            ad = onek + dosya.name
            if ad in var:
                continue
            c.execute(dosya.read_text(encoding="utf-8"))
            c.execute("INSERT INTO sema_gocleri (ad) VALUES (%s)", (ad,))
            uygulanan.append(ad)
    return uygulanan
