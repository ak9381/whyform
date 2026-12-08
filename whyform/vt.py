"""Design data from the author's prior work, visual-taxonomy at commit d5b077c (see NOTICE).

fetch-time: extract() reads the listed YAML files from a local git clone at the pinned commit and keeps a curated slice
with the line each record starts on: 7 house palettes, 2 genre palette rules, 12 role cards, the pattern cards,
37 components, 25 tells (names only, used as generator rules) and the provisional section types.
It leaves out everything third-party: page copy, brand names, screenshot paths, site colour sets, critiques of named
sites, checker fields, images, the fonts catalogue and the palettes credited to another creator.
build-time: write() puts the slice in the graph from the committed data/sources/vt/design.json. No network, no git.
"""
import hashlib, json, re, subprocess

COMMIT = 'd5b077c444f28df0e6bc3a9b8c36b81cf8c2ef0a'
FILES = {'palettes': 'data/taste/palettes.yaml', 'genres': 'data/taste/genres.yaml', 'roles': 'data/page-jobs/roles.yaml',
         'patterns': 'data/ui/patterns.yaml', 'components': 'data/ui/components.yaml', 'tells': 'data/taste/tells.yaml',
         'candidates': 'data/anatomy/candidates.yaml'}
# house palettes only: the 5 written for d2c-food plus 2 generic ones for range (never origin: source)
PALETTES = ('indigo-madder', 'turmeric-loom', 'kokum-cream', 'masala-dark', 'chilli-leaf', 'graphite-signal', 'ink-coral')
GENRES = ('d2c-food', 'generic')
KEEP = {  # the fields kept per record; anything else in the files stays out
    'palettes': ('id', 'name', 'origin', 'scheme', 'base_dark', 'base_support', 'accent', 'mood', 'genres', 'india_notes'),
    'genres': ('id', 'name', 'palette'),
    'roles': ('id', 'name', 'description', 'buyer_worries'),
    'patterns': ('id', 'name', 'category', 'problem', 'solution', 'components'),
    'components': ('id', 'name', 'definition', 'a11y'),
    'tells': ('id', 'name'),  # not fix: its examples name third-party sites
    'candidates': ('id', 'kind', 'description'),
}


# ---------- a YAML subset: block lists of maps, flow maps and lists, quoted and plain scalars ----------

def _flow(s, i):
    """Parse one value at s[i:]; return (value, next index). Flow collections, quoted or plain scalars."""
    while s[i] == ' ':
        i += 1
    if s[i] in '[{':
        close, out = ']}'['[{'.index(s[i])], [] if s[i] == '[' else {}
        i += 1
        while True:
            while s[i] in ' ,':
                i += 1
            if s[i] == close:
                return out, i + 1
            if close == '}':
                j = s.index(':', i)
                key = s[i:j].strip()
                out[key], i = _flow(s, j + 1)
            else:
                v, i = _flow(s, i)
                out.append(v)
    if s[i] == "'":
        j, buf = i + 1, ''
        while True:
            k = s.index("'", j)
            buf += s[j:k]
            if s[k + 1:k + 2] == "'":
                buf, j = buf + "'", k + 2
            else:
                return buf, k + 1
    if s[i] == '"':
        j, buf = i + 1, ''
        while s[j] != '"':
            if s[j] == '\\':
                buf += {'n': '\n', 't': '\t'}.get(s[j + 1], s[j + 1])
                j += 2
            else:
                buf += s[j]
                j += 1
        return buf, j + 1
    m = re.compile(r'[^,\]\}]*').match(s, i)  # a plain scalar inside a flow collection ends at , ] or }
    return m.group(0).strip(), m.end()


def scalar(text):
    text = text.strip()
    if not text:
        return None
    if text[0] in '[{\'"':
        return _flow(text + ' ', 0)[0]
    return re.sub(r'\s+#.*$', '', text)


def items(text, top):
    """[(line, dict)] for the block list under the top-level key `top`, line = 1-based line of the item's dash."""
    lines, out, cur, inside = text.split('\n'), [], None, False
    key = fold = None
    for n, raw in enumerate(lines, 1):
        if not raw.strip() or raw.lstrip().startswith('#'):
            continue
        ind = len(raw) - len(raw.lstrip())
        if ind == 0:
            inside = raw.startswith(f'{top}:')
            continue
        if not inside:
            continue
        if ind == 2 and raw.lstrip().startswith('- '):
            body = raw.strip()[2:]
            cur = _flow(body + ' ', 0)[0] if body.startswith('{') else {}
            out.append((n, cur))
            key = fold = None
            if not body.startswith('{'):
                k, v = body.split(':', 1)
                cur[k.strip()] = scalar(v)
            continue
        if ind == 4 and not raw.lstrip().startswith('- '):
            k, v = raw.strip().split(':', 1)
            key, v = k.strip(), v.strip()
            fold = v in ('>-', '>')
            cur[key] = '' if fold else scalar(v)
            continue
        line = raw.strip()
        if fold:  # a folded block scalar: lines joined with spaces
            cur[key] = (cur[key] + ' ' + line).strip()
        elif line.startswith('- '):
            if cur.get(key) is None:
                cur[key] = []
            cur[key].append(scalar(line[2:]))
        elif isinstance(cur.get(key), str):  # a plain scalar continued on the next line
            cur[key] += ' ' + line
    return out


