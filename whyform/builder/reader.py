"""The second reader of eval/PREREG-builder.md H1, written from that text alone. It does not call the importer and
does not import whyform.off or whyform.sources.

  A block is the run of lines that starts at the cited line (1-based) and ends before the next blank line.
  An id from a name: the language code, a colon, then the name trimmed, lowercased, each run of whitespace one hyphen.
  Ingredient node: the first line of its block of the form `xx: Name, ...` gives its id from the first name.
  IS_A edge: the block holds a `< xx:Name` line whose id is the parent's id.
  CARRIES edge: the block holds an `allergens:xx:` line that lists the allergen id.
  Diet property: the block holds a `vegan:xx:` or `vegetarian:xx:` line with the same value.
  Recall field: the snapshot record with that recall number holds the same value in that field (for openFDA, the
  committed derived record, which keeps every field a Recall node has).

Clarification 3 adds completeness: for every Ingredient with src "off", each allergen on an `allergens:xx:` line of its
cited block needs a CARRIES edge, and each `<` parent line an IS_A edge. A node's cited block starts at its name line
and the `<` lines sit above it, so parent lines are read from the whole stanza that holds the cited line (a reading,
stated in results/BUILDER.md). Each fact cites its own src and line: an edge is read at the edge's line."""
import hashlib, json, re
from pathlib import Path

NAME = re.compile(r'([a-z]{2}(?:_[a-z]+)?):(.*)$')
PARENT = re.compile(r'<\s*([a-z]{2}(?:_[a-z]+)?):(.*)$')
DIET = ('vegan', 'vegetarian')
RECALL_KEY = {'id': 'recall_number'}  # node field -> snapshot field; every other field has the same name
DERIVED = {'has_list'}  # computed from the printed list, not a snapshot field: not a recall fact for H1


def name_id(lang, name):
    return f'{lang}:' + re.sub(r'\s+', '-', name.strip().lower())


def load(root):
    """Every locked snapshot: {id: {'parser', 'file', 'sha_ok', 'lines' or 'records'}}."""
    root = Path(root)
    out = {}
    for e in json.loads((root / 'data' / 'sources.lock.json').read_text(encoding='utf-8'))['sources']:
        f = e.get('derived', e)  # openFDA: the committed derived file; its verbatim records are not committed
        raw = (root / 'data' / 'sources' / f['file']).read_bytes()
        s = {'parser': e['parser'], 'file': f['file'], 'sha_ok': hashlib.sha256(raw).hexdigest() == f['sha256']}
        if e['parser'] == 'off_taxonomy':
            s['lines'] = raw.decode('utf-8', errors='replace').split('\n')
        elif e['parser'] == 'openfda_enforcement':
            s['records'] = {}
            for r in json.loads(raw):
                s['records'].setdefault(r.get('recall_number'), []).append(r)
        out[e['id']] = s
    return out


def block(lines, line):
    if not isinstance(line, int) or isinstance(line, bool) or not 1 <= line <= len(lines):
        return None
    out = []
    for x in lines[line - 1:]:
        if not x.strip():
            break
        out.append(x)
    return out


def stanza(lines, line):
    start = line
    while start > 1 and lines[start - 2].strip():
        start -= 1
    return block(lines, start)


def first_name_id(b):
    for x in b:
        m = NAME.match(x)
        if m:
            return name_id(m.group(1), m.group(2).split(',')[0])
    return None


def parent_ids(b):
    return [name_id(m.group(1), m.group(2)) for m in map(PARENT.match, b) if m]


def listed(b, prop):
    """Values on `prop:xx:` lines of the block, each comma-separated value trimmed."""
    out = []
    for x in b:
        m = re.match(rf'{prop}:[a-z]{{2}}(?:_[a-z]+)?:(.*)$', x)
        if m:
            out += [v.strip() for v in m.group(1).split(',') if v.strip()]
    return out


def synonyms(lines):
    """{entry id: every id from a name on its stanza's name lines} for each stanza of a taxonomy snapshot."""
    out, i = {}, 1
    while i <= len(lines):
        b = block(lines, i) or []
        ids = [name_id(m.group(1), n) for m in map(NAME.match, b) if m for n in m.group(2).split(',') if n.strip()]
        if ids:
            out.setdefault(first_name_id(b), set()).update(ids)
        i += len(b) + 1
    return out


