#!/usr/bin/env bash
# Sekai server: text reading for manga pages (tap-a-word in manga). Installs manga-ocr in its own Python
# environment and runs it as the sekai-ocr service on 127.0.0.1:7331, shared by your Sekai and your friends'.
#   sudo bash /opt/sekai/deploy/ocr.sh            install or update
#   sudo bash /opt/sekai/deploy/ocr.sh remove     uninstall
# Also installs offline Japanese → English translation (Argos Translate) for whole sentences.
# Needs about 3 GB of disk (Python packages and the model) and about 1.5 GB of memory while running.
set -euo pipefail
DIR=/opt/sekai
OCR=/opt/sekai-ocr
OWNER=$(stat -c %U "$DIR")
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run it with sudo:  sudo bash $0"; exit 1; }

if [ "${1:-}" = "remove" ]; then
  systemctl disable --now sekai-ocr >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/sekai-ocr.service; systemctl daemon-reload
  rm -rf "$OCR"; echo "Removed text reading."; exit 0
fi

say "Installing Python tools"
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3 python3-venv python3-pip >/dev/null

say "Installing manga-ocr (a few minutes)"
mkdir -p "$OCR"; chown "$OWNER" "$OCR"
runuser -u "$OWNER" -- python3 -m venv "$OCR/venv"
runuser -u "$OWNER" -- "$OCR/venv/bin/pip" install -q --upgrade pip
# Intel/AMD servers: the CPU-only PyTorch (the default one carries gigabytes of GPU libraries). ARM ones are CPU-only already.
if [ "$(uname -m)" = "x86_64" ]; then
  runuser -u "$OWNER" -- "$OCR/venv/bin/pip" install -q torch --index-url https://download.pytorch.org/whl/cpu
fi
runuser -u "$OWNER" -- "$OCR/venv/bin/pip" install -q manga-ocr argostranslate

say "Installing offline Japanese → English translation (about 100 MB)"
runuser -u "$OWNER" -- env HOME="$(getent passwd "$OWNER" | cut -d: -f6)" "$OCR/venv/bin/python" - <<'PY' || echo "Translation model didn't install; Sekai can use a DeepL key instead."
import argostranslate.package as p
p.update_package_index()
pkg = next(x for x in p.get_available_packages() if x.from_code == "ja" and x.to_code == "en")
p.install_from_path(pkg.download())
print("Installed", pkg)
PY

say "Starting the sekai-ocr service"
cat > /etc/systemd/system/sekai-ocr.service <<UNIT
[Unit]
Description=Sekai text reading (manga-ocr)
After=network-online.target
Wants=network-online.target

[Service]
User=$OWNER
Environment=HF_HOME=$OCR/models
Environment=SEKAI_OCR_THREADS=$(nproc)
ExecStart=$OCR/venv/bin/python $DIR/deploy/ocr-server.py
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable sekai-ocr >/dev/null
systemctl restart sekai-ocr

say "Downloading the model (about 450 MB, first time only)"
for _ in $(seq 1 120); do
  health=$(curl -fsS http://127.0.0.1:7331/health 2>/dev/null || true)
  case "$health" in
    *'"ready": true'*) echo "Ready. Open a manga chapter in Sekai and tap the 文 button."; exit 0 ;;
    *'"error": "'*) echo "It didn't start: $health"; echo "Logs: journalctl -u sekai-ocr -n 50"; exit 1 ;;
  esac
  sleep 5
done
echo "Still downloading. It carries on in the background; Sekai's settings show when it's ready."
