"""import, check and replay: the builder steps after the owner's approval.

  import <run-id>           Claude (claude-sonnet-5-5) calls the import tools for the approved plan, at most 12 turns.
  import <run-id> --direct  the approved plan's tools in plan order, no model call (the cut-line fallback).
  check <run-id>            no model: citations resolve, the pack binds, the plan binds, a rebuild gives the committed export.
  replay <run-id>           offline, from the recordings: plan (and every --revise pass), import and check again,
                            compared byte for byte, plan.vN.json included.

The model only chooses which approved tool to call next. It can pass one argument, a source id from the approved plan;
the tools refuse anything else. Every call and result is in calls/ and tool-log.jsonl, and replays in a dry run."""
import contextlib, hashlib, io, json, os, pathlib, shutil, tempfile
from . import client, plan, reader, runs, tools
from .. import engine, pack, sources

IMPORT_MODEL = 'claude-sonnet-5-5'
MAX_TURNS = 12
IMPORT_MAX_TOKENS = 4000
EXPORT = runs.ROOT / 'docs' / 'data' / 'graph.json'
COMPARED = ('plan.json', 'graph-delta.json', 'check.json')

SYSTEM_IMPORT = """You run the Whyform builder's import tools for a plan the owner approved. You never write facts: \
each tool is fixed code that reads a committed snapshot.

Call each tool once for each approved source, in the order of the plan, passing only the source_id given for it. \
A tool may refuse; read its reason. When every approved source is imported, or a tool cannot run, stop and say so in \
one plain sentence."""


class ImportFailed(Exception):
    pass


def approved(run_id):
    """(need, source) for every plan source whose source and mapping the owner approved, in plan order."""
    said = tools.decisions(run_id)
    p = runs.read_json(runs.folder(run_id) / 'plan.json')
    return [(n, s) for n in p['needs'] for s in n['sources']
            if s.get('mapping') and s['mapping']['tool'] in tools.IMPORTS
            and said.get(s['source_id']) == 'approve' and said.get(f'{s["source_id"]}.mapping') == 'approve']


def tool_defs(rows):
    """One definition per approved tool; its only argument is a source id the owner approved for it."""
    writes = {t['name']: t['writes'] for t in json.loads((runs.ROOT / 'data' / 'domains' / 'tools.json').read_text(encoding='utf-8'))['tools']}
    out = {}
    for _, s in rows:
        t = s['mapping']['tool']
        out.setdefault(t, []).append(s['source_id'])
    return [{'name': t, 'description': f'Fixed import code. Writes: {writes[t]}',
             'input_schema': {'type': 'object', 'properties': {'source_id': {'type': 'string', 'enum': ids}},
                              'required': ['source_id'], 'additionalProperties': False}}
            for t, ids in out.items()]


def _counts(c):
    n = {r['l']: r['n'] for r in engine.q(c, 'MATCH (x) RETURN labels(x)[0] AS l, count(x) AS n')}
    r = {r['t']: r['n'] for r in engine.q(c, 'MATCH ()-[x]->() RETURN type(x) AS t, count(x) AS n')}
    return n, r


def _diff(before, after):
    return {k: after[k] - before.get(k, 0) for k in sorted(after) if after[k] != before.get(k, 0)}


class Session:
    """One import store and what each tool added to it, per source."""

    def __init__(self, run_id):
        self.run, self.c, self.added = run_id, engine.connect(':memory:'), {}
        self.allowed = {s['source_id']: s['mapping']['tool'] for _, s in approved(run_id)}

    def call(self, name, args):
        if name not in tools.IMPORTS:
            raise tools.Refused(f'{name}: not an import tool of this builder')
        if not isinstance(args, dict) or set(args) != {'source_id'}:
            raise tools.Refused(f'{name}: pass exactly one argument, source_id')
        sid = args['source_id']
        if self.allowed.get(sid) != name:
            raise tools.Refused(f'{name}: {sid!r} is not a source the owner approved for this tool')
        if sid in self.added:
            raise tools.Refused(f'{name}: {sid} is already imported in this run')
        before = _counts(self.c)
        result = tools.IMPORTS[name](self.c, self.run, sid)
        after = _counts(self.c)
        self.added[sid] = {'tool': name, 'lock': result.get('lock'), 'nodes': _diff(before[0], after[0]),
                           'rels': _diff(before[1], after[1])}
        return result

    def delta(self):
        """Per source in plan order, whatever order the tools ran in: the same import gives the same bytes."""
        order = [s['source_id'] for _, s in approved(self.run)]
        per = {sid: self.added[sid] for sid in order if sid in self.added}
        return {'run': self.run, 'sources': per,
                'total': {'nodes': sum(sum(x['nodes'].values()) for x in per.values()),
                          'rels': sum(sum(x['rels'].values()) for x in per.values())}}


