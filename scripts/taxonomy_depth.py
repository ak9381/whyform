"""Reproduce the taxonomy-depth figures quoted in the README: how often an allergen or 'not vegan' fact sits only
on an ancestor, so a lookup on the ingredient itself misses it. Reads the committed data/sources/off-ingredients/ingredients.txt.
Writes results/taxonomy-depth.json."""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from whyform.off import parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def nearest(nodes, nid, key):
    if key in nodes[nid]['props']:
        return nodes[nid]['props'][key], 'own'
    seen, stack = set(), list(nodes[nid]['parents'])
    while stack:
        p = stack.pop(0)
        if p in seen or p not in nodes:
            continue
        seen.add(p)
        if key in nodes[p]['props']:
            return nodes[p]['props'][key], 'ancestor'
        stack += nodes[p]['parents']
    return None, None


def main():
    nodes = parse(os.path.join(ROOT, 'data', 'sources', 'off-ingredients', 'ingredients.txt'))
    print(f'{len(nodes)} ingredients, {sum(len(n["parents"]) for n in nodes.values())} parent links')
    out = {}
    for key, want in (('allergens', None), ('vegan', 'no')):
        hits = [nearest(nodes, n, key) for n in nodes]
        hits = [h for h in hits if h[0] and (want is None or h[0] == want)]
        anc = sum(1 for h in hits if h[1] == 'ancestor')
        print(f'{key}{"=" + want if want else ""}: {anc} of {len(hits)} ({anc / len(hits):.1%}) only on an ancestor')
        out[key] = {'ancestor_only': anc, 'total': len(hits), 'share': round(anc / len(hits), 3)}
    with open(os.path.join(ROOT, 'results', 'taxonomy-depth.json'), 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(out, fh, indent=1)
        fh.write('\n')


if __name__ == '__main__':
    main()
