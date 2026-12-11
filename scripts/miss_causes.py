"""Why the taxonomy walk misses declared allergens on the real bars (results/catalogue.json, miss_rate.missed_walk).

  python scripts/miss_causes.py     writes results/miss-causes.json

Same population and walk as eval/run_catalogue.py miss_rate: bars with declared allergens and src original, raw
recipes, base taxonomy. Each missed (bar, declared allergen) pair gets exactly one cause, tested in this order:
  (c) no_carrier: no ingredient in the taxonomy carries the declared tag, so no listed id can be its source
      (label-only text such as fr:avoine, or a tag no ingredient carries).
  (a) dropped_ids: the bar listed ids that are not in the taxonomy (listed > kept), so a dropped id may be the source.
      Dropped ids are not stored per bar, only the listed count, so this is the rule.
  (b) taxonomy_gap: every listed id is in the taxonomy and some ingredient carries the tag, but no listed id or
      ancestor does. A "may contain" trace also lands here: traces are not stored.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, 'eval'))
import run_catalogue as rc  # noqa: E402
from whyform import catalogue, engine  # noqa: E402

OUT = os.path.join(ROOT, 'results', 'miss-causes.json')
ORDER = ['dropped_ids', 'taxonomy_gap', 'no_carrier']


def causes(m, products):
    memo, counts, declared = {}, dict.fromkeys(ORDER, 0), 0
    carried = {x.strip() for r in m.tax.values() if r['al'] for x in r['al'].split(',')}
    for p in products:
        if not p['declared_allergens'] or p['src'] != 'original':
            continue
        ids = list(dict.fromkeys(p['recipe']))
        walk = {x.strip() for i in ids if rc.nearest(m, i, memo).get('al') for x in rc.nearest(m, i, memo)['al'].split(',')}
        for a in p['declared_allergens']:
            declared += 1
            if a in walk:
                continue
            counts['no_carrier' if a not in carried else 'dropped_ids' if p['listed'] > len(ids) else 'taxonomy_gap'] += 1
    return counts, declared


def main():
    with open(catalogue.BARS, encoding='utf-8') as fh:
        products = json.load(fh)['products']
    m = rc.Model(engine.q(catalogue.open_store(), rc.TAX_Q), [], [])
    counts, declared = causes(m, products)
    with open(os.path.join(ROOT, 'results', 'catalogue.json'), encoding='utf-8') as fh:
        want = json.load(fh)['miss_rate']
    total = sum(counts.values())
    assert (total, declared) == (want['missed_walk'], want['declared']), (total, declared, want)
    out = {'source': 'data/catalogue/bars.json and whyform.rl; population and walk as results/catalogue.json miss_rate',
           'declared': declared, 'missed_walk': total, 'counts': counts,
           'rules': {'dropped_ids': 'every tag the walk misses, some ingredient carries it, and the bar listed ids not in '
                                    'the taxonomy (listed > kept); dropped ids are not stored per bar',
                     'taxonomy_gap': 'some ingredient carries the tag, every listed id is in the taxonomy, and no listed id '
                                     'or ancestor carries it; traces are not stored, so a trace also lands here',
                     'no_carrier': 'no ingredient in the taxonomy carries the declared tag (tested first)'}}
    with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(out, fh, indent=1)
        fh.write('\n')
    print(f"wrote {OUT}: {total} misses = " + ' + '.join(f'{counts[k]} {k}' for k in ORDER))


if __name__ == '__main__':
    main()