def _direct(sess, log):
    for _, s in approved(sess.run):
        args = {'source_id': s['source_id']}
        log.append(_logged(sess, 0, 'direct', s['mapping']['tool'], args))


def _logged(sess, turn, via, name, args):
    line = {'turn': turn, 'via': via, 'tool': name, 'input': args}
    try:
        line.update(ok=True, result=sess.call(name, args))
    except tools.Refused as e:
        line.update(ok=False, error=str(e))
    return line


def _loop(sess, log, rows):
    defs = tool_defs(rows)
    brief = [{'need': n['id'], 'what': n['what'], 'source_id': s['source_id'], 'tool': s['mapping']['tool'],
              'url': s['url'], 'licence': s['licence']} for n, s in rows]
    messages = [{'role': 'user', 'content': 'The approved plan, in order (JSON):\n'
                 + json.dumps(brief, indent=1, sort_keys=True, ensure_ascii=False)}]
    if client.is_dry():
        client.seek(sess.run, 'calls', 'import')
    for turn in range(1, MAX_TURNS + 1):
        resp = client.call(sess.run, 'import', IMPORT_MODEL, SYSTEM_IMPORT, messages, tools=defs,
                           max_tokens=IMPORT_MAX_TOKENS, effort='low')
        uses = [b for b in resp.get('content', []) if b.get('type') == 'tool_use']
        if not uses:
            return turn
        messages = messages + [{'role': 'assistant', 'content': resp['content']}]
        results = []
        for u in uses:
            line = _logged(sess, turn, 'model', u['name'], u.get('input'))
            log.append(line)
            results.append({'type': 'tool_result', 'tool_use_id': u['id'], 'is_error': not line['ok'],
                            'content': json.dumps(line['result'], sort_keys=True) if line['ok'] else line['error']})
        messages = messages + [{'role': 'user', 'content': results}]
    raise ImportFailed(f'import: the model was still calling tools after {MAX_TURNS} turns')


def import_(run_id, direct=False):
    rows = approved(run_id)
    if not rows:
        raise ValueError(f'import: nothing in {run_id} has an approved source and mapping')
    d, sess, log, err = runs.folder(run_id), Session(run_id), [], None
    try:
        if direct:
            _direct(sess, log)
        else:
            _loop(sess, log, rows)
    except ImportFailed as e:
        err = str(e)
    missing = [s['source_id'] for _, s in rows if s['source_id'] not in sess.added]
    if missing and not err:
        err = f'import: not imported: {", ".join(missing)}'
    with (d / 'tool-log.jsonl').open('w', encoding='utf-8') as fh:
        for line in log:
            fh.write(json.dumps(line, ensure_ascii=False, sort_keys=True) + '\n')
    lock = {e['id']: e for e in sources.read_lock()}
    runs.write_json(d / 'sources.lock.json', {'sources': [dict(lock[x['lock']], plan_source=sid)
                                                          for sid, x in sess.delta()['sources'].items() if x['lock']]})
    runs.write_json(d / 'graph-delta.json', sess.delta())
    runs.update(run_id, status='import_failed' if err else 'imported', import_via='direct' if direct else 'model')
    if err:
        raise ImportFailed(err)
    return sess


# ---------- check ----------

