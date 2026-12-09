"""The replay data for app.html?mock=1 (docs/data/sample-run.json), from a real run folder and the ledger.

Run: python scripts/make_sample_run.py [--run runs/food-001] [--ledger runs/ledger.jsonl]
Fields already in the file stay as they are. Added: recorded_at, calls, fetches, attempts_usd, sources (kind and
graph_source per plan source), pipeline_sources, and approvals when the run has approvals.jsonl.
Only numbers, ids and hosts are written: no request or response body, no page text, no header, no key.
"""
import argparse, json, os, sys
from datetime import datetime
from urllib.parse import urlsplit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'docs', 'data', 'sample-run.json')


def read(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def jsonl(path):
    with open(path, encoding='utf-8') as f:
        return [json.loads(l) for l in f if l.strip()]


def numbered(folder):
    return [read(os.path.join(folder, n)) for n in sorted(os.listdir(folder)) if n.endswith('.json')]


def seconds(a, b):
    t = lambda s: datetime.strptime(s, '%Y-%m-%dT%H:%M:%SZ')
    return int((t(b) - t(a)).total_seconds())


def same_endpoint(a, b):  # whyform/builder/tools.py same_endpoint: the query is ignored
    pa, pb = urlsplit(a), urlsplit(b)
    return (pa.scheme, pa.hostname, pa.path.rstrip('/')) == (pb.scheme, pb.hostname, pb.path.rstrip('/'))


def kind(s):
    """imports: its mapping names a tool. reference: tool none. not_found: the fetch was not a 200."""
    if (s.get('fetch') or {}).get('status') != 200:
        return 'not_found'
    return 'imports' if (s.get('mapping') or {}).get('tool', 'none') != 'none' else 'reference'


def build(run_dir, ledger_path):
    plan = read(os.path.join(run_dir, 'plan.json'))
    run_id = plan['run']
    ledger = [l for l in jsonl(ledger_path) if l['run'] == run_id]
    settled = [l for l in ledger if l['status'] == 'settled']
    reserved = {l['id']: l for l in ledger if l['status'] == 'reserved'}
    calls = []
    for n, c in enumerate(numbered(os.path.join(run_dir, 'calls')), 1):
        line = next(l for l in settled if l['step'] == c['step'] and l['at'] == c['at'])  # the ledger line of this call
        u = c['response']['usage']
        assert (u['input_tokens'], u['output_tokens']) == (line['input_tokens'], line['output_tokens']), n
        calls.append({'n': n, 'step': c['step'], 'model': line['served_by'], 'input_tokens': u['input_tokens'],
                      'output_tokens': u['output_tokens'], 'usd': line['usd'],
                      'seconds': seconds(reserved[line['id']]['at'], line['at']), 'at': reserved[line['id']]['at']})
    fetches = [{'host': urlsplit(f['url']).hostname, 'status': int(f['status']), 'bytes': int(f['bytes'])}
               for f in numbered(os.path.join(run_dir, 'fetches'))]
    lock = read(os.path.join(ROOT, 'data', 'sources.lock.json'))['sources']
    graph = {p['id']: p['sha256'] for labels, p in read(os.path.join(ROOT, 'docs', 'data', 'graph.json'))['nodes']
             if labels[0] == 'Source'}
    srcs = []
    for s in (s for need in plan['needs'] for s in need['sources']):
        e = next((e for e in lock if same_endpoint(e['url'], s['url'])), None)
        srcs.append({'source_id': s['source_id'], 'kind': kind(s),
                     'graph_source': e['id'] if e and graph.get(e['id']) == e['sha256'] else None})
    out = {'recorded_at': calls[0]['at'], 'calls': calls, 'fetches': fetches,
           'attempts_usd': round(sum(l['usd'] for l in settled), 6), 'sources': srcs,
           # the food sources the fixed pipeline pins; the design data (vt) is prior work, not food
           'pipeline_sources': sorted(e['id'] for e in lock if e['parser'] != 'vt_design')}
    ap, meta = os.path.join(run_dir, 'approvals.jsonl'), os.path.join(run_dir, 'run.json')
    if os.path.exists(ap) and os.path.exists(meta) and read(meta).get('scripted') is False and not read(meta).get('fixture'):
        out['approvals'] = [{k: l.get(k, '') for k in ('item', 'kind', 'decision', 'by', 'at', 'note')} for l in jsonl(ap)]
    return out


def main():
    a = argparse.ArgumentParser()
    real = os.path.join(ROOT, 'runs', 'food-001')
    a.add_argument('--run', default=real if os.path.isdir(real) else os.path.join(ROOT, 'tests', 'fixtures', 'food-001'))
    a.add_argument('--ledger', default=os.path.join(ROOT, 'runs', 'ledger.jsonl'))
    args = a.parse_args()
    if not os.path.exists(args.ledger):
        sys.exit(f'No ledger at {args.ledger}. Pass --ledger.')
    old, new = read(OUT), build(args.run, args.ledger)
    data = {**{k: v for k, v in old.items() if k not in new and k != 'approvals'}, **new}
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write(json.dumps(data, indent=1) + '\n')
    print(f"{OUT}: {len(new['calls'])} calls, {len(new['fetches'])} fetches, all attempts ${new['attempts_usd']}")


if __name__ == '__main__':
    main()
