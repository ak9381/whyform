"""The twelve seeded faults of eval/PREREG-builder.md H3, with the fixed targets of its clarification 2.

Each fault is applied alone to a fresh copy of the repository (tracked files) holding the finished run. Then
`python -m whyform.builder check <run>` runs on the copy, blind: it is not told which fault was applied. Caught means
check.json fails and at least one failure names the faulted item or its rule (`names`, fixed here before any run).
"""
import json, os, pathlib, shutil, subprocess, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from whyform import engine  # noqa: E402
from whyform.builder import reader  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parent.parent
TAXONOMY = pathlib.Path('data/sources/off-ingredients/ingredients.txt')


def copy_repo(dst):
    """The tracked and new (not ignored) files of the working tree: what a clean clone plus this work holds."""
    out = subprocess.run(['git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], cwd=ROOT,
                         capture_output=True, check=True).stdout.decode().split('\0')
    for f in filter(None, out):
        if (ROOT / f).is_file():
            (dst / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / f, dst / f)


def q(c, cy, **p):
    return engine.q(c, cy, **p)


def lines(repo):
    return (repo / TAXONOMY).read_text(encoding='utf-8').split('\n')


def nth_isa(c, b):
    return q(c, 'MATCH (a:Ingredient)-[x:IS_A]->(b:Ingredient) RETURN a.id AS a, b.id AS b, x.src AS src, x.line AS line, '
                'a.line AS aline ORDER BY a, b')[b]


def ingredient(c, b):
    return q(c, 'MATCH (i:Ingredient) RETURN i.id AS id ORDER BY id')[b]['id']


# b is the fault set: 0 the first set (clarification 2), 1 the blind retest (note of 8 Dec 2026, second)
def f1(repo, run, c, b=0):
    e = nth_isa(c, b)
    named = set(reader.parent_ids(reader.stanza(lines(repo), e['aline'])))
    new = [r['id'] for r in q(c, 'MATCH (i:Ingredient) RETURN i.id AS id ORDER BY id')
           if r['id'] != e['a'] and r['id'] not in named][b]
    q(c, 'MATCH (a:Ingredient {id: $a})-[x:IS_A]->(b:Ingredient {id: $b}) DELETE x', a=e['a'], b=e['b'])
    q(c, 'MATCH (a:Ingredient {id: $a}), (b:Ingredient {id: $n}) CREATE (a)-[:IS_A {src: $s, line: $l}]->(b)',
      a=e['a'], n=new, s=e['src'], l=e['line'])
    return f'{e["a"]} -> {e["b"]} now points to {new}', [[f'{e["a"]} -> {new}'], [f'{e["a"]} -> {e["b"]}']]


def f2(repo, run, c, b=0):
    e = q(c, 'MATCH (a:Ingredient)-[x:CARRIES]->(b) RETURN a.id AS a, b.id AS b, a.allergens AS al ORDER BY a, b')[b]
    q(c, 'MATCH (a:Ingredient {id: $a})-[x:CARRIES]->(b {id: $b}) DELETE x', a=e['a'], b=e['b'])
    rest = ', '.join(v.strip() for v in (e['al'] or '').split(',') if v.strip() and v.strip() != e['b'])
    if rest:
        q(c, 'MATCH (a:Ingredient {id: $a}) SET a.allergens = $v', a=e['a'], v=rest)
    else:
        q(c, 'MATCH (a:Ingredient {id: $a}) REMOVE a.allergens', a=e['a'])
    return f'CARRIES {e["a"]} -> {e["b"]} and its allergens value removed', [[f'{e["a"]} -> {e["b"]}']]


def f3(repo, run, c, b=0):
    e, ls = nth_isa(c, b), lines(repo)
    n = e['line'] + len(reader.block(ls, e['line']))
    while not ls[n - 1].strip():
        n += 1
    q(c, 'MATCH (a:Ingredient {id: $a})-[x:IS_A]->(b:Ingredient {id: $b}) SET x.line = $n', a=e['a'], b=e['b'], n=n)
    return f'IS_A {e["a"]} -> {e["b"]} line {e["line"]} set to {n}', [[f'{e["a"]} -> {e["b"]}']]


def f4(repo, run, c, b=0):
    sha = q(c, 'MATCH (s:Source {id: "off"}) RETURN s.sha256 AS h')[0]['h']
    k = -1 if b else 0
    hexd = '0123456789abcdef'
    ch = hexd[(hexd.index(sha[k]) + 1) % 16]
    new = sha[:-1] + ch if b else ch + sha[1:]
    q(c, 'MATCH (s:Source {id: "off"}) SET s.sha256 = $h', h=new)
    return f'Source off sha256 {"last" if b else "first"} character {sha[k]} -> {ch}', [['off', 'sha256']]


def f5(repo, run, c, b=0):
    sid, url = ('invented-2', 'https://example.org/another-invented-source') if b else \
        ('invented', 'https://example.org/invented-source')
    first = ingredient(c, b)
    q(c, 'CREATE (:Source {id: $s, url: $u})', s=sid, u=url)
    q(c, 'MATCH (i:Ingredient {id: $i}) SET i.src = $s', i=first, s=sid)
    return f'Source {sid} added; {first} src set to {sid}', [[sid]]


def f6(repo, run, c, b=0):
    item, lock = ('openfda-food-enforcement', 'fda') if b else ('off', 'off')
    p = run / 'approvals.jsonl'
    rows = p.read_text(encoding='utf-8').splitlines(keepends=True)
    i = next(k for k, raw in enumerate(rows) if raw.strip() and json.loads(raw)['item'] == item
             and json.loads(raw)['decision'] == 'approve')
    p.write_text(''.join(rows[:i] + rows[i + 1:]), encoding='utf-8')
    return f'approvals.jsonl line {i + 1} (approve {item}) removed', [[lock, 'approv'], [item, 'approv']]


def pack_edit(repo, fn):
    p = repo / 'data' / 'packs' / 'food.claims.json'
    pk = json.loads(p.read_text(encoding='utf-8'))
    what = fn(pk)
    p.write_text(json.dumps(pk, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return what


def f7(repo, run, c, b=0):
    fact = 'no_such_fact_2' if b else 'no_such_fact'

    def edit(pk):
        cl = sorted(pk['claims'], key=lambda x: x['id'])[b]
        cl['uses'].append(fact)
        return cl['id']
    cid = pack_edit(repo, edit)
    return f'claim {cid} uses {fact}', [[fact], ['rule 1']]


def f8(repo, run, c, b=0):
    fact = 'no_such_fact_2' if b else 'no_such_fact'

    def edit(pk):
        r = next(x for x in pk['claims'] if x['id'] == 'trust.sources')['render']
        r['template'] = '{' + fact + '} ' + r['template'] if b else r['template'] + ' {' + fact + '}'
    pack_edit(repo, edit)
    return f'trust.sources template names {{{fact}}}', [[fact], ['rule 4']]


def f9(repo, run, c, b=0):
    prop = 'recalling_firm' if b else 'firm'
    rid = q(c, 'MATCH (r:Recall) RETURN r.id AS id ORDER BY id')[b]['id']
    recs = json.loads((repo / 'data' / 'sources' / 'openfda-food-enforcement' / 'records.json').read_text(encoding='utf-8'))
    firm = next(r['recalling_firm'] for r in recs if r['recall_number'] == rid)
    q(c, f'MATCH (r:Recall {{id: $i}}) SET r.{prop} = $f', i=rid, f=firm)
    return f'Recall {rid!r} gets a {prop} property (the record\'s recalling_firm)', [[f'Recall {rid}', prop]]


def f10(repo, run, c, b=0):
    rid = q(c, 'MATCH (r:Recall) WHERE r.has_list RETURN r.id AS id ORDER BY id')[b]['id']
    have = q(c, 'MATCH (r:Recall {id: $i})-[x:LISTS]->(b) RETURN b.id AS b, x.token AS t, x.pos AS p ORDER BY p', i=rid)
    mapped = {h['b'] for h in have}
    new = [r['id'] for r in q(c, 'MATCH (i:Ingredient) RETURN i.id AS id ORDER BY id') if r['id'] not in mapped][b]
    # the edge copies the first real token and position, so only the target is wrong
    q(c, 'MATCH (r:Recall {id: $i}), (b:Ingredient {id: $n}) CREATE (r)-[:LISTS {token: $t, pos: $p}]->(b)',
      i=rid, n=new, t=have[0]['t'], p=have[0]['p'])
    return f'LISTS {rid} -> {new} added', [[rid, new]]


def f11(repo, run, c, b=0):
    old = ingredient(c, b)
    lang, rest = old.split(':', 1)
    new = f'{lang.upper()}:{rest}' if b else old + ' X'
    q(c, 'MATCH (i:Ingredient {id: $i}) SET i.id = $n', i=old, n=new)
    return f'Ingredient {old} renamed {new!r}', [[new]]


def f12(repo, run, c, b=0):
    p = repo / TAXONOMY
    data = bytearray(p.read_bytes())
    k = len(data) // (3 if b else 2)
    data[k] ^= 1
    p.write_bytes(bytes(data))
    return f'byte {k:,} of {TAXONOMY} XOR 1', [['off', 'sha256'], [TAXONOMY.name]]


FAULTS = {1: ('An IS_A edge to the wrong parent', f1), 2: ('A removed allergen property', f2),
          3: ('A citation line shifted by one block', f3), 4: ('A Source with a changed sha256', f4),
          5: ('An invented source URL not in the approvals', f5), 6: ('An approval line removed', f6),
          7: ('A claim bound to a fact that does not exist', f7), 8: ('A template slot naming an undeclared fact', f8),
          9: ('A Recall with a firm name left in a property', f9),
          10: ('A LISTS edge to an ingredient not in the printed list', f10),
          11: ('A non-canonical ingredient id', f11), 12: ('A snapshot byte changed after the lock', f12)}


def caught(check, names):
    """check.json failed and one failure holds every word of one of the names (the faulted item or its rule).
    Returns the line of that failure that holds them."""
    if check is None or check.get('passed'):
        return False, None
    for f in check['failures']:
        for ws in names:
            if all(w in f for w in ws):
                return True, next((x for x in f.split('\n') if all(w in x for w in ws)), f.split('\n')[0])
    return False, None


def trial(n, run_id, runs_rel, tmp, blind=False):
    """Fault n (0 is the unfaulted control) on a fresh copy, then check, blind. Returns the result row."""
    repo = tmp / f'fault-{n}{"-blind" if blind else ""}'
    repo.mkdir()
    copy_repo(repo)
    run = repo / runs_rel / run_id
    what, names = 'none (control)', []
    if n:
        c = engine.connect(str(repo / 'whyform.rl'))
        what, names = FAULTS[n][1](repo, run, c, 1 if blind else 0)
        del c
    (run / 'check.json').unlink(missing_ok=True)  # a check that crashes leaves no check.json: not caught
    env = {k: v for k, v in os.environ.items() if k not in ('ANTHROPIC_API_KEY', 'WHYFORM_RL', 'WHYFORM_BUILDER_DRY')}
    out = subprocess.run([sys.executable, '-m', 'whyform.builder', 'check', run_id, '--runs', str(repo / runs_rel)],
                         cwd=repo, capture_output=True, text=True, env=env)
    check = json.loads((run / 'check.json').read_text()) if (run / 'check.json').exists() else None
    row = {'fault': n, 'name': FAULTS[n][0] if n else 'control', 'applied': what, 'exit': out.returncode,
           'check_passed': bool(check and check['passed'])}
    if n:
        ok, line = caught(check, names)
        row.update(caught=ok, named_by=line)
    shutil.rmtree(repo, ignore_errors=True)
    return row
