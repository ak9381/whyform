"""The Build screen's replay (docs/data/live-run.json), from one real run folder and the ledger.

Run: python scripts/make_live_run.py --run runs/live-20261210-192138 [--ledger runs/ledger.jsonl]
Same shape as sample-run.json: the brief, the plan, and make_sample_run.build's receipt (numbers, ids and hosts).
No request or response body, no page text, no header, no key.
"""
import argparse, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_sample_run import ROOT, build, read  # noqa: E402

OUT = os.path.join(ROOT, 'docs', 'data', 'live-run.json')


def main():
    a = argparse.ArgumentParser()
    a.add_argument('--run', required=True)
    a.add_argument('--ledger', default=os.path.join(ROOT, 'runs', 'ledger.jsonl'))
    args = a.parse_args()
    meta, plan = read(os.path.join(args.run, 'run.json')), read(os.path.join(args.run, 'plan.json'))
    if meta.get('scripted') is not False or meta.get('fixture'):
        sys.exit('Not a real run: run.json says scripted or fixture.')
    receipt = build(args.run, args.ledger)
    data = {'_note': f"The real run {meta['id']}: its brief, its plan and its ledger numbers. Replayed on show.html; no model is called there.",
            'brief': read(os.path.join(args.run, 'brief.json')), 'plan': plan, 'models': plan.get('models', {}),
            'ledger': {'total': receipt['attempts_usd']}, **receipt}
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(json.dumps(data, indent=1) + '\n')
    print(f"{OUT}: {len(receipt['calls'])} calls, {len(receipt['fetches'])} fetches, ${receipt['attempts_usd']}")


if __name__ == '__main__':
    main()
