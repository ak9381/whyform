#!/bin/sh
# Loads .env into this server process only. Prints nothing from it.
set +x
cd "$(dirname "$0")/.." || exit 1
[ -f .env ] || { echo "No .env here."; exit 1; }
set -a; . ./.env; set +a
exec "${PYTHON:-python3}" scripts/live_plan.py --once
