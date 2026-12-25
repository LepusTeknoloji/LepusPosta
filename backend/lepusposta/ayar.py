"""Ortam ayarları. Gizli anahtarlar VERI klasöründe dosya olarak durur (git dışında)."""
import os
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
VERI = Path(os.environ.get("LEPUSPOSTA_VERI") or KOK / "veri")
DB_URL = os.environ.get("LEPUSPOSTA_DB", "postgresql:///lepusposta")
DB_HAVUZ = int(os.environ.get("LEPUSPOSTA_DB_HAVUZ", "12"))       # süreç başına bağlantı
ISCI_PARALEL = int(os.environ.get("LEPUSPOSTA_ISCI_PARALEL", "16"))  # işçide aynı anda işlenen hesap
# Üretimde https arkasında: çerez yalnız güvenli bağlantıda gönderilir
GUVENLI_CEREZ = os.environ.get("LEPUSPOSTA_GUVENLI_CEREZ", "0") == "1"
OTURUM_GUN = 30          # "beni hatırla": kullandıkça yenilenir
KISA_OTURUM_SAAT = 12    # işaretsiz giriş
# Bildirim e-postalarındaki bağlantılar için (ör. https://mail.example.com)
ADRES = os.environ.get("LEPUSPOSTA_ADRES", "").rstrip("/")
# Ek modüllerin kurulduğu klasör (boşsa VERI/moduller); bkz. moduller.py
MODUL_DIZINI = os.environ.get("LEPUSPOSTA_MODUL_DIZINI", "")
FRONTEND_DIST = Path(os.environ.get("LEPUSPOSTA_FRONTEND") or KOK.parent / "frontend" / "dist")
# Görüntülü görüşme: kendi Jitsi sunucunuzun adresi (ör. https://meet.example.com). Boşsa
# etkinlik formunda "Jitsi odası oluştur" düğmesi çıkmaz; bağlantı elle yine yazılabilir.
JITSI_ADRES = os.environ.get("LEPUSPOSTA_JITSI_ADRES", "").rstrip("/")
