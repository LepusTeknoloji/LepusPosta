#!/usr/bin/env bash
# Yerelden sunucuya: arayüzü derle, git'teki dosyalar + dist'i kopyala, bağımlılıkları kur, yeniden başlat.
# Kullanım: deploy/guncelle.sh <ssh-hedefi>   (ör. root@mail.example.com)
# Sunucuda /var/www/lepusposta düzeni, lepusposta kullanıcısı ve systemd birimleri kurulu olmalı (README › Manual install).
set -euo pipefail
HEDEF=${1:?Kullanım: deploy/guncelle.sh <ssh-hedefi>}
cd "$(dirname "$0")/.."
(cd frontend && npm ci --silent && npm run build >/dev/null)
PAKET=$(mktemp --suffix=.tgz)
trap 'rm -f "$PAKET"' EXIT
{ git ls-files; find frontend/dist -type f; } | grep -v '^instance/' | tar czf "$PAKET" -T -
scp -q "$PAKET" "$HEDEF:/tmp/lepusposta-paket.tgz"
ssh "$HEDEF" 'bash -s' <<'UZAK'
set -euo pipefail
K=/var/www/lepusposta
Y=$K/app.yeni
rm -rf "$Y" && mkdir -p "$Y"
tar xzf /tmp/lepusposta-paket.tgz -C "$Y" && rm -f /tmp/lepusposta-paket.tgz
chown -R lepusposta:lepusposta "$Y"
sudo -u lepusposta -H env UV_PYTHON_INSTALL_DIR=$K/python UV_PROJECT_ENVIRONMENT=$K/venv \
  uv sync --frozen --no-dev --python 3.14 --project "$Y/backend" -q
[ -d $K/app ] && { rm -rf $K/app.eski; mv $K/app $K/app.eski; }
mv "$Y" $K/app
systemctl restart lepusposta-api lepusposta-isci
for i in $(seq 1 30); do
  curl -fsS http://127.0.0.1:9500/api/durum >/dev/null 2>&1 && { echo "LepusPosta ayakta"; exit 0; }
  sleep 1
done
echo "API 30 sn içinde yanıt vermedi"; journalctl -u lepusposta-api -n 30 --no-pager; exit 1
UZAK
