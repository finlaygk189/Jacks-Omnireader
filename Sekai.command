#!/bin/bash
# Sekai for Mac: double-click to start Sekai and open it in your browser.
# Needs Node.js 24 or newer (nodejs.org). Manga sources also need Java (adoptium.net).
# Keep this window open while you use Sekai; close it (or press Ctrl+C) to stop.
cd "$(dirname "$0")/app" || exit 1
if ! command -v node >/dev/null 2>&1; then
  osascript -e 'display alert "Sekai needs Node.js" message "Install Node.js 24 or newer from nodejs.org, then open Sekai again."' >/dev/null 2>&1
  open "https://nodejs.org/en/download"
  exit 1
fi
major=$(node -p 'process.versions.node.split(".")[0]')
if [ "$major" -lt 24 ]; then
  osascript -e "display alert \"Sekai needs a newer Node.js\" message \"You have Node.js $major. Install version 24 or newer from nodejs.org, then open Sekai again.\"" >/dev/null 2>&1
  open "https://nodejs.org/en/download"
  exit 1
fi
if ! command -v java >/dev/null 2>&1; then
  echo "Note: Java isn't installed, so manga sources won't work. Novels and everything else will. Get Java from https://adoptium.net"
fi
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  echo "Setting up Sekai (first launch only)…"
  npm install --omit=dev --no-audit --no-fund || { echo "Setup failed. Check your internet connection and try again."; read -r -p "Press Enter to close."; exit 1; }
fi
echo "Starting Sekai… it will open in your browser. Keep this window open while you use it."
npm start
