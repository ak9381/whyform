"""Whyform CLI.

  python -m whyform build                          rebuild whyform.rl offline from data/sources/ (checked against data/sources.lock.json)
  python -m whyform show daybreak-bar-us           print every line on every surface
  python -m whyform plan daybreak-bar-us allergy-parent   page sections in the order this reader needs them
  python -m whyform design daybreak-bar-us student '{"density":0.9,"signal":0.8}'   the section patterns this taste retrieves
  python -m whyform edit daybreak-bar-us mrp=36       change a pricing fact
  (show, plan and edit work on a temporary copy of whyform.rl; set WHYFORM_RL to edit a store in place)
  python -m whyform edit daybreak-bar-us +en:milk-solids@"chocolate chips"   add an ingredient (to a part)
  python -m whyform edit daybreak-bar-us en:date=>en:honey                  swap an ingredient
  python -m whyform cypher "MATCH (n) RETURN count(n) AS nodes"            one read-only Cypher query, as a table
  (cypher always reads a temporary copy, with the limits of the site's console: no writes or CALL, 2,048 characters,
   paths of at most 8 hops, at most 200 rows, 2 s)
"""
import glob, json, os, pathlib, shutil, sys
from . import cyguard, engine, pack, sources

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORE = os.environ.get('WHYFORM_RL', os.path.join(ROOT, 'whyform.rl'))


def parse_change(arg):
    arg, part = (arg.split('@', 1) + [None])[:2] if '@' in arg else (arg, None)
    arg = arg.strip()
    if '=>' in arg:
        old, new = (x.strip() for x in arg.split('=>', 1))
        ch = {'swap': old, 'with': new} if old and new else None
    elif arg[:1] in '+-' and arg[1:].strip():
        ch = {{'+': 'add', '-': 'remove'}[arg[0]]: arg[1:].strip()}
    elif '=' in arg:
        k, v = (x.strip() for x in arg.split('=', 1))
        try:
            ch = {'fact': k, 'value': v if k == 'name' else json.loads(v)}
        except ValueError:
            raise ValueError(f'{k} needs a number, not {v!r}') from None
    else:
        ch = None
    if ch is None or (part is not None and not part.strip()):
        raise ValueError(f'cannot read change {arg!r}; see python -m whyform --help')
    if part:
        ch['part'] = part.strip()
    return ch


# command: (fewest, most) arguments after the command
ARGS = {'build': (0, 0), 'show': (1, 1), 'plan': (2, 2), 'design': (2, 3), 'edit': (2, 2), 'cypher': (1, 1)}


def usage(msg):
    print(f'usage: {msg}. See python -m whyform --help', file=sys.stderr)
    sys.exit(2)


def main(argv):
    if not argv or argv[0] in ('-h', '--help'):
        print(__doc__)
        return
    cmd = argv[0]
    if cmd not in ARGS:
        usage(f'unknown command {cmd!r}; commands: {", ".join(ARGS)}')
    lo, hi = ARGS[cmd]
    if not lo <= len(argv) - 1 <= hi:
        usage(f'{cmd} takes {lo if lo == hi else f"{lo} or {hi}"} argument{"s" if hi != 1 else ""}')
    if cmd == 'build':
        build()
        return
    tmp = None
    try:
        store = STORE
        if cmd == 'cypher' or 'WHYFORM_RL' not in os.environ:  # Relate rewrites the file on open; keep the committed store clean
            import tempfile
            tmp = tempfile.mkdtemp(prefix='whyform-')
            store = os.path.join(tmp, 'whyform.rl')
            (shutil.copytree if os.path.isdir(STORE) else shutil.copy)(STORE, store)
        (cypher if cmd == 'cypher' else run)(engine.connect(store), cmd, argv)
    except ValueError as e:  # bad input (JSONDecodeError is a ValueError too): one plain line, exit 1
        raise SystemExit(str(e)) from None
    finally:
        if tmp:
            shutil.rmtree(tmp, ignore_errors=True)


