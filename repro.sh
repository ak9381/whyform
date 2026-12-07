#!/usr/bin/env bash
# Rerun every test and every measurement. Offline once data/off/ingredients.txt exists.
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-python}"
step() { echo; echo "== $1"; }

step "1/5 Python tests"
"$PY" -m unittest 2>&1 | tail -n 3

step "2/5 Browser engine tests (Node)"
npm test --silent 2>&1 | grep -E '^# (tests|pass|fail)'

step "3/5 Held-out eval (600 edits)"
if [ ! -f data/off/ingredients.txt ]; then
  echo "data/off/ingredients.txt is missing: downloading it once with scripts/fetch_off.sh (needs network)"
  bash scripts/fetch_off.sh
fi
"$PY" eval/run_eval.py | grep "edits, pass="

step "4/5 Catalogue eval (1,000 real bars, 200 changes)"
"$PY" eval/run_catalogue.py | tail -n 2

step "5/5 Relate WASM bench (1,000 bars, 200 changes)"
node scripts/bench_catalogue.mjs

echo
echo "Results rewritten in results/. Counts must match the committed files; timings vary by machine."
echo "REPRO OK"
