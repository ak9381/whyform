"""The committed source snapshots, their lock file, and one parser per source.

Snapshots live in data/sources/<dir>/ and are listed in data/sources.lock.json with their sha256. The build reads
only these files: it verifies every hash, runs each source's parser and makes no network call. fetch() is the only
code that touches the network, and only scripts/fetch_sources.py (or the builder's fetch tools) calls it.

openFDA is the one exception to "committed verbatim": its records hold free text (reasons, product descriptions, firm
names, addresses). The lock pins the verbatim file's sha256, but that file is gitignored. What is committed is a derived
file (lock entry "derived") with only the fields the build and the recall replay read, made by derive() below.
"""
import datetime, hashlib, json, os, pathlib, re, time, urllib.request
from . import engine, off, vt

ROOT = pathlib.Path(__file__).resolve().parents[1]
DIR = ROOT / 'data' / 'sources'
LOCK = ROOT / 'data' / 'sources.lock.json'
USER_AGENT = 'whyform-fetch/1.0'  # generic: no name, no contact details
OFF_COMMIT = 'ebb4273df717e176456c15b48099d948163df6b9'
FDA_URL = 'https://api.fda.gov/food/enforcement.json'
FDA_SEARCH = 'report_date:[20230101+TO+20261125]+AND+reason_for_recall:"undeclared"'  # eval/PREREG-recalls.md section 2
FDA_PAGE = 1000
FDA_PAUSE_S = 1.0  # polite: one page a second, well under openFDA's no-key limit

SOURCES = {  # fixed facts per source; fetch() adds fetched_at, bytes and sha256 in the lock
    'off': {
        'name': 'Open Food Facts ingredients taxonomy',
        'url': f'https://raw.githubusercontent.com/openfoodfacts/openfoodfacts-server/{OFF_COMMIT}/taxonomies/food/ingredients.txt',
        'pinned': OFF_COMMIT, 'licence': 'ODbL 1.0', 'parser': 'off_taxonomy', 'file': 'off-ingredients/ingredients.txt'},
    'fda': {
        'name': 'openFDA food enforcement reports',
        'url': FDA_URL, 'pinned': f'search={FDA_SEARCH}', 'licence': 'Public domain (openFDA, CC0 1.0)',
        'parser': 'openfda_enforcement', 'file': 'openfda-food-enforcement/records.json'},  # gitignored, see derive()
    'vt': {
        'name': 'visual-taxonomy design data (prior work, same author)', 'url': 'https://github.com/ak9381/visual-taxonomy',
        'pinned': vt.COMMIT, 'licence': 'Apache-2.0 (granted by its author in NOTICE)', 'parser': 'vt_design',
        'file': 'vt/design.json'},
}
OFF_TXT = DIR / SOURCES['off']['file']

FDA_DERIVED = 'openfda-food-enforcement/derived.json'

# Recall properties that may enter the graph. No free text from FDA ever does: not the reason, the product description,
# the firm or the address. The verbatim records are never committed; derive() keeps only what the build and replay read.
RECALL_PROPS = ('id', 'event_id', 'classification', 'report_date', 'has_list')
DERIVED_KEYS = ('recall_number', 'event_id', 'classification', 'report_date', 'has_list', 'tokens', 'undeclared',
                'nut_words', 'sulphite')


# ---------- fetch (network; never called by the build or the tests) ----------

def _get(url):
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def _fetch_off():
    return _get(SOURCES['off']['url'])


def _fetch_fda():
    records, skip, total = [], 0, None
    while total is None or skip < total:
        page = json.loads(_get(f'{FDA_URL}?search={FDA_SEARCH}&limit={FDA_PAGE}&skip={skip}'))
        total = page['meta']['results']['total']
        records += page['results']
        skip += FDA_PAGE
        time.sleep(FDA_PAUSE_S)
    if len(records) != total:
        raise RuntimeError(f'openFDA gave {len(records)} records, its total says {total}')
    records.sort(key=lambda r: (r['recall_number'], json.dumps(r, sort_keys=True)))
    return (json.dumps(records, indent=1, ensure_ascii=False) + '\n').encode('utf-8')


def _fetch_vt():
    """From a local clone of visual-taxonomy ($WHYFORM_VT) at the pinned commit; the lock records every file read."""
    repo = os.environ.get('WHYFORM_VT')
    if not repo:
        raise SystemExit('set WHYFORM_VT to a local clone of github.com/ak9381/visual-taxonomy')
    data, files = vt.extract(vt.read_git(repo))
    return (json.dumps(data, indent=1, ensure_ascii=False) + '\n').encode('utf-8'), {'files': files}


FETCH = {'off': _fetch_off, 'fda': _fetch_fda, 'vt': _fetch_vt}


