#!/usr/bin/env bash
# Sekai server: get manga sources past Cloudflare checks. On your PC the comic engine uses a built-in browser
# for these; a server has none, so this runs FlareSolverr (github.com/FlareSolverr/FlareSolverr, a headless
# browser that answers the checks) on 127.0.0.1:8191, and restarts Sekai so its comic engine uses it.
#   sudo bash /opt/sekai/deploy/flaresolverr.sh          install or update
#   sudo bash /opt/sekai/deploy/flaresolverr.sh remove   uninstall
# Uses about 300–500 MB of memory.
set -euo pipefail
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }
[ "$(id -u)" = 0 ] || { echo "Run it with sudo:  sudo bash $0"; exit 1; }
restart_sekai() { systemctl restart sekai; systemctl restart 'sekai-friend@*' 2>/dev/null || true; }

if [ "${1:-}" = "remove" ]; then
  docker rm -f flaresolverr >/dev/null 2>&1 || true
  restart_sekai; echo "Removed FlareSolverr."; exit 0
fi

if ! command -v docker >/dev/null; then
  say "Installing Docker"
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker.io >/dev/null
  systemctl enable --now docker >/dev/null
fi

say "Starting FlareSolverr"
docker pull -q ghcr.io/flaresolverr/flaresolverr:latest >/dev/null
docker rm -f flaresolverr >/dev/null 2>&1 || true
docker run -d --name flaresolverr --restart unless-stopped -p 127.0.0.1:8191:8191 \
  -e LOG_LEVEL=info -e TZ=Europe/London ghcr.io/flaresolverr/flaresolverr:latest >/dev/null

for _ in $(seq 1 60); do
  if curl -fsS http://127.0.0.1:8191 >/dev/null 2>&1; then
    say "Restarting Sekai so its comic engine uses it"
    restart_sekai
    echo "Done. Give Sekai a minute to start, then try the chapter again."
    exit 0
  fi
  sleep 3
done
echo "FlareSolverr didn't start. Logs: sudo docker logs flaresolverr --tail 50"; exit 1