def read_runs(folder=None, include_scripted=False):
    """Rows for engine.add_runs: every run folder with status complete. A scripted run (approved by a script, not the
    owner) is left out; only a test passes include_scripted, and the studio labels such a run as a scripted test run."""
    from .builder.tools import lock_id
    folder = os.path.join(ROOT, 'runs') if folder is None else str(folder)
    read = lambda *p: json.loads(pathlib.Path(*p).read_text(encoding='utf-8'))
    rows = []
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        d = os.path.join(folder, name)
        if not os.path.exists(os.path.join(d, 'run.json')) or name == 'build':
            continue
        run = read(d, 'run.json')
        if run.get('status') != 'complete' or (run.get('scripted') and not include_scripted):
            continue
        plan, brief, delta = read(d, 'plan.json'), read(d, 'brief.json'), read(d, 'graph-delta.json')
        calls = [read(f) for f in sorted(glob.glob(os.path.join(d, 'calls', '[0-9][0-9][0-9].json')))]
        planned = [x['at'] for x in calls if x.get('step', '').startswith('plan')]
        with open(os.path.join(d, 'approvals.jsonl'), encoding='utf-8') as fh:
            approvals = [json.loads(x) for x in fh if x.strip()]
        ledger = os.path.join(folder, 'ledger.jsonl')
        with open(ledger, encoding='utf-8') if os.path.exists(ledger) else open(os.devnull) as fh:
            spent = [json.loads(x) for x in fh if x.strip()]
        settled = {x['id'] for x in spent if x['status'] == 'settled'}
        cost = sum(x['usd'] for x in spent if x['run'] == name and (x['status'] == 'settled' or x['id'] not in settled))
        urls = {s['source_id']: s['url'] for n in plan['needs'] for s in n['sources']}
        rows.append({
            'run': {'id': name, 'domain': run['domain'], 'note': brief['note'], 'started_at': run['started_at'],
                    'planned_at': planned[0] if planned else run['started_at'], 'status': run['status'],
                    'scripted': bool(run.get('scripted')), 'fixture': run.get('fixture', ''),
                    'model_calls': run['model_calls'], 'models': run['models'], 'cost_usd': round(cost, 6),
                    'proposed_by': plan['proposed_by'], 'planned_model': (plan.get('models') or {}).get('needs') or ''},
            'needs': [{'id': f'{name}/{n["id"]}', 'what': n['what'], 'why': n['why'], 'pos': i,
                       'sources': [{'source': lock_id(s['source_id'], s['url']), 'url': s['url'], 'licence': s['licence'],
                                    'proposed_by': s['proposed_by'], 'reused': s['reused'], 'pos': j}
                                   for j, s in enumerate(n['sources'])]}
                      for i, n in enumerate(plan['needs'])],
            'approvals': [{'id': f'{name}/{k}', 'seq': k, 'source': lock_id(a['item'].removesuffix('.mapping'), urls.get(a['item'].removesuffix('.mapping'))),
                           **{f: a[f] for f in ('item', 'kind', 'decision', 'by', 'via', 'at', 'note')}}
                          for k, a in enumerate(approvals, 1)],
            'imported': [{'source': x['lock'] or lock_id(sid), 'nodes': sum(x['nodes'].values()),
                          'rels': sum(x['rels'].values())} for sid, x in delta['sources'].items()]})
    return rows


def read_picks(folder=None, include_scripted=False):
    """Rows for engine.add_picks: every run folder with a references.json (python -m whyform.builder references)."""
    folder = os.path.join(ROOT, 'runs') if folder is None else str(folder)
    read = lambda *p: json.loads(pathlib.Path(*p).read_text(encoding='utf-8'))
    rows = []
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        d = os.path.join(folder, name)
        if not os.path.exists(os.path.join(d, 'references.json')):
            continue
        run, ref = read(d, 'run.json'), read(d, 'references.json')
        if run.get('scripted') and not include_scripted:
            continue
        rows.append({'run': {'id': name, 'kind': 'references', 'domain': run['domain'], 'note': read(d, 'brief.json')['note'],
                             'started_at': run['started_at'], 'status': run['status'], 'scripted': bool(run.get('scripted')),
                             'fixture': run.get('fixture', ''), 'proposed_by': ref['proposed_by'], 'planned_model': ref['model'],
                             'model_calls': run['model_calls']},
                     'picked': [{'section': p['section'], 'why': p['why'], 'proposed_by': p['proposed_by'], 'pos': i}
                                for i, p in enumerate(ref['picked'])]})
    return rows


