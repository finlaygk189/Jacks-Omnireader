#!/usr/bin/env bash
# Sekai server install, for an always-on Ubuntu server (e.g. Oracle Cloud's free Ampere A1 VM).
# Run on the server:  curl -fsSL https://raw.githubusercontent.com/finlaygk189/Sekai/main/deploy/install.sh | bash
# It installs Node.js 24, Java (for manga sources), Sekai and Tailscale, asks for a Sekai password,
# and starts Sekai at a private https://sekai.<your-tailnet>.ts.net address that only your Tailscale devices can open.
# Safe to run again: it updates Sekai and keeps your data and password.
set -euo pipefail
DIR=/opt/sekai
REPO=https://github.com/finlaygk189/Sekai.git
ME=$(id -un)
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }

say "Installing packages (Java for manga sources, git)"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates python3 openjdk-21-jre-headless

if ! node -v 2>/dev/null | grep -qE '^v(2[4-9]|[3-9][0-9])\.'; then
  say "Installing Node.js 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

say "Getting Sekai"
sudo mkdir -p "$DIR" && sudo chown "$ME" "$DIR"
if [ -d "$DIR/.git" ]; then git -C "$DIR" pull --ff-only; else git clone --depth 1 "$REPO" "$DIR"; fi
cd "$DIR/app"
npm ci --omit=dev --no-audit --no-fund
mkdir -p "$DIR/data" && chmod 700 "$DIR/data"

if [ ! -f "$DIR/data/sekai-server.json" ]; then
  say "Choose a password for Sekai (at least 8 characters)"
  DATA_DIR="$DIR/data" npm run --silent password < /dev/tty
fi

if ! command -v tailscale >/dev/null; then
  say "Installing Tailscale"
  curl -fsSL https://tailscale.com/install.sh | sh
fi
say "Connecting this server to your Tailscale account: open the link below and sign in with the same account as your phone"
sudo tailscale up --hostname=sekai
DNS=$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')

say "Starting Sekai as a service"
sudo tee /etc/systemd/system/sekai.service >/dev/null <<UNIT
[Unit]
Description=Sekai
After=network-online.target
Wants=network-online.target

[Service]
User=$ME
WorkingDirectory=$DIR/app
Environment=SEKAI_SERVER=1
Environment=DATA_DIR=$DIR/data
Environment=NODE_ENV=development
Environment=OMNIREADER_BUNDLED=1
Environment=PORT=3000
Environment=APP_ORIGIN=https://$DNS
ExecStart=/usr/bin/node --import tsx server/index.ts
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
# Daily update from GitHub at 04:20 (keeps your data).
sudo tee /etc/systemd/system/sekai-update.service >/dev/null <<UNIT
[Unit]
Description=Update Sekai from GitHub

[Service]
Type=oneshot
ExecStart=/bin/bash $DIR/deploy/update.sh
UNIT
sudo tee /etc/systemd/system/sekai-update.timer >/dev/null <<UNIT
[Unit]
Description=Update Sekai daily

[Timer]
OnCalendar=*-*-* 04:20
Persistent=true

[Install]
WantedBy=timers.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now sekai sekai-update.timer
sudo systemctl restart sekai

say "Giving Sekai a private https address on your tailnet"
sudo tailscale serve --bg 3000 || {
  echo "Tailscale needs HTTPS turned on for your account: open the link above (or https://login.tailscale.com/admin/dns, turn on MagicDNS and HTTPS Certificates), then run:  sudo tailscale serve --bg 3000"
}

say "Done"
echo "Open  https://$DNS  on your phone (with Tailscale switched on) and sign in with your Sekai password."
echo "Then: on your PC, Sekai → Settings → Move to a server → Save my Sekai for a server,"
echo "and on the server's Sekai, Settings → This server → Import from your PC."