def read(c, snaps, synonyms_ok=False):
    """Every fact in the store c (a cursor), checked against the snapshots. Returns the counts and every miss.

    synonyms_ok=False is the preregistered rule: a `<` line must give the parent's own id. synonyms_ok=True is the
    reading added after the first run (eval/PREREG-builder.md, note of 8 Dec 2026): a `<` line may give any name of the
    parent's own stanza, and a `<` name that is no stanza's name is not expected to have an edge."""
    from .. import engine
    misses, checked = [], {'Ingredient': 0, 'IS_A': 0, 'CARRIES': 0, 'diet': 0, 'Recall field': 0}
    expected = found = 0
    missing = []

    def tax(src):
        s = snaps.get(src)
        return s['lines'] if s and 'lines' in s else None

    def miss(kind, fact, src, line, why):
        misses.append({'kind': kind, 'fact': fact, 'src': src, 'line': line, 'why': why})

    def cited(kind, fact, src, line):
        lines = tax(src)
        if lines is None:
            miss(kind, fact, src, line, f'src {src!r} is not a locked taxonomy snapshot')
            return None
        b = block(lines, line)
        if not b:
            miss(kind, fact, src, line, 'the cited line starts no block in the snapshot')
        return b

    q = lambda cy: engine.q(c, cy)
    nodes = q('MATCH (i:Ingredient) RETURN i.id AS id, i.src AS src, i.line AS line, i.vegan AS vegan, '
              'i.vegetarian AS vegetarian ORDER BY id')
    isa = q('MATCH (a:Ingredient)-[x:IS_A]->(b) RETURN a.id AS a, b.id AS b, x.src AS src, x.line AS line ORDER BY a, b')
    carries = q('MATCH (a:Ingredient)-[x:CARRIES]->(b) RETURN a.id AS a, b.id AS b, x.src AS src, x.line AS line '
                'ORDER BY a, b')
    have_isa = {(r['a'], r['b']) for r in isa}
    have_car = {(r['a'], r['b']) for r in carries}
    syn = synonyms(tax('off')) if synonyms_ok and tax('off') else {}
    owners = {}
    for k, ids in syn.items():
        for n in ids:
            owners.setdefault(n, set()).add(k)
    unresolved = 0

    def names_parent(names, parent):
        return any(n == parent or (synonyms_ok and n in syn.get(parent, ())) for n in names)

    for r in nodes:
        checked['Ingredient'] += 1
        b = cited('Ingredient', r['id'], r['src'], r['line'])
        if b is not None and b:
            got = first_name_id(b)
            if got != r['id']:
                miss('Ingredient', r['id'], r['src'], r['line'], f'the first name line gives {got!r}')
        for d in DIET:
            if r[d] is None:
                continue
            checked['diet'] += 1
            if not b or r[d] not in listed(b, d):
                miss('diet', f'{r["id"]} {d}={r[d]}', r['src'], r['line'], f'no {d}:xx: line with that value')
        if r['src'] == 'off' and b:
            want = [('CARRIES', {a}, a) for a in listed(b, 'allergens')]
            for p in parent_ids(stanza(tax('off'), r['line'])):
                targets = ({p} | owners.get(p, set())) & set(syn) if synonyms_ok else {p}
                if targets:
                    want.append(('IS_A', targets, p))
                else:
                    unresolved += 1
            for t, targets, other in want:
                expected += 1
                if any((r['id'], x) in (have_car if t == 'CARRIES' else have_isa) for x in targets):
                    found += 1
                else:
                    missing.append({'kind': t, 'fact': f'{r["id"]} -> {other}', 'src': 'off', 'line': r['line']})
    for kind, rows in (('IS_A', isa), ('CARRIES', carries)):
        for r in rows:
            checked[kind] += 1
            b = cited(kind, f'{r["a"]} -> {r["b"]}', r['src'], r['line'])
            if b and not (names_parent(parent_ids(b), r['b']) if kind == 'IS_A' else r['b'] in listed(b, 'allergens')):
                miss(kind, f'{r["a"]} -> {r["b"]}', r['src'], r['line'],
                     'no `<` line in the block names the parent' if kind == 'IS_A' else 'no allergens line lists it')

    for r in q('MATCH (x:Recall) OPTIONAL MATCH (x)-[ci:CITED_IN]->(s:Source) '
               'RETURN properties(x) AS p, s.id AS src, ci.record AS record ORDER BY x.id'):
        p = r['p']
        s = snaps.get(r['src'])
        recs = (s or {}).get('records', {}).get(p.get('id'), [])
        for k in sorted(set(p) - DERIVED):
            checked['Recall field'] += 1
            fact = f'Recall {p.get("id") or "(empty recall number)"} {k}'
            if r['record'] != p.get('id') or 'records' not in (s or {}):
                miss('Recall field', fact, r['src'], r['record'], 'no CITED_IN to a locked record with its recall number')
            elif len(recs) != 1:
                miss('Recall field', fact, r['src'], r['record'], f'{len(recs)} snapshot records have that recall number')
            elif RECALL_KEY.get(k, k) not in recs[0] or recs[0][RECALL_KEY.get(k, k)] != p[k]:
                miss('Recall field', fact, r['src'], r['record'], 'the record does not hold the same value in that field')

    n = sum(checked.values())
    return {'checked': n, 'confirmed': n - len(misses), 'by_kind': checked, 'misses': misses,
            'completeness': {'expected': expected, 'found': found, 'missing': missing, 'parent_names_with_no_entry': unresolved},
            'rule': 'synonyms' if synonyms_ok else 'preregistered',
            'snapshots': {k: v['sha_ok'] for k, v in sorted(snaps.items())}}
