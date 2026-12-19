"""Boş veritabanına firma, giriş yapılabilen alan adları ve ilk yöneticiyi yazar (bir kez).
Yönetici ilk girişini kendi posta şifresiyle yapar; şifre burada istenmez.

  uv run python scripts/ilk_kurulum.py --firma "Lepus Teknoloji" \
      --alan example.com --alan example.org --yonetici admin@example.com
Posta sunucusu varsayılan mail.<alan> (IMAP 993, SMTP 465); farklıysa Yönetim ekranından değiştirilir."""
import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from lepusposta import db  # noqa: E402


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--firma", required=True)
    p.add_argument("--alan", action="append", required=True)
    p.add_argument("--yonetici", required=True)
    a = p.parse_args()
    db.goc()
    yon = a.yonetici.strip().lower()
    alanlar = [x.strip().lower() for x in a.alan]
    if yon.split("@")[-1] not in alanlar:
        sys.exit("Yöneticinin alan adı --alan listesinde olmalı.")
    with db.baglanti() as c:
        if c.execute("SELECT 1 FROM firmalar").fetchone():
            sys.exit("Veritabanında firma zaten var; ilk kurulum yapılmadı.")
        fid = c.execute("INSERT INTO firmalar (ad) VALUES (%s) RETURNING id", (a.firma,)).fetchone()["id"]
        for x in alanlar:
            c.execute("INSERT INTO alan_adlari (firma_id, alan, imap_host, smtp_host) VALUES (%s,%s,%s,%s)",
                      (fid, x, f"mail.{x}", f"mail.{x}"))
        ad = yon.split("@")[0].replace(".", " ").title()
        c.execute("INSERT INTO kullanicilar (firma_id, email, ad, rol) VALUES (%s,%s,%s,'yonetici')", (fid, yon, ad))
    print(f"Tamam: {a.firma}, alanlar {', '.join(alanlar)}, yönetici {yon}")


if __name__ == "__main__":
    try:
        main()
    finally:
        db.kapat()