def _citations(c):
    """Every imported Ingredient, IS_A and CARRIES has src and line that resolve in a locked snapshot; every Recall
    cites its record in the FDA snapshot. Returns (checked, failures)."""
    lock = {e['id']: e for e in sources.read_lock()}
    have = {r['id'] for r in engine.q(c, 'MATCH (s:Source) RETURN s.id AS id')}
    nlines = {k: len(sources.path(e).read_text(encoding='utf-8').split('\n')) for k, e in lock.items()
              if e['parser'] == 'off_taxonomy'}
    fails, checked = [], 0

    def cite(what, src, line):
        if src not in have or src not in nlines:
            return f'{what}: src {src!r} is not a locked taxonomy Source'
        if not isinstance(line, int) or not 1 <= line <= nlines[src]:
            return f'{what}: line {line!r} is not in {lock[src]["file"]}'
        return None

    for r in engine.q(c, 'MATCH (i:Ingredient) RETURN i.id AS id, i.src AS s, i.line AS l ORDER BY id'):
        checked += 1
        fails.append(cite(f'Ingredient {r["id"]}', r['s'], r['l']))
    for t in ('IS_A', 'CARRIES'):
        for r in engine.q(c, f'MATCH (a)-[x:{t}]->(b) RETURN a.id AS a, b.id AS b, x.src AS s, x.line AS l ORDER BY a, b'):
            checked += 1
            fails.append(cite(f'{t} {r["a"]} -> {r["b"]}', r['s'], r['l']))
    records = {}
    for k, e in lock.items():
        if e['parser'] == 'openfda_enforcement':
            records[k] = {x['recall_number'] for x in sources.read_derived(e)}
    for r in engine.q(c, 'MATCH (x:Recall) OPTIONAL MATCH (x)-[ci:CITED_IN]->(s:Source) '
                         'RETURN x.id AS id, collect([s.id, ci.record]) AS cites ORDER BY id'):
        checked += 1
        ok = [s for s, rec in r['cites'] if s in records and rec == r['id'] and rec in records[s]]
        if len(ok) != 1:
            fails.append(f'Recall {r["id"]}: no CITED_IN to a locked record with its recall number')
    return checked, [f for f in fails if f]


def _rebuild():
    """python -m whyform build into a temp folder. Returns (store cursor, export sha256, temp dir, failure or None)."""
    from .. import __main__ as cli, export
    tmp = tempfile.mkdtemp(prefix='whyform-check-')
    saved, cli.STORE = cli.STORE, os.path.join(tmp, 'whyform.rl')
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            cli.build()
        c = engine.connect(cli.STORE)
        out = os.path.join(tmp, 'graph.json')
        export.write(c, out)
        return c, hashlib.sha256(pathlib.Path(out).read_bytes()).hexdigest(), tmp, None
    except SystemExit as e:
        return None, None, tmp, f'rebuild: {e}'
    except Exception as e:  # a faulted input can crash the build; check still writes check.json
        return None, None, tmp, f'rebuild: {type(e).__name__}: {e}'
    finally:
        cli.STORE = saved


CAP = 50  # failure lines listed per part of the store check; the rest are counted
COMPARED_LABELS = ('Ingredient', 'Allergen', 'Recall')
COMPARED_TYPES = ('IS_A', 'CARRIES', 'LISTS', 'UNDECLARED', 'CITED_IN')


def _capped(lines):
    return lines[:CAP] + ([f'... and {len(lines) - CAP} more'] if len(lines) > CAP else [])


def _rows(c):
    """The imported part of a store as comparable rows. Property values are left out of the text, so a failure line
    never repeats FDA free text."""
    out = {}
    for lab in COMPARED_LABELS:
        for r in engine.q(c, f'MATCH (x:{lab}) RETURN x.id AS id, properties(x) AS p'):
            out[f'{lab} {r["id"]}'] = r['p']
    for t in COMPARED_TYPES:
        for r in engine.q(c, f'MATCH (a)-[x:{t}]->(b) RETURN a.id AS a, b.id AS b, properties(x) AS p'):
            out.setdefault(f'{t} {r["a"]} -> {r["b"]}', []).append(r['p'])
    return {k: sorted(v, key=lambda p: json.dumps(p, sort_keys=True, default=str)) if isinstance(v, list) else v
            for k, v in out.items()}


