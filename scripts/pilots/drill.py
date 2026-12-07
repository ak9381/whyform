# Exploratory pilot, 7 Dec 2026. Not a measurement.
# Usage: python scripts/pilots/drill.py DIR, where DIR/snaps/*.txt are dated ingredients.txt snapshots.
# Which ingredient-level effective facts moved, and was it an own-property edit, a parent edit, or an ancestor edit?
import sys, json, glob, os, collections
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # the repo root
sys.path.insert(0, ROOT); sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from whyform.off import parse
from pilot_fn import near
S = sys.argv[1]
bars = json.load(open(os.path.join(ROOT, 'data', 'catalogue', 'bars.json')))['products']
cnt = collections.Counter(i for b in bars for i in set(b['recipe']))
prev = None; kinds = collections.Counter(); barhits = collections.Counter()
for path in sorted(glob.glob(os.path.join(S, 'snaps', '*.txt'))):
    nodes = parse(path); m = {}
    if prev:
        pm = {}
        for i in cnt:
            for key in ('allergens', 'vegan', 'vegetarian'):
                a, b = near(prev, i, key, pm), near(nodes, i, key, m)
                if a == b: continue
                if i not in prev: kind = 'id-new-in-taxonomy'
                elif i not in nodes: kind = 'id-removed-or-renamed'
                elif prev[i]['props'].get(key) != nodes[i]['props'].get(key): kind = 'own-property-edit'
                elif set(prev[i]['parents']) != set(nodes[i]['parents']): kind = 'own-parent-edit'
                else: kind = 'ancestor-edit (>=1 hop away)'
                kinds[(kind, key)] += 1; barhits[(kind, key)] += cnt[i]
                print(os.path.basename(path)[:10], key, i, f'{a!r} -> {b!r}', kind, 'bars', cnt[i])
    prev = nodes
print(); [print(k, v, 'ingredient moves;', barhits[k], 'bar-ingredient hits') for k, v in sorted(kinds.items())]