def fetch(source_id):
    """Download one source into data/sources/ and update its lock entry. Returns the entry."""
    data, extra = FETCH[source_id](), {}
    if isinstance(data, tuple):  # (bytes, extra lock fields), e.g. vt's per-file hashes
        data, extra = data
    path = DIR / SOURCES[source_id]['file']
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)
    if source_id == 'fda':
        extra = {'derived': write_derived(data)}
    entry = {'id': source_id, **SOURCES[source_id],
             'fetched_at': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
             'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), **extra}
    lock = read_lock() if LOCK.exists() else []
    lock = [e for e in lock if e['id'] != source_id] + [entry]
    lock.sort(key=lambda e: list(SOURCES).index(e['id']))
    LOCK.write_text(json.dumps({'sources': lock}, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    return entry


def refetch_fda():
    """Re-download the pinned openFDA query into its gitignored path, check it against the locked sha256, then re-derive
    and check the derived file too. The lock is not changed. Raises ValueError on a mismatch (openFDA edits old records,
    so a later download can differ; the file is kept for a look either way)."""
    e = next(x for x in read_lock() if x['id'] == 'fda')
    data = _fetch_fda()
    raw = DIR / e['file']
    raw.parent.mkdir(parents=True, exist_ok=True)
    raw.write_bytes(data)
    got = hashlib.sha256(data).hexdigest()
    if got != e['sha256']:
        raise ValueError(f'openFDA now gives sha256 {got}, the lock pins {e["sha256"]}; the derived file is not rewritten')
    d = write_derived(data)
    if d != e['derived']:
        raise ValueError(f'the re-derived file has sha256 {d["sha256"]}, the lock says {e["derived"]["sha256"]}')
    return e


# ---------- the derived FDA file ----------

def derive(records, names, ingredients):
    """Per record, only what the build and the recall replay read: ids, class, date, whether a list is printed, its
    tokens, and which fixed allergen, nut and sulphite words the reason names. No FDA free text: a token that maps to a
    taxonomy ingredient (exact name, as recall_rows maps it) is kept as printed; any other token becomes the list of
    WORDS it holds (whole words, after the clarification (a) phrases are removed), which is all the replay reads of it."""
    out = []
    for r in records:
        text, reason = printed_list(r.get('product_description')), r['reason_for_recall']
        toks = [t if names.get(off.norm('en', t)) in ingredients else words_in(t)
                for t in (tokens(text) if text is not None else [])]
        out.append({'recall_number': r['recall_number'], 'event_id': r['event_id'], 'classification': r['classification'],
                    'report_date': r['report_date'], 'has_list': text is not None, 'tokens': toks,
                    'undeclared': [list(x) for x in undeclared(reason)], 'nut_words': nut_words(reason),
                    'sulphite': bool(SULPHITE.search(reason))})
    return out


def write_derived(data):
    """Write the derived file from the verbatim bytes, against the locked taxonomy. Returns its lock fields."""
    tax = next(e for e in read_lock() if e['parser'] == 'off_taxonomy')
    nodes, names = off.parse_cited(path(tax))
    rows = derive(json.loads(data), names, nodes)
    out = ('[\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rows) + '\n]\n').encode('utf-8')
    (DIR / FDA_DERIVED).write_bytes(out)
    return {'file': FDA_DERIVED, 'bytes': len(out), 'sha256': hashlib.sha256(out).hexdigest()}


def read_derived(entry):
    return json.loads(path(entry).read_text(encoding='utf-8'))


# ---------- lock (offline) ----------

def read_lock():
    return json.loads(LOCK.read_text(encoding='utf-8'))['sources']


def path(entry):
    """The committed file the build reads: the derived file when the entry has one, else the snapshot."""
    return DIR / entry.get('derived', entry)['file']


def verify():
    """Every lock entry, after checking its committed file's size and sha256. Raises ValueError on any mismatch."""
    lock = read_lock()
    for e in lock:
        p, f = path(e), e.get('derived', e)
        if not p.exists():
            raise ValueError(f'source {e["id"]}: {p.relative_to(ROOT)} is missing')
        data = p.read_bytes()
        got = hashlib.sha256(data).hexdigest()
        if got != f['sha256'] or len(data) != f['bytes']:
            raise ValueError(f'source {e["id"]}: {p.relative_to(ROOT)} has sha256 {got}, the lock says {f["sha256"]}')
    return lock


# ---------- parsers ----------

def off_taxonomy(c, entry, lock):
    """Ingredient, IS_A and CARRIES, each with src and line (engine.load_taxonomy). Returns (nodes, rels) written."""
    n, e = engine.load_taxonomy(c, str(path(entry)), src=entry['id'])
    carries = engine.q(c, 'MATCH (:Ingredient)-[r:CARRIES {src: $s}]->() RETURN count(r) AS n', s=entry['id'])[0]['n']
    return n, e + carries


MILK = ('milk', 'whey', 'casein', 'caseinate', 'butter', 'cream', 'cheese', 'dairy', 'lactose')
UNDECLARED = {'en:milk': MILK, 'en:gluten': ('wheat',), 'en:eggs': ('egg', 'eggs')}  # PREREG-recalls section 4
NOT_ALLERGEN = ('peanut butter', 'nut butter', 'almond butter', 'cashew butter', 'cocoa butter', 'shea butter',
                'coconut milk', 'almond milk', 'soy milk', 'oat milk', 'rice milk')  # clarification (a)
SULPHITE = re.compile(r'sulfit|sulphit', re.I)  # PREREG-recalls section 4: any form
# Tree nuts (PREREG-recalls section 4): the specific nut words looked for in the reason, chosen before the replay first ran.
NUTS = ('almond', 'almonds', 'cashew', 'cashews', 'pecan', 'pecans', 'walnut', 'walnuts', 'hazelnut', 'hazelnuts',
        'pistachio', 'pistachios', 'macadamia', 'macadamias', 'brazil nut', 'brazil nuts', 'pine nut', 'pine nuts',
        'coconut', 'coconuts')
WORDS = MILK + ('wheat', 'egg', 'eggs') + NUTS  # every word the replay looks for in a printed token
LIST_START = re.compile(r'\bingredients\b:?', re.I)  # clarification (f)
LIST_END = re.compile(r'contains:|allergens:|net wt|upc', re.I)


def strip(text):
    """Lowercased text with the clarification (a) phrases removed."""
    text = text.lower()
    for phrase in NOT_ALLERGEN:
        text = re.sub(rf'\b{phrase}\b', ' ', text)
    return text


def words_in(text):
    """The WORDS in text, whole words after strip(), in WORDS order."""
    t = strip(text)
    return [w for w in WORDS if re.search(rf'\b{w}\b', t)]


def nut_words(reason):
    """The NUTS words in the reason, whole words after strip(), in NUTS order."""
    t = strip(reason)
    return [w for w in NUTS if re.search(rf'\b{w}\b', t)]


def undeclared(reason):
    """[(allergen id, the word that named it)] for FDA's reason text, whole words, ignoring case."""
    text = strip(reason)
    out = []
    for a, words in UNDECLARED.items():
        hit = next((w for w in words if re.search(rf'\b{w}\b', text)), None)
        if hit:
            out.append((a, hit))
    return out


def printed_list(description):
    """The text of the printed ingredient list, or None (PREREG-recalls section 3 and clarification f)."""
    m = LIST_START.search(description or '')
    if not m:
        return None
    rest, depth = description[m.end():], 0
    for i, ch in enumerate(rest):  # an end word inside parentheses does not end the list
        depth += {'(': 1, ')': -1}.get(ch, 0)
        if depth <= 0 and LIST_END.match(rest, i):
            return rest[:i]
    return rest


def _split(text):
    """Split on commas and semicolons outside parentheses."""
    parts, depth, cur = [], 0, ''
    for ch in text:
        depth += {'(': 1, ')': -1}.get(ch, 0)
        if ch in ',;' and depth <= 0:
            parts.append(cur)
            cur, depth = '', 0
        else:
            cur += ch
    return parts + [cur]


def _clean(token):
    token = re.sub(r'\d+(?:\.\d+)?\s*%', '', token.lower()).replace('*', '').strip()
    return token.rstrip('.').strip()


def tokens(text):
    """Tokens of a printed list, in order: the text before a parenthesis, then the parenthesised sub-list's tokens."""
    out = []
    for part in _split(text):
        head, inner, depth, start = '', [], 0, None
        for i, ch in enumerate(part):
            if ch == '(':
                if depth == 0:
                    start = i + 1
                depth += 1
            elif ch == ')' and depth > 0:
                depth -= 1
                if depth == 0:
                    inner.append(part[start:i])
            elif depth == 0:
                head += ch
        if depth > 0:  # an unclosed parenthesis: the rest is its sub-list
            inner.append(part[start:])
        out += [t for t in [_clean(head)] if t]
        for sub in inner:
            out += tokens(sub)
    return out


def recall_rows(records, names, ingredients):
    """The graph rows for derived openFDA records (derive()): recalls, LISTS and UNDECLARED. Pure: no store, no network.

    names maps a name id to an ingredient id (off.parse_cited); a token maps when norm('en', token) is a key whose
    ingredient exists. Exact match only."""
    recalls, lists, undecl = [], [], []
    for r in records:
        recalls.append({'id': r['recall_number'], 'event_id': r['event_id'], 'classification': r['classification'],
                        'report_date': r['report_date'], 'has_list': r['has_list']})
        for pos, tok in enumerate(r['tokens'], 1):
            i = isinstance(tok, str) and names.get(off.norm('en', tok))  # derive() keeps only mapping tokens as text
            if i in ingredients:
                lists.append({'r': r['recall_number'], 'i': i, 'token': tok, 'pos': pos})
        undecl += [{'r': r['recall_number'], 'a': a, 'text': w} for a, w in r['undeclared']]
    return recalls, lists, undecl


def openfda_enforcement(c, entry, lock):
    """Recall nodes, LISTS and UNDECLARED edges, and CITED_IN to the source. Returns (nodes, rels) written."""
    records = read_derived(entry)
    tax = next(e for e in lock if e['parser'] == 'off_taxonomy')
    nodes, names = off.parse_cited(path(tax))
    recalls, lists, undecl = recall_rows(records, names, nodes)
    assert all(set(r) == set(RECALL_PROPS) for r in recalls)
    # one UNWIND per type, after everything else, so earlier ids and the browser's load batches do not move
    engine.q(c, 'UNWIND $r AS r CREATE (:Recall {id: r.id, event_id: r.event_id, classification: r.classification, '
                'report_date: r.report_date, has_list: r.has_list})', r=recalls)
    engine.q(c, 'UNWIND $r AS r MATCH (x:Recall {id: r.id}), (s:Source {id: $s}) CREATE (x)-[:CITED_IN {record: r.id}]->(s)',
             r=recalls, s=entry['id'])
    engine.q(c, 'UNWIND $e AS e MATCH (x:Recall {id: e.r}), (i:Ingredient {id: e.i}) CREATE (x)-[:LISTS {token: e.token, pos: e.pos}]->(i)',
             e=lists)
    engine.q(c, 'UNWIND $e AS e MATCH (x:Recall {id: e.r}), (a:Allergen {id: e.a}) CREATE (x)-[:UNDECLARED {text: e.text}]->(a)',
             e=undecl)
    return len(recalls), len(recalls) + len(lists) + len(undecl)


def vt_design(c, entry, lock):
    """Palettes, genre rules, role and pattern cards, components, tells and the candidate flag (whyform/vt.py)."""
    return vt.write(c, engine.q, path(entry), ROOT / 'data' / 'sections' / 'slice.json', ROOT / 'data' / 'packs' / 'palettes.json',
                    src=entry['id'])


PARSERS = {'off_taxonomy': off_taxonomy, 'openfda_enforcement': openfda_enforcement, 'vt_design': vt_design}
SOURCE_PROPS = ('id', 'name', 'url', 'licence', 'pinned', 'sha256', 'fetched_at', 'bytes', 'parser')


def write_sources(c, lock):
    """Source nodes, one per lock entry. Written before the recall parser, which cites its Source."""
    engine.q(c, 'UNWIND $s AS s CREATE (x:Source) SET x = s', s=[{k: e[k] for k in SOURCE_PROPS} for e in lock])


def write_run(c, lock, counts):
    """The build as a Run: one Approval per source (from the committed lock) and the IMPORTED counts."""
    engine.q(c, 'CREATE (:Run {id: "build", domain: "food", note: $n, status: "complete", scripted: true, '
                'model_calls: 0, models: [], cost_usd: 0.0})',
             n='python -m whyform build: every source from data/sources/, verified against data/sources.lock.json')
    rows = [{'s': e['id'], 'a': f'build:{e["id"]}', 'at': e['fetched_at'], 'n': counts[e['id']][0], 'r': counts[e['id']][1]}
            for e in lock]
    engine.q(c, 'UNWIND $r AS r CREATE (:Approval {id: r.a, kind: "source", decision: "approve", by: "lock file", at: r.at, '
                'note: "Pinned in the committed data/sources.lock.json. Not a decision made in a builder run."})', r=rows)
    engine.q(c, 'UNWIND $r AS r MATCH (x:Run {id: "build"}), (a:Approval {id: r.a}) CREATE (x)-[:DECIDED]->(a)', r=rows)
    engine.q(c, 'UNWIND $r AS r MATCH (a:Approval {id: r.a}), (s:Source {id: r.s}) CREATE (a)-[:OF]->(s)', r=rows)
    engine.q(c, 'UNWIND $r AS r MATCH (x:Run {id: "build"}), (s:Source {id: r.s}) CREATE (x)-[:IMPORTED {nodes: r.n, rels: r.r}]->(s)',
             r=rows)
