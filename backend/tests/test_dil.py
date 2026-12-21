"""Arayüzdeki her cev('…') metninin ve sunucu iletisinin İngilizcesi frontend/src/sozluk.ts'te olmalı."""
import ast
import json
import re
from pathlib import Path

import pytest

KOK = Path(__file__).resolve().parents[2]
SRC = KOK / "frontend/src"
pytestmark = pytest.mark.skipif(not SRC.exists(), reason="ön yüz kaynağı yok")
HATALAR = {"HTTPException", "PostaHatasi", "YZHatasi", "AjanHatasi", "ModulHatasi", "LisansHatasi", "ValueError"}
ATLA = {"Bilinmeyen yanıt türü", "yetki"}      # yalnız kod hatasında görülür


def _sozluk(ad):
    metin = (SRC / "sozluk.ts").read_text().split(f"export const {ad}:", 1)[1].split("\n}\n", 1)[0]
    satirlar = re.findall(r'^  ("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*"),$', metin, re.M)
    assert len(satirlar) == len({a for a, _ in satirlar}), "aynı anahtar iki kez"
    return {json.loads(a): json.loads(b) for a, b in satirlar}


def _coz(metin):
    return re.sub(r"\\(.)", lambda m: "\n" if m[1] == "n" else m[1], metin)


def test_arayuz_metinleri():
    sozluk = _sozluk("ARAYUZ")
    var = {_coz(m) for f in [*SRC.glob("*.ts*"), *SRC.glob("sayfalar/*.tsx")] if f.name not in ("dil.ts", "sozluk.ts")
           for m in re.findall(r"\bcev\('((?:[^'\\]|\\.)*)'", f.read_text())}
    assert len(var) > 500
    assert not var - set(sozluk), "çevirisi eksik"
    assert not set(sozluk) - var, "artık kullanılmayan çeviri"


@pytest.mark.parametrize("ad", ["ARAYUZ", "SUNUCU"])
def test_yer_tutucular(ad):
    for tr, en in _sozluk(ad).items():
        assert en.strip(), tr
        assert sorted(re.findall(r"\{\d\}", tr)) == sorted(re.findall(r"\{\d\}", en)), tr


def _sablon(d):
    if isinstance(d, ast.Constant) and isinstance(d.value, str):
        return d.value
    if isinstance(d, ast.JoinedStr):
        n, parca = 0, []
        for p in d.values:
            if isinstance(p, ast.Constant):
                parca.append(p.value)
            else:
                parca.append("{%d}" % n)
                n += 1
        return "".join(parca)
    return None


def test_sunucu_iletileri():
    sozluk, eksik = {**_sozluk("ARAYUZ"), **_sozluk("SUNUCU")}, set()
    for f in (KOK / "backend/lepusposta").rglob("*.py"):
        for d in ast.walk(ast.parse(f.read_text())):
            if not (isinstance(d, ast.Call) and getattr(d.func, "id", getattr(d.func, "attr", "")) in HATALAR):
                continue
            for a in d.args:
                s = _sablon(a)
                if s and re.search(r"[a-zçğıöşü]{3}", s) and s not in sozluk and s not in ATLA:
                    eksik.add(f"{f.name}: {s}")
    assert not eksik


def test_dil_secimi():
    """Profil dili: geçersiz değer reddedilir (model düzeyinde)."""
    from pydantic import ValidationError

    from lepusposta.api.profil import DilGiris, ProfilGiris
    assert DilGiris(dil="en").dil == "en"
    assert ProfilGiris(ad="A").dil is None
    with pytest.raises(ValidationError):
        DilGiris(dil="de")
