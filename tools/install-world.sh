#!/bin/bash
# Link the prepared tile files (baked relief, own vector data) into the app data folder.
# Usage: tools/install-world.sh [--force] [--remove]
#   default: only when the baking run has finished ("ALL DONE" in data/world/build2.log)
#   --force: also while it still runs (partial file, relief only where blocks exist)
#   --remove: take the links away again (the app falls back to run-time shading and GeoJSON)
set -euo pipefail
cd "$(dirname "$0")/.."
APP="${WR_APP_DATA:-$HOME/.local/share/ch.wanderrouten.app}"
case "${1:-}" in
  --remove) rm -f "$APP/shade.mbtiles" "$APP/overlay.mbtiles"; echo "removed links in $APP"; exit 0 ;;
  --force) ;;
  *) grep -q "ALL DONE" data/world/build2.log 2>/dev/null || { echo "run not finished (use --force)"; exit 1; } ;;
esac
mkdir -p "$APP"
for f in shade overlay; do
  [ -f "data/world/$f.mbtiles" ] || { echo "missing data/world/$f.mbtiles"; continue; }
  ln -sfn "$PWD/data/world/$f.mbtiles" "$APP/$f.mbtiles"
  echo "linked $f.mbtiles -> $APP"
done