def build(runs_dir=None, include_scripted=False):
    """Offline: every source comes from data/sources/ and must match data/sources.lock.json. No network call.
    Completed, owner-approved builder runs in runs/ are added last as run evidence (engine.add_runs)."""
    try:
        lock = sources.verify()
    except ValueError as e:
        raise SystemExit(f'{e}. Refetch with python scripts/fetch_sources.py (needs network).') from None
    by_parser = {e['parser']: e for e in lock}
    if os.path.exists(STORE):
        (shutil.rmtree if os.path.isdir(STORE) else os.remove)(STORE)
    c = engine.connect(STORE)
    counts = {by_parser['off_taxonomy']['id']: sources.off_taxonomy(c, by_parser['off_taxonomy'], lock)}
    engine.load_viewers(c, os.path.join(ROOT, 'data', 'packs', 'viewers.json'))
    engine.load_taste(c, os.path.join(ROOT, 'data', 'packs', 'taste.json'))
    engine.load_sections(c, os.path.join(ROOT, 'data', 'sections', 'slice.json'), os.path.join(ROOT, 'data', 'packs', 'slots.json'))
    for f in sorted(glob.glob(os.path.join(ROOT, 'data', 'demo', '*.json'))):
        engine.add_product(c, json.loads(pathlib.Path(f).read_text(encoding='utf-8')))
    # new node and edge types go after everything above, so earlier ids and row order do not move
    sources.write_sources(c, lock)
    for e in lock:
        if e['parser'] != 'off_taxonomy':
            counts[e['id']] = sources.PARSERS[e['parser']](c, e, lock)
    sources.write_run(c, lock, counts)
    engine.add_pack(c, pack.load())
    fails = pack.check(pack.load(), c)
    if fails:
        raise SystemExit('the claim pack does not bind:\n' + '\n'.join(fails))
    made = engine.load_breakdown(c, os.path.join(ROOT, 'data', 'sections', 'slice.json'))
    done = read_runs(runs_dir, include_scripted)
    engine.add_runs(c, done)
    picks = read_picks(runs_dir, include_scripted)
    engine.add_picks(c, picks)
    print(f'built {STORE} from {len(lock)} verified sources: '
          + '; '.join(f'{k} {n} nodes, {r} relationships' for k, (n, r) in counts.items())
          + f'; section breakdown {made[0]} nodes, {made[1]} relationships; {len(done)} completed builder run{"" if len(done) == 1 else "s"}'
          + (f'; {sum(len(p["picked"]) for p in picks)} reference sections picked in {len(picks)} run{"" if len(picks) == 1 else "s"}' if picks else ''))


def cypher(c, cmd, argv):
    import time
    query = cyguard.guard(argv[1])
    t0 = time.perf_counter()
    rows = [dict(r) for r in engine.q(c, query)]
    ms = (time.perf_counter() - t0) * 1000
    cyguard.settle(rows, ms)
    cols = list(rows[0]) if rows else []
    cells = [[v if isinstance(v, str) else json.dumps(v, default=str, ensure_ascii=False) for v in r.values()] for r in rows]
    wide = [max(len(c), *(len(r[i]) for r in cells)) for i, c in enumerate(cols)]
    for line in ([cols, ['-' * w for w in wide]] if cols else []) + cells:
        print('  '.join(v.ljust(w) for v, w in zip(line, wide)).rstrip())
    print(f"{len(rows)} row{'' if len(rows) == 1 else 's'}, {ms:.0f} ms")


def run(c, cmd, argv):
    products = [r['id'] for r in engine.q(c, 'MATCH (p:Product) WHERE p.rival IS NULL RETURN p.id AS id ORDER BY id')]
    if argv[1] not in products:
        raise SystemExit(f"Unknown product {argv[1]}. Products: {', '.join(products)}")
    if cmd == 'show':
        for k, v in sorted(engine.lines(c, argv[1]).items()):
            print(f'{k:16} {v}')
    elif cmd == 'plan':
        for sec in engine.page_plan(c, argv[1], argv[2]):
            print(f"\n{sec['question']}  [{sec['concern']}, role {sec['role']}, weight {sec['weight']}]\n  why first: {sec['why']}")
            for k, v in sec['lines'].items():
                print(f'  {k:16} {v}')
    elif cmd == 'design':
        try:
            given = json.loads(argv[3]) if len(argv) > 3 else {}
        except ValueError:
            given = None
        if not isinstance(given, dict):
            raise ValueError('taste must be a JSON object, e.g. \'{"density":0.9,"signal":0.8}\'')
        for d, v in given.items():
            if not isinstance(v, (int, float)) or isinstance(v, bool):
                raise ValueError(f'taste {d} must be a number from 0 to 1, not {v!r}')
        taste = {**{d: 0.5 for d in ('voice', 'density', 'colour', 'copy', 'texture', 'signal')}, **given}
        for slot, d in engine.design(c, argv[1], argv[2], taste).items():
            drv = f"driver: {d['driver']} -> {d['driver_technique']}, " if d['driver'] else ''
            print(f"{slot:9} {d['pattern']:16} from {d['sections']} real sections, e.g. {', '.join(d['example_sites'][:3])}"
                  f"  ({drv}runner-up {d['runner_up']})")
        print('\nSites named here are sources of page structure only. No copy or images are used, and there is no affiliation.')
    else:
        res = engine.edit(c, argv[1], parse_change(argv[2]))
        print('facts changed:', ', '.join(res['changed_facts']) or 'none')
        shown = lambda t: '(hidden)' if t is None else t
        for l in res['lines']:
            flag = '  (was approved: needs re-approval)' if l['was_approved'] else ''
            print(f"\n{l['claim']}{flag}\n  - {shown(l['before'])}\n  + {shown(l['after'])}\n  why: {' -> '.join(l['path'])}")
        print('\napproved lines left as they were:', ', '.join(res['untouched_approved']) or 'none')


if __name__ == '__main__':
    main(sys.argv[1:])