def extract(read):
    """The curated slice. read(path) returns a file's text at COMMIT. Returns (slice, files) with files the
    path, bytes and sha256 of every file read, for the lock."""
    files, data = [], {}
    for kind, path in FILES.items():
        text = read(path)
        raw = text.encode('utf-8')
        files.append({'path': path, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()})
        rows = [{**{k: d[k] for k in KEEP[kind] if d.get(k) not in (None, [], '')}, 'file': path, 'line': n}
                for n, d in items(text, {'palettes': 'palettes', 'genres': 'genres'}.get(kind, kind))]
        if kind == 'palettes':
            rows = [r for r in rows if r['id'] in PALETTES]
            assert all(r['origin'] == 'house' for r in rows) and len(rows) == len(PALETTES)
        elif kind == 'genres':
            rows = [r for r in rows if r['id'] in GENRES]
        elif kind == 'candidates':
            rows = [r for r in rows if r['kind'] == 'section_type']
        data[kind] = rows
    note = ('Curated slice of github.com/ak9381/visual-taxonomy at ' + COMMIT + ' (prior work by the same author, '
            'Apache-2.0 per NOTICE), extracted by whyform/vt.py. Each record keeps the file and line it starts on. '
            'Left out: third-party text, brand names, screenshot paths, site colour sets, critiques of named sites, '
            'checker fields, images, the fonts catalogue and the palettes credited to another creator.')
    return {'source': 'visual-taxonomy', 'commit': COMMIT, 'note': note, **data}, files


def read_git(repo):
    return lambda path: subprocess.run(['git', '-C', str(repo), 'show', f'{COMMIT}:{path}'], check=True,
                                       capture_output=True).stdout.decode('utf-8')


# ---------- build (offline, from the committed slice) ----------

def write(c, q, slice_path, sections_path, choice_path, src='vt'):
    """Palette, Genre, Component and Tell nodes; role cards and pattern cards on the existing Role and Pattern nodes;
    the candidate flag on provisional pattern ids; Whyform's taste-to-palette choice. Returns (nodes, rels) created."""
    with open(slice_path, encoding='utf-8') as fh:
        d = json.load(fh)
    with open(sections_path, encoding='utf-8') as fh:
        cands = json.load(fh)['candidates']  # Whyform pattern id -> the prov- id it was stripped from
    with open(choice_path, encoding='utf-8') as fh:
        choice = json.load(fh)
    cite = lambda r: {'src': src, 'file': r['file'], 'line': r['line']}
    genres = [{'id': g['id'], 'name': g['name'], 'palette_rule': g['palette'], **cite(g)} for g in d['genres']]
    pals = [{'id': p['id'], 'name': p['name'], 'scheme': p['scheme'], 'mood': p['mood'], 'india_notes': p.get('india_notes', []),
             **{f'{k}{s}': p[k][f] for k in ('base_dark', 'base_support', 'accent') for s, f in (('', 'hex'), ('_name', 'name'))},
             'neutral': p['id'] == choice['neutral'], **cite(p)} for p in d['palettes']]
    comps = [{'id': x['id'], 'name': x['name'], 'definition': x['definition'], 'a11y': x.get('a11y', []), **cite(x)}
             for x in d['components']]
    tells = [{'id': t['id'], 'name': t['name'], **cite(t)} for t in d['tells']]
    q(c, 'UNWIND $r AS r CREATE (x:Genre) SET x = r', r=genres)
    q(c, 'UNWIND $r AS r CREATE (x:Palette) SET x = r', r=pals)
    q(c, 'UNWIND $r AS r CREATE (x:Component) SET x = r', r=comps)
    q(c, 'UNWIND $r AS r CREATE (x:Tell) SET x = r', r=tells)
    fg = [{'p': p['id'], 'g': g} for p in d['palettes'] for g in p['genres'] if g in {x['id'] for x in genres}]
    q(c, 'UNWIND $e AS e MATCH (p:Palette {id: e.p}), (g:Genre {id: e.g}) CREATE (p)-[:FOR_GENRE]->(g)', e=fg)
    q(c, 'UNWIND $r AS r MATCH (x:Role {id: r.id}) SET x.name = r.name, x.description = r.description, '
         'x.buyer_worries = r.buyer_worries, x.src = $s, x.file = r.file, x.line = r.line', r=d['roles'], s=src)
    q(c, 'UNWIND $r AS r MATCH (x:Pattern {id: r.id}) SET x.name = r.name, x.category = r.category, x.problem = r.problem, '
         'x.solution = r.solution, x.canonical = true, x.src = $s, x.file = r.file, x.line = r.line', r=d['patterns'], s=src)
    uses = [{'p': p['id'], 'k': k} for p in d['patterns'] for k in p.get('components', [])]
    made = q(c, 'UNWIND $e AS e MATCH (p:Pattern {id: e.p}), (k:Component {id: e.k}) CREATE (p)-[:USES_COMPONENT]->(k) '
                'RETURN count(*) AS n', e=uses)[0]['n']
    by_id = {x['id']: x for x in d['candidates']}
    q(c, 'UNWIND $r AS r MATCH (x:Pattern {id: r.id}) SET x.canonical = false, x.candidate = r.prov, x.candidate_note = r.note, '
         'x.src = $s, x.file = r.file, x.line = r.line',
      r=[{'id': k, 'prov': v, 'note': by_id[v]['description'], 'file': by_id[v]['file'], 'line': by_id[v]['line']}
         for k, v in sorted(cands.items())], s=src)
    q(c, 'UNWIND $e AS e MATCH (t:TastePole {id: e.pole}), (p:Palette {id: e.palette}) '
         'CREATE (t)-[:SUGGESTS {why: e.why, rank: e.rank}]->(p)',
      e=[{**s, 'rank': i} for i, s in enumerate(choice['suggests'])])
    return len(genres) + len(pals) + len(comps) + len(tells), len(fg) + made  # SUGGESTS is Whyform's choice, not imported
