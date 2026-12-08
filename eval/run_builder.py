"""The builder harness (eval/PREREG-builder.md): citation precision, pack binding, seeded faults, replay, the plan,
reuse and cost.

  python eval/run_builder.py     writes results/builder.json and results/BUILDER.md

Offline: sockets are blocked in every child process, ANTHROPIC_API_KEY is removed from their environment, and no model
is called. The owner's real run is runs/food-001. Until it is committed, the harness scores the committed fixture runs
(hand-written responses, approvals by a script) and says so. It reruns unchanged once food-001 is committed.
"""
import collections, hashlib, json, os, pathlib, shutil, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / 'eval'))
import faults  # noqa: E402
from whyform import engine, pack  # noqa: E402
from whyform.builder import ledger, reader, runs, schemas  # noqa: E402

DATE = '2026-12-08'  # the date the harness was run; fixed so the output is byte-stable
REAL = 'food-001'
FIXTURES = ('run-min', 'run-loop', 'run-revise')
SECOND_BRIEF = ROOT / 'runs' / 'briefs' / 'food-in-drink.json'
PREDICT = {'h1': '100%', 'h3': 'at least 10 of 12', 'c1_usd': 5.0}
FIRST_FAULT_RUN = {'check': 'Task 31 check at 4cacb44', 'run': 'run-loop', 'caught': 1,
                   'missed': [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12], 'control_passed': True,
                   'note': 'eval/PREREG-builder.md, note of 8 Dec 2026, items 5 and 6'}
NO_NET = ('import socket\n'
          'def _no(*a, **k): raise OSError("network blocked by the builder harness")\n'
          'socket.socket.connect = socket.socket.connect_ex = socket.create_connection = socket.getaddrinfo = _no\n')
ENV = {k: v for k, v in os.environ.items() if k not in ('ANTHROPIC_API_KEY', 'WHYFORM_RL', 'WHYFORM_BUILDER_DRY')}


