"""Kişisel veri maskeleme: yapay zekâya gitmeden önce TCKN, IBAN, kart numarası ve telefon yer tutucuya
çevrilir ([IBAN_1] gibi); modelin yazdığı taslakta yer tutucular geri açılır. E-posta adresleri maskelenmez:
yanıt ve yönlendirme için gereklidir."""
import re

_IBAN = re.compile(r"\bTR\s?\d{2}(?:\s?\d{4}){5}\s?\d{2}\b", re.I)
_KART = re.compile(r"\b(?:\d[ -]?){13,19}\b")
_TCKN = re.compile(r"\b[1-9]\d{10}\b")
_TEL = re.compile(r"(?<![\w+])(?:\+90[\s.-]?|0)?\(?5\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b"
                  r"|(?<![\w+])(?:\+90[\s.-]?|0)\(?[2-4]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b")


def _luhn(s: str) -> bool:
    d = [int(c) for c in s if c.isdigit()]
    if not 13 <= len(d) <= 19:
        return False
    t = 0
    for i, x in enumerate(reversed(d)):
        if i % 2:
            x *= 2
            x -= 9 if x > 9 else 0
        t += x
    return t % 10 == 0


def _tckn(s: str) -> bool:
    d = [int(c) for c in s]
    return (sum(d[0:9:2]) * 7 - sum(d[1:8:2])) % 10 == d[9] and sum(d[:10]) % 10 == d[10]


class Maske:
    def __init__(self, acik: bool = True):
        self.acik = acik
        self.tablo: dict[str, str] = {}
        self._ters: dict[str, str] = {}
        self._sayac: dict[str, int] = {}

    def _yer(self, tur: str, deger: str) -> str:
        if deger in self._ters:
            return self._ters[deger]
        self._sayac[tur] = self._sayac.get(tur, 0) + 1
        y = f"[{tur}_{self._sayac[tur]}]"
        self.tablo[y], self._ters[deger] = deger, y
        return y

    def gizle(self, metin: str) -> str:
        if not self.acik or not metin:
            return metin or ""
        metin = _IBAN.sub(lambda m: self._yer("IBAN", m.group(0)), metin)
        metin = _KART.sub(lambda m: self._yer("KART", m.group(0)) if _luhn(m.group(0)) else m.group(0), metin)
        metin = _TCKN.sub(lambda m: self._yer("TCKN", m.group(0)) if _tckn(m.group(0)) else m.group(0), metin)
        return _TEL.sub(lambda m: self._yer("TEL", m.group(0)), metin)

    def ac(self, metin):
        """Yer tutucuları asıl değerlere döndürür (str, dict ve list içinde)."""
        if isinstance(metin, dict):
            return {k: self.ac(v) for k, v in metin.items()}
        if isinstance(metin, list):
            return [self.ac(v) for v in metin]
        if not isinstance(metin, str) or not self.tablo:
            return metin
        return re.sub(r"\[(?:IBAN|KART|TCKN|TEL)_\d+\]", lambda m: self.tablo.get(m.group(0), m.group(0)), metin)
