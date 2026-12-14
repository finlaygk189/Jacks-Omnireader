#!/usr/bin/env bash
# Sekai server: update from GitHub (run daily by sekai-update.timer, or by hand with: sudo bash /opt/sekai/deploy/update.sh).
set -euo pipefail
DIR=/opt/sekai
OWNER=$(stat -c %U "$DIR")
as() { runuser -u "$OWNER" -- "$@"; }
as git -C "$DIR" fetch --depth 1 origin main
if [ "$(as git -C "$DIR" rev-parse HEAD)" = "$(as git -C "$DIR" rev-parse FETCH_HEAD)" ]; then echo "Sekai is up to date."; exit 0; fi
OLD_LOCK=$(sha1sum "$DIR/app/package-lock.json" | cut -d' ' -f1)
as git -C "$DIR" reset --hard FETCH_HEAD
if [ "$OLD_LOCK" != "$(sha1sum "$DIR/app/package-lock.json" | cut -d' ' -f1)" ]; then (cd "$DIR/app" && as npm ci --omit=dev --no-audit --no-fund); fi
systemctl restart sekai
systemctl restart 'sekai-friend@*' 2>/dev/null || true
echo "Sekai updated."
