# Exploratory pilot, 7 Dec 2026. Not a measurement.
# Usage: python scripts/pilots/pilot.py DIR, where DIR/snaps/*.txt are dated ingredients.txt snapshots.
# Exploratory pilot: how do real OFF taxonomy edits move the facts of Whyform's 1000 bars, month to month?
import sys, json, glob, os
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))  # the repo root
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from whyform.off import parse
try:
    from whyform.catalogue import lines
except Exception as e:
    lines = None; print('no render:', e)
S = sys.argv[1]
bars = json.load(open(os.path.join(ROOT, 'data', 'catalogue', 'bars.json')))['products']

from pilot_fn import near, facts  # noqa: E402

used = {i for b in bars for i in b['recipe']}
prev = None
tot = dict(bars=0, lines=0)
print('snapshot | nodes | own-edit nodes (parents/allergen/vegan/vegetarian) | recipe ids missing | bars with a fact change (al/vegan/veg) | lines changed')
for path in sorted(glob.glob(os.path.join(S, 'snaps', '*.txt'))):
    nodes = parse(path); memo = {}
    fs = [facts(nodes, b['recipe'], memo) for b in bars]
    miss = len([i for i in used if i not in nodes])
    if prev:
        pn, pf = prev
        common = set(nodes) & set(pn)
        ep = sum(1 for n in common if set(nodes[n]['parents']) != set(pn[n]['parents']))
        ek = {k: sum(1 for n in common if nodes[n]['props'].get(k) != pn[n]['props'].get(k)) for k in ('allergens', 'vegan', 'vegetarian')}
        ch = [(a, b) for a, b in zip(pf, fs) if a != b]
        ck = {k: sum(1 for a, b in ch if a[k] != b[k]) for k in ('allergens', 'vegan', 'vegetarian')}
        nl = sum(sum(1 for k, v in lines(a, 'x').items() if v != lines(b, 'x')[k]) for a, b in ch) if lines else -1
        tot['bars'] += len(ch); tot['lines'] += nl
        print(os.path.basename(path)[:10], len(nodes), f"+{len(set(nodes)-set(pn))}/-{len(set(pn)-set(nodes))}", ep, ek['allergens'], ek['vegan'], ek['vegetarian'], '| miss', miss, '| bars', len(ch), ck['allergens'], ck['vegan'], ck['vegetarian'], '| lines', nl)
    else:
        print(os.path.basename(path)[:10], len(nodes), '| miss', miss)
    prev = (nodes, fs)
print('total bar-fact changes', tot)
