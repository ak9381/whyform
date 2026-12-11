"""Per-source slices of the committed export (docs/data/graph.json) for the hosted import (app-worker/src/load.js).

  python -m whyform.slices      writes app-worker/slices/{base,off,products,fda}.json and manifest.json,
                                and the same files to docs/data/slices/ for app.html

One slice per import tool's source: off (import_off_taxonomy: Ingredient, Allergen, IS_A, CARRIES), products
(load_products: Product, Part, Fact and their edges) and fda (import_openfda_recalls: Recall, LISTS, UNDECLARED,
CITED_IN), plus base (design data, packs, viewers, the vt source). A relationship goes with the later of its two ends'
slices (base, off, products, fda), so a slice only points at slices loaded before it. Each slice keeps the positions
of its rows in graph.json as runs [start, count], so base plus every slice merges back to graph.json byte for byte.

The manifest gives each slice its sha256 and its node counts by first label and relationship counts by "TYPE From To"
(first labels of the ends): the counts of the
rows relate-db exported, which the hosted load into relate-wasm must give again. python_import is what the Python
import wrote for that source (the build's IMPORTED edge, the same parser `import --direct` runs); the fda slice is
smaller by the export's size guard (recalls without a printed list stay in the store only). Same graph, same bytes."""
import hashlib, json, os, sys
from . import sources

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRAPH = os.path.join(ROOT, 'docs', 'data', 'graph.json')
OUT = os.path.join(ROOT, 'app-worker', 'slices')
DOCS = os.path.join(ROOT, 'docs', 'data', 'slices')  # the same files, served: app.html loads a slice in the tab on each approve
ORDER = ('base', 'off', 'products', 'fda')
TOOL = {'off': 'import_off_taxonomy', 'products': 'load_products', 'fda': 'import_openfda_recalls'}
BY_LABEL = {'Ingredient': 'off', 'Allergen': 'off', 'Product': 'products', 'Part': 'products', 'Fact': 'products',
            'Recall': 'fda'}
NEEDS = {'off': [], 'products': ['off'], 'fda': ['off']}  # tools.py: both refuse until the taxonomy is in the store
CREDIT = ('Ingredient data: Open Food Facts (https://world.openfoodfacts.org), ODbL 1.0 '
          '(https://opendatacommons.org/licenses/odbl/1-0/). Recall data: openFDA, public domain.')


def _slice_of_node(labels, props):
    lab = labels[0]
    if lab == 'Source':
        return props['id'] if props['id'] in TOOL else 'base'
    if lab == 'Approval' and props['id'].startswith('build:'):  # the build's lock-file approval goes with its source
        src = props['id'][len('build:'):]
        return src if src in TOOL else 'base'
    return BY_LABEL.get(lab, 'base')


def _runs(positions):
    out = []
    for p in positions:
        if out and out[-1][0] + out[-1][1] == p:
            out[-1][1] += 1
        else:
            out.append([p, 1])
    return out


def _count(rows, key):
    out = {}
    for r in rows:
        out[key(r)] = out.get(key(r), 0) + 1
    return dict(sorted(out.items()))


def dump(x):
    return json.dumps(x, ensure_ascii=False, separators=(',', ':'))


def split(graph):
    """{slice: {'slice', 'at', 'nodes', 'rels'}} in ORDER."""
    where = {}
    parts = {s: {'slice': s, 'at': {'nodes': [], 'rels': []}, 'nodes': [], 'rels': []} for s in ORDER}
    for i, (labels, props) in enumerate(graph['nodes']):
        s = _slice_of_node(labels, props)
        where[f'{labels[0]}|{props["id"]}'] = s
        parts[s]['at']['nodes'].append(i), parts[s]['nodes'].append([labels, props])
    for i, rel in enumerate(graph['rels']):
        s = max(where[rel[1]], where[rel[2]], key=ORDER.index)
        parts[s]['at']['rels'].append(i), parts[s]['rels'].append(rel)
    for p in parts.values():
        p['at'] = {k: _runs(v) for k, v in p['at'].items()}
    return parts


def merge(parts):
    """The inverse of split: rows back in graph.json order."""
    out = {}
    for k in ('nodes', 'rels'):
        rows = []
        for p in parts:
            pos = [s + j for s, n in p['at'][k] for j in range(n)]
            rows += zip(pos, p[k])
        out[k] = [r for _, r in sorted(rows, key=lambda x: x[0])]
    return out


def build(graph_text):
    """{name: text} for the export's text: one file per slice, plus manifest.json."""
    graph = json.loads(graph_text)
    parts = split(graph)
    imported = {r[2].split('|', 1)[1]: r[3] for r in graph['rels'] if r[0] == 'IMPORTED' and r[1] == 'Run|build'}
    lock = {e['id']: e for e in sources.read_lock()}
    files, man = {}, {'credit': CREDIT, 'graph_sha256': hashlib.sha256(graph_text.encode('utf-8')).hexdigest(), 'slices': {}}
    for s in ORDER:
        text = dump(parts[s]) + '\n'
        files[f'{s}.json'] = text
        entry = {'file': f'{s}.json', 'sha256': hashlib.sha256(text.encode('utf-8')).hexdigest(), 'bytes': len(text.encode('utf-8')),
                 'nodes': _count(parts[s]['nodes'], lambda n: n[0][0]),
                 'rels': _count(parts[s]['rels'], lambda r: f"{r[0]} {r[1].split('|')[0]} {r[2].split('|')[0]}")}
        if s != 'base':
            entry.update(tool=TOOL[s], needs=NEEDS[s])
        if s in lock:
            e = lock[s]
            entry['lock'] = {k: e[k] for k in ('id', 'name', 'url', 'licence', 'sha256')}
            entry['python_import'] = imported.get(s)
            if e['parser'] == 'off_taxonomy':  # the hosted check's line range (steps._citations reads the file itself)
                entry['lock']['lines'] = len(sources.path(e).read_text(encoding='utf-8').split('\n'))
        man['slices'][s] = entry
    files['manifest.json'] = json.dumps(man, ensure_ascii=False, indent=1, sort_keys=True) + '\n'
    return files


def write(out=OUT, graph=GRAPH):
    with open(graph, encoding='utf-8') as fh:
        files = build(fh.read())
    for d in ((out, DOCS) if out == OUT else (out,)):
        os.makedirs(d, exist_ok=True)
        for name, text in files.items():
            with open(os.path.join(d, name), 'w', encoding='utf-8') as fh:
                fh.write(text)
    return files


if __name__ == '__main__':
    for name, text in write(*sys.argv[1:3]).items():
        print(f'{name}: {len(text.encode("utf-8")):,} bytes')