def _store(run_id, rows, sess):
    """The committed store (a copy of whyform.rl) against the snapshots, the lock, this run's approvals and a direct
    import. Returns (summary, failures)."""
    from .. import __main__ as cli
    lock = {e['id']: e for e in sources.read_lock()}
    ok_ids = {tools.lock_id(s['source_id'], s['url']) for _, s in rows}
    tmp = tempfile.mkdtemp(prefix='whyform-store-')
    try:
        shutil.copy(cli.STORE, os.path.join(tmp, 'w.rl'))  # Relate rewrites a store file on open
        c = engine.connect(os.path.join(tmp, 'w.rl'))
        h1 = reader.read(c, reader.load(runs.ROOT), synonyms_ok=True)
        cite = [f'citation: {m["kind"]} {m["fact"]} (src {m["src"]}, line {m["line"]}): {m["why"]}' for m in h1['misses']]
        cite += [f'citation: the {k} snapshot does not match its lock sha256' for k, v in h1['snapshots'].items() if not v]
        comp = [f'completeness: {m["kind"]} {m["fact"]} is stated at src {m["src"]}, line {m["line"]}, and missing'
                for m in h1['completeness']['missing']]
        srcs = []
        for r in engine.q(c, 'MATCH (s:Source) RETURN s.id AS id, properties(s) AS p ORDER BY id'):
            e = lock.get(r['id'])
            if e is None:
                srcs.append(f'store: Source {r["id"]} is not in the lock')
                continue
            srcs += [f'store: Source {r["id"]} {k} is not the locked value' for k in sorted(e)
                     if k not in ('file', 'files', 'derived') and r['p'].get(k) != e[k]]
        cited = {r['s'] for r in engine.q(c, 'MATCH (i:Ingredient) RETURN DISTINCT i.src AS s')}
        cited |= {r['s'] for t in ('IS_A', 'CARRIES') for r in engine.q(c, f'MATCH ()-[x:{t}]->() RETURN DISTINCT x.src AS s')}
        cited |= {r['s'] for r in engine.q(c, 'MATCH (:Recall)-[:CITED_IN]->(s:Source) RETURN DISTINCT s.id AS s')}
        appr = [f'approvals: the store cites source {x}, but {run_id} has no approve line for it and its mapping'
                for x in sorted(cited, key=str) if x not in ok_ids]
        mine, theirs = _rows(c), _rows(sess.c)
        diff = []
        for k in sorted(set(mine) | set(theirs)):
            a, b = mine.get(k), theirs.get(k)
            if b is None:
                diff.append(f'store: {k} is not in a direct import of the approved sources')
            elif a is None:
                diff.append(f'store: a direct import has {k}, the store does not')
            elif a != b:
                keys = sorted({x for p in (a if isinstance(a, list) else [a]) + (b if isinstance(b, list) else [b]) for x in p})
                diff.append(f'store: {k} differs from a direct import (fields {", ".join(keys)})')
        del c
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    fails = _capped(cite) + _capped(comp) + srcs + appr + _capped(diff)
    summary = {'facts_checked': h1['checked'], 'facts_confirmed': h1['confirmed'], 'rule': h1['rule'],
               'completeness': {'expected': h1['completeness']['expected'], 'found': h1['completeness']['found']},
               'sources_match_lock': not srcs, 'cited_sources_approved': not appr, 'matches_direct_import': not diff,
               'failures': len(cite) + len(comp) + len(srcs) + len(appr) + len(diff)}
    return summary, fails


