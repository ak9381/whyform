#!/bin/sh
# Loads .env into this server process only. Prints nothing from it.
set +x
cd "$(dirname "$0")/.." || exit 1
[ -f .env ] || { echo "No .env here."; exit 1; }
set -a; . ./.env; set +a
exec /Users/akashkotaraju/Developer/taxonomyUIUX/.venv/bin/python scripts/live_plan.py --once