def offline(code, *args, cwd=ROOT):
    return subprocess.run([sys.executable, '-c', 'import sys\n' + NO_NET + code, *map(str, args)], cwd=cwd,
                          capture_output=True, text=True, env=ENV)


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def read_json(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8'))


# ---------- which runs ----------

def runs_found():
    """Every run the harness can score: the owner's real run if committed, then the fixtures, each labelled."""
    out = []
    real = ROOT / 'runs' / REAL
    if (real / 'run.json').exists():
        rj = read_json(real / 'run.json')
        out.append({'id': REAL, 'dir': 'runs', 'kind': 'fixture' if rj.get('fixture') else
                    ('scripted' if rj.get('scripted') else 'real'), 'status': rj.get('status')})
    for r in FIXTURES:
        rj = read_json(ROOT / 'tests' / 'fixtures' / r / 'run.json')
        out.append({'id': r, 'dir': 'tests/fixtures', 'kind': 'fixture', 'status': rj.get('status'),
                    'scripted': bool(rj.get('scripted'))})
    return out


def target(found):
    """The run the seeded faults and the dry-run replay use: food-001 once it has a check, else the fixture run-loop."""
    real = next((r for r in found if r['id'] == REAL and r['kind'] == 'real'), None)
    if real and (ROOT / 'runs' / REAL / 'check.json').exists():
        return real
    return next(r for r in found if r['id'] == 'run-loop')


# ---------- H1 ----------

def h1():
    with tempfile.TemporaryDirectory() as d:
        shutil.copy(ROOT / 'whyform.rl', os.path.join(d, 'w.rl'))  # Relate rewrites a store file on open
        c = engine.connect(os.path.join(d, 'w.rl'))
        snaps = reader.load(ROOT)
        strict, syn = reader.read(c, snaps), reader.read(c, snaps, synonyms_ok=True)
        del c

    def part(o):
        cc = o['completeness']
        return {'checked': o['checked'], 'confirmed': o['confirmed'], 'by_kind': o['by_kind'],
                'precision': round(o['confirmed'] / o['checked'], 6), 'passed': o['confirmed'] == o['checked'],
                'misses': o['misses'],
                'completeness': {'expected': cc['expected'], 'found': cc['found'],
                                 'parent_names_with_no_entry': cc['parent_names_with_no_entry'],
                                 'missing': cc['missing']}}
    return {'store': 'whyform.rl', 'snapshots_match_lock': strict['snapshots'], 'preregistered': part(strict),
            'synonym_reading': part(syn), 'prediction': PREDICT['h1'], 'pass_rule': '100% under the preregistered rule'}


# ---------- H2 ----------

def h2():
    with tempfile.TemporaryDirectory() as d:
        shutil.copy(ROOT / 'whyform.rl', os.path.join(d, 'w.rl'))
        c = engine.connect(os.path.join(d, 'w.rl'))
        pk = pack.load()
        fails = pack.check(pk, c)
        products = engine.q(c, 'MATCH (p:Product) WHERE p.rival IS NULL RETURN count(p) AS n')[0]['n']
        del c
    code = [cl for cl in pk['claims'] if cl['render'] == 'code']
    tpl = [cl for cl in pk['claims'] if isinstance(cl['render'], dict)]
    bindings = {'1': sum(len(cl['uses']) for cl in pk['claims']) * products,
                '2': sum(len(cl['answers']) for cl in pk['claims']), '3': 2 * len(code),
                '4': sum(len(pack.SLOT.findall(cl['render']['template'])) + 1 for cl in tpl)}
    per = {k: sum(f.startswith(f'rule {k}:') for f in fails) for k in bindings}
    return {'claims': len(pk['claims']), 'products': products, 'bindings': bindings, 'failures_per_rule': per,
            'failures': fails, 'passed': not fails}


# ---------- H3 ----------

def h3(t):
    """The first fault set (clarification 2) and the blind retest set (second note of 8 Dec 2026), one shared control."""
    with tempfile.TemporaryDirectory() as d:
        rows = [faults.trial(n, t['id'], t['dir'], pathlib.Path(d)) for n in range(13)]
        blind = [faults.trial(n, t['id'], t['dir'], pathlib.Path(d), blind=True) for n in range(1, 13)]
    control, rows = rows[0], rows[1:]
    void = not control['check_passed']

    def part(rs):
        for r in rs:
            if r['named_by']:
                r['named_by'] = r['named_by'][:300]
        k = sum(r['caught'] for r in rs)
        return {'caught': None if void else k, 'of': 12, 'missed': [r['fault'] for r in rs if not r['caught']],
                'passed': not void and k >= 10, 'faults': rs}
    return {'run': t['id'], 'run_kind': t['kind'], 'control': control, 'void': void, 'prediction': PREDICT['h3'],
            'first_build': FIRST_FAULT_RUN, 'same_faults_after_rewrite': part(rows), 'blind_retest': part(blind)}


# ---------- H4 ----------

BUILD = ('from whyform import __main__ as m, export; m.STORE = sys.argv[1]; m.build(); '
         'export.write(m.engine.connect(sys.argv[1]), sys.argv[2])')
REPLAY = 'import runpy; sys.argv = ["whyform.builder"] + sys.argv[1:]; runpy.run_module("whyform.builder", run_name="__main__")'


def h4(found):
    committed = sha(ROOT / 'docs' / 'data' / 'graph.json')
    builds = []
    with tempfile.TemporaryDirectory() as d:
        clone = pathlib.Path(d) / 'clone'
        subprocess.run(['git', 'clone', '--quiet', '--no-hardlinks', str(ROOT), str(clone)], check=True,
                       capture_output=True)
        head = subprocess.run(['git', 'rev-parse', '--short', 'HEAD'], cwd=clone, capture_output=True,
                              text=True).stdout.strip()
        for k in (1, 2):
            out = pathlib.Path(d) / f'{k}.json'
            r = offline(BUILD, pathlib.Path(d) / f'{k}.rl', out, cwd=clone)
            builds.append({'build': k, 'exit': r.returncode, 'sha256': sha(out) if out.exists() else None})
    replays = []
    for r in found:
        if r['status'] != 'complete':
            continue
        p = offline(REPLAY, 'replay', r['id'], '--runs', ROOT / r['dir'], '--dry-run')
        replays.append({'run': r['id'], 'run_kind': r['kind'], 'exit': p.returncode,
                        'identical': p.returncode == 0, 'says': p.stdout.strip().splitlines()[-1:]})
    ok = all(b['sha256'] == committed for b in builds) and replays and all(x['identical'] for x in replays)
    return {'clone_of': head, 'committed_sha256': committed, 'builds': builds, 'replays': replays,
            'real_run_replayed': any(x['run'] == REAL and x['run_kind'] == 'real' for x in replays), 'passed': bool(ok)}


# ---------- D1, D2 ----------

def decisions(run_dir):
    p = run_dir / 'approvals.jsonl'
    lines = [json.loads(x) for x in p.read_text(encoding='utf-8').splitlines() if x.strip()] if p.exists() else []
    latest = {}
    for x in lines:
        latest[x['item']] = x
    return lines, latest


def urls(p):
    return {s['url'] for n in p['needs'] for s in n['sources']}


def d1(r):
    d = ROOT / r['dir'] / r['id']
    if not (d / 'plan.json').exists():
        return None
    p = read_json(d / 'plan.json')
    lines, latest = decisions(d)
    srcs = [s for n in p['needs'] for s in n['sources']]
    maps = [s['mapping'] for s in srcs if s.get('mapping')]
    out = {'run': r['id'], 'run_kind': r['kind'], 'proposed_by': p.get('proposed_by'),
           'decided_by': sorted({x['by'] for x in lines}),
           'proposed': {'needs': len(p['needs']), 'sources': len(srcs), 'mappings': len(maps)}}
    for kind, items in (('sources', [s['source_id'] for s in srcs]),
                        ('mappings', [f'{s["source_id"]}.mapping' for s in srcs if s.get('mapping')])):
        c = collections.Counter(latest[i]['decision'] if i in latest else 'undecided' for i in items)
        out[f'{kind}_latest_decision'] = {k: c.get(k, 0) for k in ('approve', 'reject', 'use', 'ask', 'undecided')}
    out['asked_lines'] = sum(x['decision'] == 'ask' for x in lines)
    out['valid'] = {'sources_200': sum((s.get('fetch') or {}).get('status') == 200 for s in srcs), 'sources': len(srcs),
                    'mappings_real_tool_and_fields': sum(not schemas.check_mapping(m, 'm') for m in maps),
                    'mappings': len(maps)}
    tpl = read_json(ROOT / 'data' / 'domains' / 'food.json')
    a, b = urls(p), urls(tpl)
    need_urls = lambda n: {s['url'] for s in n['sources']}
    out['agreement'] = {
        'sources': {'both': len(a & b), 'only_plan': sorted(a - b), 'only_template': sorted(b - a)},
        'needs': {'both': sum(bool(need_urls(n) & b) for n in p['needs']),
                  'only_plan': [n['id'] for n in p['needs'] if not need_urls(n) & b],
                  'only_template': [n['id'] for n in tpl['needs'] if not need_urls(n) & a]},
        'rule': 'a need is in both when it shares a source URL with a need of the other plan'}
    return out


def d2(found):
    brief = read_json(SECOND_BRIEF)
    want = {k: brief.get(k) for k in ('domain', 'market', 'sells', 'note')}
    real = next((r for r in found if r['id'] == REAL and r['kind'] == 'real'), None)
    second = []
    for d in sorted((ROOT / 'runs').glob('*/brief.json')):
        b = read_json(d)
        if {k: b.get(k) for k in want} == want and (d.parent / 'plan.json').exists():
            second.append(d.parent)
    if not real or real['status'] != 'complete':
        return {'status': 'not run', 'reason': f'the owner\'s run {REAL} is not committed as complete yet, so the second '
                'brief is not run (clarification 5)', 'k': None, 'n': None}
    if not second:
        return {'status': 'not run', 'reason': 'no committed run uses the second brief yet', 'k': None, 'n': None}
    p = read_json(second[0] / 'plan.json')
    _, latest = decisions(ROOT / 'runs' / REAL)
    approved = {s['url'] for n in read_json(ROOT / 'runs' / REAL / 'plan.json')['needs'] for s in n['sources']
                if latest.get(s['source_id'], {}).get('decision') == 'approve'}
    chosen = [n['sources'][0]['url'] if n['sources'] else None for n in p['needs']]
    return {'status': 'run', 'run': second[0].name, 'k': sum(u in approved for u in chosen), 'n': len(p['needs']),
            'rule': 'a need counts when its first proposed source URL is one the owner approved in food-001'}


# ---------- C1 ----------

def c1():
    lines = ledger._lines()
    settled = [x for x in lines if x['status'] == 'settled']
    done = {x['id'] for x in settled}
    open_ = [x for x in lines if x['status'] == 'reserved' and x['id'] not in done]
    per = {}
    for key in ('step', 'model'):
        agg = {}
        for x in settled:
            s = agg.setdefault(x[key], {'calls': 0, 'input_tokens': 0, 'output_tokens': 0, 'cache_tokens': 0, 'usd': 0.0})
            s['calls'] += 1
            s['input_tokens'] += x['input_tokens']
            s['output_tokens'] += x['output_tokens']
            s['cache_tokens'] += x['cache_creation_input_tokens'] + x['cache_read_input_tokens']
            s['usd'] = round(s['usd'] + x['usd'], 6)
        per[f'per_{key}'] = dict(sorted(agg.items()))
    return {'ledger': 'runs/ledger.jsonl', 'ledger_exists': ledger.path().exists(), 'calls': len(settled),
            'unsettled_reservations': len(open_), **per, 'total_usd': round(ledger.spent(), 6),
            'real_run_usd': round(ledger.spent(REAL), 6), 'prediction_usd': PREDICT['c1_usd'],
            'cap_total_usd': ledger.CAP_TOTAL_USD, 'cap_run_usd': ledger.CAP_RUN_USD, 'prices_date': ledger.PRICES_DATE}


# ---------- write ----------

def harness():
    found = runs_found()
    t = target(found)
    real = next((r for r in found if r['id'] == REAL), None)
    return {'date': DATE, 'prereg': 'eval/PREREG-builder.md',
            'runs': {'scored': [{k: r[k] for k in ('id', 'dir', 'kind', 'status')} for r in found],
                     'real_run': {'id': REAL, 'status': (real['status'] if real else 'not committed yet'),
                                  'kind': real['kind'] if real else None},
                     'fault_and_replay_target': t['id']},
            'h1': h1(), 'h2': h2(), 'h3': h3(t), 'h4': h4(found), 'd1': [x for x in map(d1, found) if x],
            'd2': d2(found), 'c1': c1()}


def n(v):
    return f'{v:,}'


LIMITS = [  # eval/PREREG-builder.md, "Not measured, and never claimed", the last item reworded (see the note under it)
    "That Claude's plan is the best plan, or better than the template.",
    'A second domain.',
    'Taxonomy reconstruction: the taxonomy is imported from Open Food Facts, not rebuilt by the model.',
    'Anything about runs that were not made.',
    'That the system improves by itself over time, stops recalls, or makes any food fit for anyone.',
]


def report(o):
    real = o['runs']['real_run']
    owner = real['kind'] == 'real' and real['status'] == 'complete'
    first = ('Built by the Whyform builder. Planned by Claude. Approved by the owner. The run is committed as evidence.'
             if owner else
             f"The owner's real run, {REAL}, is not committed yet. These results score the committed fixture runs: "
             'hand-written model responses and approvals by a script. No model was called and the owner approved '
             'nothing here.')
    h1p, h1s, h2_, h3_, h4_, c = o['h1']['preregistered'], o['h1']['synonym_reading'], o['h2'], o['h3'], o['h4'], o['c1']
    pc = lambda x: f'{100 * x:.2f}%'
    fb, sa, bl = h3_['first_build'], h3_['same_faults_after_rewrite'], h3_['blind_retest']
    L = [first, '',
         f"H1 citation precision, as preregistered: {'PASS' if h1p['passed'] else 'FAIL'}, {n(h1p['confirmed'])} of "
         f"{n(h1p['checked'])} facts confirmed ({pc(h1p['precision'])}). {len(h1p['misses'])} `IS_A` edges cite a line "
         'that names the parent by a synonym, not by its id.', '',
         f"H3 seeded faults: {fb['caught']} of 12 caught by the check as first built.", '',
         '# Builder harness results', '',
         f"Preregistration: `eval/PREREG-builder.md`, with its two dated notes of 8 Dec 2026. Run {o['date']}, offline (sockets "
         'blocked, no key, no model call). Raw numbers: `results/builder.json`. Rerun: `python eval/run_builder.py`.', '',
         '## Which runs were scored', '',
         '| Run | Folder | Kind | Status |', '|---|---|---|---|']
    L += [f"| {r['id']} | `{r['dir']}/` | {r['kind']} | {r['status']} |" for r in o['runs']['scored']]
    L += ['', f"The owner's real run `{REAL}`: {real['status']}. The seeded faults and the dry-run replay use "
          f"`{o['runs']['fault_and_replay_target']}`. "
          + ('' if owner else 'A fixture run is not evidence about Claude or the owner. Every run-level number below is '
             'about the fixtures until the real run is committed.'), '',
          '## H1. Citation precision', '',
          f"Every imported fact in the committed store `whyform.rl` (n = {n(h1p['checked'])} facts, {o['date']}): "
          + ', '.join(f'{n(v)} {k}' for k, v in h1p['by_kind'].items()) + '.', '',
          '| Reading | Confirmed | Precision | Completeness (edges found) | Pass (100%) |', '|---|---|---|---|---|',
          f"| Preregistered | {n(h1p['confirmed'])} of {n(h1p['checked'])} | {pc(h1p['precision'])} | "
          f"{n(h1p['completeness']['found'])} of {n(h1p['completeness']['expected'])} | {'pass' if h1p['passed'] else 'fail'} |",
          f"| Synonym reading: rule added after seeing the data (dated note) | {n(h1s['confirmed'])} of {n(h1s['checked'])} | "
          f"{pc(h1s['precision'])} | {n(h1s['completeness']['found'])} of {n(h1s['completeness']['expected'])} | "
          f"{'pass' if h1s['passed'] else 'fail'} |", '',
          f"Prediction: {o['h1']['prediction']}. Result under the preregistered rule: "
          f"{'pass' if h1p['passed'] else 'fail'}. All {len(h1p['misses'])} misses are `IS_A` edges whose `<` line names "
          'the parent by one of its synonyms, not by its id. The synonym reading accepts a `<` line that gives any name '
          "on the parent's own stanza. `check` runs under the synonym reading, so the owner's run is not blocked by "
          "these 68 edges; that choice was made after seeing the data. Completeness under the synonym reading leaves "
          f"out {h1s['completeness']['parent_names_with_no_entry']} `<` names that are no entry's name in the "
          'snapshot, so there is no node to point at.', '',
          'Readings of the text: each fact is read at its own `line` (an edge at the edge\'s line). Parent lines for '
          'completeness are read from the whole stanza, because they sit above the name line. Recall facts are `id`, '
          '`classification`, `event_id` and `report_date`; `has_list` is derived and not checked.', '',
          f"Every miss under the preregistered rule ({len(h1p['misses'])}):", '',
          '| Fact | Source | Line |', '|---|---|---|']
    L += [f"| {m['kind']} {m['fact']} | {m['src']} | {m['line']} |" for m in h1p['misses']]
    L += ['', '## H2. Pack binding', '',
          f"`data/packs/food.claims.json` on the committed store (n = {h2_['claims']} claims, {h2_['products']} products, "
          f"{o['date']}). Pass: 0 failures. Result: {'pass' if h2_['passed'] else 'fail'}.", '',
          '| Rule | Bindings checked | Failures |', '|---|---|---|']
    L += [f"| {k} | {n(v)} | {h2_['failures_per_rule'][k]} |" for k, v in h2_['bindings'].items()]
    def table(rows):
        return ['| # | Fault | Applied | Caught | First failure that names it |', '|---|---|---|---|---|'] + [
            f"| {r['fault']} | {r['name']} | {r['applied']} | {'yes' if r['caught'] else 'no'} | "
            f"{(r['named_by'] or '').replace('|', '/')} |" for r in rows]

    missed = lambda x: ', '.join(map(str, x['missed'])) or 'none'
    L += ['', '## H3. Seeded faults', '',
          f"Each fault applied alone to a fresh copy of the repository holding `{h3_['run']}` ({h3_['run_kind']}), then "
          f"`python -m whyform.builder check` on the copy, not told which fault (n = 12 faults, {o['date']}). Control "
          f"(no fault): check {'passed' if h3_['control']['check_passed'] else 'failed, so the results are void'}. "
          f"Prediction: {h3_['prediction']}.", '',
          '| Check | Faults | Caught | Missed |', '|---|---|---|---|',
          f"| As first built ({fb['check']}) | first set | {fb['caught']} of 12 | {', '.join(map(str, fb['missed']))} |",
          f"| Revised, blind retest | new targets, fixed in a note before the run | {bl['caught']} of 12 | {missed(bl)} |",
          f"| Revised, not blind | first set again, after the rewrite | {sa['caught']} of 12 | {missed(sa)} |", '',
          f"The preregistered result is the first row: {fb['caught']} of 12, a fail. It is recorded from the first run at 4cacb44, not rerun. The check as first built did not read "
          'the committed store. The revised check was written after seeing those misses, so the third row is not '
          'evidence. The blind retest uses the same twelve kinds with new targets, fixed in the second note of 8 Dec '
          'in `eval/PREREG-builder.md` before anyone looked at which items they pick, and it ran once. Seeded faults '
          'are easier than real ones, so every row is an upper bound.', '',
          'What the revised check compares against: for some rules it compares the store with a fresh direct import of '
          'the approved sources, so it uses the importer\'s own behaviour as the reference. Those rules catch a store '
          'that drifted from what the importer writes. They cannot catch a fault in the importer itself, because both '
          'sides would carry it. The citation reader, the completeness count and the lock checks do not use the '
          'importer.', '',
          'In the blind retest, faults first named by a direct-import rule: '
          + (', '.join(str(r['fault']) for r in bl['faults'] if 'direct import' in (r['named_by'] or '')) or 'none')
          + '.' + (' Fault 3 is caught only that way: the next block also names the same parent, so the citation reader '
                   'confirms the shifted line.' if 'direct import' in (bl['faults'][2]['named_by'] or '') else ''), '',
          '### Blind retest, fault by fault', ''] + table(bl['faults']) + [
          '', '### First set, after the rewrite (not blind), fault by fault', ''] + table(sa['faults'])
    L += ['', '## H4. Deterministic replay', '',
          f"Two rebuilds from a clean clone (at {h4_['clone_of']}), sockets blocked, no key, {o['date']}. Committed "
          f"`docs/data/graph.json` sha256 `{h4_['committed_sha256']}`.", '']
    L += [f"- Build {b['build']}: sha256 `{b['sha256']}`, "
          f"{'equal to' if b['sha256'] == h4_['committed_sha256'] else 'not equal to'} the committed file." for b in h4_['builds']]
    L += [f"- Dry-run replay of `{x['run']}` ({x['run_kind']}): "
          f"{'plan.json, graph-delta.json and check.json are byte-identical' if x['identical'] else 'differs: ' + ' '.join(x['says'])}."
          for x in h4_['replays']]
    L += ['', f"Result: {'pass' if h4_['passed'] else 'fail'}"
          + ('.' if h4_['real_run_replayed'] else f", on the fixtures only. The replay of `{REAL}` is pending."), '',
          '## D1. The plan, three ways (no pass rule)', '',
          'One run is not a benchmark. Fixture plans are hand-written, so their numbers only show the harness works.', '',
          '| Run | Kind | Decided by | Sources: approve, reject, use, ask, undecided | Mappings: approve, reject, use, '
          'ask, undecided | Sources that returned 200 | Mappings with a real tool and fields | Sources in both, only '
          'plan, only template | Needs in both, only plan, only template |', '|---|---|---|---|---|---|---|---|---|']
    for x in o['d1']:
        s, m, v, a = x['sources_latest_decision'], x['mappings_latest_decision'], x['valid'], x['agreement']
        L.append(f"| {x['run']} | {x['run_kind']} | {', '.join(x['decided_by']) or 'nobody yet'} | "
                 f"{', '.join(str(s[k]) for k in s)} | {', '.join(str(m[k]) for k in m)} | "
                 f"{v['sources_200']} of {v['sources']} | {v['mappings_real_tool_and_fields']} of {v['mappings']} | "
                 f"{a['sources']['both']}, {len(a['sources']['only_plan'])}, {len(a['sources']['only_template'])} | "
                 f"{a['needs']['both']}, {len(a['needs']['only_plan'])}, {len(a['needs']['only_template'])} |")
    d2_ = o['d2']
    L += ['', 'A need is in both plans when it shares a source URL with a need of the other. "Decided by: script" means '
          'a test script, not the owner.', '', '## D2. Source reuse on a second plan (no pass rule)', '',
          (f"{d2_['k']} of {d2_['n']} needs in the second plan chose a source the owner had already approved "
           f"(one pair of runs, {o['date']})." if d2_['status'] == 'run' else f"Not run: {d2_['reason']}."),
          '', '## C1. Cost', '',
          f"From `runs/ledger.jsonl` ({'present' if c['ledger_exists'] else 'not created yet: no paid call has been made'}"
          f", {o['date']}): {c['calls']} settled calls, {c['unsettled_reservations']} unsettled reservations, "
          f"{c['total_usd']:.2f} dollars in total, against the {c['cap_total_usd']:.0f} dollar cap. The real run: "
          f"{c['real_run_usd']:.2f} dollars, against the {c['prediction_usd']:.0f} dollar prediction and the "
          f"{c['cap_run_usd']:.0f} dollar run cap. Fixture calls are hand-written and cost nothing.", '']
    if c['calls']:
        for key in ('per_step', 'per_model'):
            L += [f'| {key[4:].title()} | Calls | Input tokens | Output tokens | Cache tokens | Dollars |',
                  '|---|---|---|---|---|---|']
            L += [f"| {k} | {s['calls']} | {n(s['input_tokens'])} | {n(s['output_tokens'])} | {n(s['cache_tokens'])} | "
                  f"{s['usd']:.4f} |" for k, s in c[key].items()] + ['']
    L += ['## Limits', '', 'From the preregistration, "Not measured, and never claimed":', '']
    L += [f'- {x}' for x in LIMITS]
    L += ['', 'The last item is reworded from the preregistration so this file holds none of the words it rules out.',
          'Also: the fixture runs are hand-written and approved by a script; the synonym reading and the new check '
          'rules came after the first run; seeded faults are easier than real ones.', '']
    return '\n'.join(L)


def main():
    o = harness()
    (ROOT / 'results' / 'builder.json').write_text(json.dumps(o, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    (ROOT / 'results' / 'BUILDER.md').write_text(report(o), encoding='utf-8')
    print(f"builder: H1 {o['h1']['preregistered']['confirmed']} of {o['h1']['preregistered']['checked']} "
          f"(synonym reading {o['h1']['synonym_reading']['confirmed']}); faults caught {o['h3']['first_build']['caught']} of 12 as first built, "
          f"{o['h3']['blind_retest']['caught']} of 12 in the blind retest on {o['h3']['run']}; replay {'pass' if o['h4']['passed'] else 'fail'}; real run {o['runs']['real_run']['status']}")


if __name__ == '__main__':
    main()
