#!/usr/bin/env bash
# Rerun every test and every measurement. Offline once data/off/ingredients.txt exists.
# The committed results/ are restored at the end (timings vary by machine); KEEP_RESULTS=1 keeps the new ones.
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-python}"
step() { echo; echo "== $1"; }

if [ "${KEEP_RESULTS:-0}" = 1 ]; then
  echo "KEEP_RESULTS=1: the new numbers stay in results/."
else
  SAVED="$(mktemp -d)"
  cp -R results "$SAVED/"
  restore() { rm -rf results && cp -R "$SAVED/results" results && rm -rf "$SAVED"; }
  trap restore EXIT
  echo "results/ is saved now and restored when this script exits. Set KEEP_RESULTS=1 to keep the new numbers."
fi

step "1/6 Python tests"
"$PY" -m unittest 2>&1 | tail -n 3

step "2/6 Browser engine tests (Node)"
npm test --silent 2>&1 | tail -n 8

step "3/6 Held-out eval (600 edits) and taxonomy depth"
if [ ! -f data/off/ingredients.txt ]; then
  echo "data/off/ingredients.txt is missing: downloading it once with scripts/fetch_off.sh (needs network)"
  bash scripts/fetch_off.sh
fi
"$PY" eval/run_eval.py > /dev/null
"$PY" -c "import json; d = json.load(open('results/eval-heldout.json')); print('held-out:', d['counts']['edits'], 'edits, pass rule met:', d['pass_rule']['passed'])"
"$PY" scripts/taxonomy_depth.py | tail -n 2

step "4/6 Relate WASM bench (1,000 bars, 200 changes), before the eval so clause 4 reads fresh numbers"
node scripts/bench_catalogue.mjs | tail -n 1

step "5/6 Catalogue eval (1,000 real bars, 200 changes)"
"$PY" eval/run_catalogue.py | tail -n 1
"$PY" scripts/miss_causes.py

step "6/6 Drag retrieval in Relate WASM (2 products, 4 readers, 5 x 5 grid)"
node scripts/bench_design.mjs | tail -n 1

echo
echo "Counts must match the committed results/; timings vary by machine."
echo "REPRO OK"
