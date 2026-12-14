#!/usr/bin/env bash
# Sekai server: give friends their own Sekai on this server. Each friend gets a separate library,
# password and connections (AniList, Steam, Spotify…) at their own address on your tailnet.
#
#   sudo sekai-friend add alex        make a Sekai for alex (asks for their password, prints their link)
#   sudo sekai-friend list            who has one, their links, and whether each is running
#   sudo sekai-friend password alex   set a new password for alex
#   sudo sekai-friend remove alex     stop alex's Sekai (their data is kept; add it to delete it too)
#
# The first run also installs the `sekai-friend` command, so `sudo bash /opt/sekai/deploy/friend.sh add alex` works too.
set -euo pipefail
DIR=/opt/sekai
FRIENDS=$DIR/friends
OWNER=$(stat -c %U "$DIR")
say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }
die() { echo "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "Run it with sudo:  sudo sekai-friend $*"
as() { runuser -u "$OWNER" -- "$@"; }

setup() {
  ln -sf "$DIR/deploy/friend.sh" /usr/local/bin/sekai-friend
  mkdir -p "$FRIENDS"; chown "$OWNER" "$FRIENDS"; chmod 711 "$FRIENDS"
  cat > /etc/systemd/system/sekai-friend@.service <<UNIT
[Unit]
Description=Sekai for %i
After=network-online.target
Wants=network-online.target

[Service]
User=$OWNER
WorkingDirectory=$DIR/app
Environment=SEKAI_SERVER=1
Environment=NODE_ENV=development
Environment=OMNIREADER_BUNDLED=1
Environment=SEKAI_INSTANCE=%i
EnvironmentFile=$FRIENDS/%i.env
ExecStart=/usr/bin/node --import tsx server/index.ts
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
  # Lets "Update now" in your Sekai restart your friends' copies onto the new version too.
  echo "$OWNER ALL=(root) NOPASSWD: /usr/bin/systemctl restart sekai-friend@*" > /etc/sudoers.d/sekai-friend
  chmod 440 /etc/sudoers.d/sekai-friend
  visudo -cf /etc/sudoers.d/sekai-friend >/dev/null || { rm -f /etc/sudoers.d/sekai-friend; echo "Skipped the update rule (sudoers check failed)."; }
  systemctl daemon-reload
}

dns() { tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))'; }
valid() { [[ "${1:-}" =~ ^[a-z][a-z0-9-]{0,19}$ ]] || die "Use a short lowercase name, like alex or sam-k (letters, numbers, dashes)."; }
envval() { sed -n "s/^$2=//p" "$FRIENDS/$1.env"; }

setpass() {
  say "Choose a password for $1's Sekai (at least 8 characters). Give it to them privately."
  (cd "$DIR/app" && as env DATA_DIR="$FRIENDS/$1/data" node --import tsx scripts/set-password.ts < /dev/tty)
}

add() {
  local name=$1; valid "$name"; setup
  [ -f "$FRIENDS/$name.env" ] && die "$name already has a Sekai. See: sudo sekai-friend list"
  rm -f "$FRIENDS/$name.env.removed"   # adding someone back reuses their old library
  local n=1; while grep -qs "^PORT=$((3000 + n))$" "$FRIENDS"/*.env; do n=$((n + 1)); done
  local port=$((3000 + n)) https=$((8442 + n)) host; host=$(dns)
  mkdir -p "$FRIENDS/$name/data"; chown -R "$OWNER" "$FRIENDS/$name"; chmod 700 "$FRIENDS/$name" "$FRIENDS/$name/data"
  printf 'PORT=%s\nHTTPS_PORT=%s\nDATA_DIR=%s\nAPP_ORIGIN=https://%s:%s\n' "$port" "$https" "$FRIENDS/$name/data" "$host" "$https" > "$FRIENDS/$name.env"
  setpass "$name"
  systemctl enable --now "sekai-friend@$name" >/dev/null
  tailscale serve --bg --https="$https" "$port" >/dev/null
  say "Done: $name's Sekai"
  echo "Link:  https://$host:$https"
  echo
  echo "To let $name in:"
  echo " 1. Tailscale admin (login.tailscale.com/admin/machines) → the sekai machine → ⋯ → Share → invite their email."
  echo " 2. They install Tailscale, accept the invite, then open the link above and sign in with the password you chose."
}

list() {
  local host; host=$(dns); local any=
  for f in "$FRIENDS"/*.env; do
    [ -e "$f" ] || continue; any=1
    local name; name=$(basename "$f" .env)
    printf '%-14s https://%s:%s   %s\n' "$name" "$host" "$(envval "$name" HTTPS_PORT)" "$(systemctl is-active "sekai-friend@$name" || true)"
  done
  [ -n "$any" ] || echo "No friends yet. Add one with: sudo sekai-friend add <name>"
}

remove() {
  local name=$1; valid "$name"
  if [ ! -f "$FRIENDS/$name.env" ]; then
    [ "${2:-}" = "--delete-data" ] && [ -d "$FRIENDS/$name" ] && { rm -rf "${FRIENDS:?}/$name" "$FRIENDS/$name.env.removed"; echo "Deleted $name's library."; return; }
    die "$name doesn't have a Sekai."
  fi
  tailscale serve --https="$(envval "$name" HTTPS_PORT)" off >/dev/null 2>&1 || true
  systemctl disable --now "sekai-friend@$name" >/dev/null 2>&1 || true
  if [ "${2:-}" = "--delete-data" ]; then
    rm -rf "${FRIENDS:?}/$name" "$FRIENDS/$name.env" "$FRIENDS/$name.env.removed"; echo "Removed $name's Sekai and deleted their library."
  else
    mv "$FRIENDS/$name.env" "$FRIENDS/$name.env.removed"
    echo "Stopped $name's Sekai. Their library is kept in $FRIENDS/$name (delete it with: sudo sekai-friend remove $name --delete-data)."
  fi
}

case "${1:-}" in
  add) add "${2:-}" ;;
  list) list ;;
  password) valid "${2:-}"; [ -f "$FRIENDS/$2.env" ] || die "$2 doesn't have a Sekai."; setpass "$2"; systemctl restart "sekai-friend@$2" ;;
  remove) remove "${2:-}" "${3:-}" ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//' ;;
esac