def check(run_id):
    d, fails = runs.folder(run_id), []
    rows = approved(run_id)
    sess = Session(run_id)
    for _, s in rows:  # the same tools again, directly: deterministic, so the graph delta must match
        try:
            sess.call(s['mapping']['tool'], {'source_id': s['source_id']})
        except (tools.Refused, ValueError) as e:  # ValueError: a snapshot that no longer matches its lock
            fails.append(f'import: {e}')
    delta_ok = (d / 'graph-delta.json').exists() and runs.read_json(d / 'graph-delta.json') == sess.delta()
    if not delta_ok:
        fails.append('graph delta: a direct import does not give the committed graph-delta.json')
    checked, cfails = _citations(sess.c)
    fails += cfails
    store, sfails = _store(run_id, rows, sess)
    fails += sfails

    c, sha, tmp, rfail = _rebuild()
    try:
        rebuilt = sha == hashlib.sha256(EXPORT.read_bytes()).hexdigest()
        if rfail:
            fails.append(rfail)
        elif not rebuilt:
            fails.append('rebuild: the export does not match docs/data/graph.json')
        pk = pack.load()
        if not c:  # the rebuild failed: bind the pack to the committed store instead
            from .. import __main__ as cli
            shutil.copy(cli.STORE, os.path.join(tmp, 'committed.rl'))
            c = engine.connect(os.path.join(tmp, 'committed.rl'))
        pfails = pack.check(pk, c)
        fails += [f'pack: {f}' for f in pfails]
        facts = {r['k'] for r in engine.q(c, 'MATCH (f:Fact) RETURN DISTINCT f.key AS k')} if c else set()
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    claim_ids = {cl['id'] for cl in pk['claims']}
    bfails = []
    for _, s in rows:
        m = s['mapping']
        bfails += [f'plan: {s["source_id"]} feeds fact {f}, which no product has' for f in m['feeds_facts'] if f not in facts]
        bfails += [f'plan: {s["source_id"]} names line {x}, which is not in the pack' for x in m['used_by_claims']
                   if x not in claim_ids]
    fails += bfails
    out = {'run': run_id, 'passed': not fails,
           'import': {'sources': [s['source_id'] for _, s in rows], 'graph_delta_matches': delta_ok},
           'citations': {'checked': checked, 'failures': len(cfails)},
           'store': store,
           'pack': {'claims': len(pk['claims']), 'failures': len(pfails)},
           'plan_binding': {'mappings': len(rows), 'failures': len(bfails)},
           'rebuild': {'matches_committed_export': rebuilt and not rfail},
           'failures': fails}
    runs.write_json(d / 'check.json', out)
    runs.update(run_id, status='complete' if not fails else 'check_failed')
    return out


# ---------- replay ----------

RECORDINGS = ('brief.json', 'run.json', 'approvals.jsonl', 'calls', 'fetches')


def replay(run_id):
    """Rerun plan, import and check from the recordings, offline, in a temp folder. Returns the files that differ."""
    src = runs.folder(run_id)
    committed = runs.read_json(src / 'plan.json')
    passes = runs.read_json(src / 'run.json').get('revisions', [])
    versions = sorted(src.glob('plan.v*.json'), key=lambda p: int(p.stem.split('.v')[1]))
    if len(versions) != len(passes):
        raise ValueError(f'replay: {run_id} has {len(versions)} plan.vN.json files but run.json records '
                         f'{len(passes)} revise passes')
    tmp, saved, was_dry = pathlib.Path(tempfile.mkdtemp(prefix='whyform-replay-')), runs.RUNS, client.DRY
    try:
        dst = tmp / run_id
        dst.mkdir()
        for name in RECORDINGS:
            p = src / name
            if p.is_dir():
                shutil.copytree(p, dst / name)
            elif p.exists():
                shutil.copy(p, dst / name)
        if (saved / 'approved-sources.json').exists():
            shutil.copy(saved / 'approved-sources.json', tmp / 'approved-sources.json')
        runs.RUNS, client.DRY = tmp, True
        client.reset_cursor(run_id)
        with contextlib.redirect_stdout(io.StringIO()):
            if committed.get('proposed_by') == 'builder':
                plan.template(run_id)
            else:
                plan.plan(run_id)
                for r in passes:  # each --revise pass, fed only the approval lines that existed when it ran
                    plan.plan(run_id, revise=True, upto=r['approvals_lines'])
            recorded_import = any(runs.read_json(p).get('step') == 'import' for p in (dst / 'calls').glob('*.json'))
            try:
                import_(run_id, direct=not recorded_import)
            except ImportFailed:
                pass  # a failed import is compared as it was committed
            check(run_id)
        names = [v.name for v in versions] + list(COMPARED)
        return [f for f in names if not (dst / f).exists() or not (src / f).exists()
                or (src / f).read_bytes() != (dst / f).read_bytes()]
    finally:
        runs.RUNS, client.DRY = saved, was_dry
        client.reset_cursor(run_id)
        shutil.rmtree(tmp, ignore_errors=True)
