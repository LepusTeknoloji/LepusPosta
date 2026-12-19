"""Şifreleme (Fernet) ve imzalı oturum çerezi."""
import os
import secrets
from datetime import datetime, timezone

from cryptography.fernet import Fernet
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from . import ayar

_fernet = None
_imza = None


def _dosya(ad: str, uret) -> bytes:
    ayar.VERI.mkdir(mode=0o700, parents=True, exist_ok=True)
    yol = ayar.VERI / ad
    if not yol.exists():
        yol.write_bytes(uret())
        os.chmod(yol, 0o600)
    return yol.read_bytes()


def fernet() -> Fernet:
    global _fernet
    if _fernet is None:
        _fernet = Fernet(_dosya("anahtar.key", Fernet.generate_key))
    return _fernet


def sifrele(s: str) -> bytes:
    return fernet().encrypt(s.encode())


def coz(b) -> str:
    return fernet().decrypt(bytes(b)).decode() if b else ""


def _imzaci() -> URLSafeTimedSerializer:
    global _imza
    if _imza is None:
        _imza = URLSafeTimedSerializer(_dosya("oturum.key", lambda: secrets.token_hex(32).encode()).decode(),
                                       salt="lepusposta-oturum")
    return _imza


def oturum_yaz(kid: int, surum: int, hatirla: bool = True) -> str:
    return _imzaci().dumps({"k": kid, "s": surum, "h": hatirla})


def oturum_oku(deger: str | None) -> dict | None:
    if not deger:
        return None
    try:
        o, zaman = _imzaci().loads(deger, max_age=ayar.OTURUM_GUN * 86400, return_timestamp=True)
    except (BadSignature, SignatureExpired):
        return None
    # "Beni hatırla" işaretsizse oturum 12 saat sürer (tarayıcı oturumu geri yüklese de)
    yas = (datetime.now(timezone.utc) - zaman).total_seconds()
    if not o.get("h", True) and yas > ayar.KISA_OTURUM_SAAT * 3600:
        return None
    o["yas"] = yas
    return o

