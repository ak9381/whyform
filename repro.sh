#!/usr/bin/env bash
# Rerun every test and every measurement. Offline: every source the build reads is committed in data/sources/ (see
# data/sources.lock.json; openFDA as a derived file, its verbatim records are not committed).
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

step "1/9 Python tests"
# no graph build runs here (docs/data/graph.json is committed); after one, the hosted import's slices follow it
"$PY" -m whyform.slices > /dev/null
"$PY" -m unittest 2>&1 | tail -n 3

step "2/9 Builder replay: plan, import and check rerun offline from the recordings, compared byte for byte"
for r in run-loop run-revise; do "$PY" -m whyform.builder replay "$r" --runs tests/fixtures --dry-run; done
for f in runs/*/check.json; do
  [ -e "$f" ] || continue
  r="$(basename "$(dirname "$f")")"
  "$PY" -m whyform.builder replay "$r" --dry-run
done

step "3/9 Browser engine tests (Node)"
npm test --silent 2>&1 | tail -n 8

step "4/9 Held-out eval (600 edits) and taxonomy depth"
"$PY" scripts/fetch_sources.py --verify
"$PY" eval/run_eval.py > /dev/null
"$PY" -c "import json; d = json.load(open('results/eval-heldout.json')); print('held-out:', d['counts']['edits'], 'edits, pass rule met:', d['pass_rule']['passed'])"
"$PY" scripts/taxonomy_depth.py | tail -n 2

step "5/9 Relate WASM bench (1,000 bars, 200 changes), before the eval so clause 4 reads fresh numbers"
node scripts/bench_catalogue.mjs | tail -n 1

step "6/9 Catalogue eval (1,000 real bars, 200 changes)"
"$PY" eval/run_catalogue.py | tail -n 1
"$PY" scripts/miss_causes.py

step "7/9 Drag retrieval in Relate WASM (2 products, 4 readers, 5 x 5 grid)"
node scripts/bench_design.mjs | tail -n 1

step "8/9 FDA recall replay (eval/PREREG-recalls.md, offline from the committed derived file)"
"$PY" eval/run_recalls.py

step "9/9 Builder harness (eval/PREREG-builder.md): citations re-read, seeded faults, replay, plan, reuse, cost"
"$PY" eval/run_builder.py

echo
echo "Counts must match the committed results/; timings vary by machine."
echo "REPRO OK"
