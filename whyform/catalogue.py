"""A catalogue of real Open Food Facts bars in the Whyform store (see eval/PREREG-catalogue.md).

Catalogue products get only (:Product {catalogue: true})-[:CONTAINS]->(:Ingredient | :Part). Shared supplier parts
are synthetic links on real products: (:Part {id: 'supplier/<id>', supplier: true})-[:CONTAINS]->(:Ingredient).

  python -m whyform.catalogue export [n]   write docs/data/catalogue.json from data/catalogue/bars.json
"""
import atexit, json, os, random, shutil, sys, tempfile
from . import engine
from .claims import CLAIMS, render

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BARS = os.path.join(ROOT, 'data', 'catalogue', 'bars.json')
# lines that read only food facts, plus the product's own gluten-free certificate (real bars never carry one) and its name
FOOD_LINES = [k for k, (_, uses, _) in CLAIMS.items() if set(uses) <= set(engine.FOOD) | {'certified_gluten_free', 'name'}]
q = engine.q


def keep(raw, known):
    """The prereg rule: kept ids exist in the store; a product needs >= 3 kept and >= 80% of its listed ids kept."""
    out = {}
    for p in raw:
        tags, src = p.get('ingredients_original_tags'), 'original'
        if not tags:
            tags, src = p.get('ingredients_tags') or [], 'tags'
        listed = list(dict.fromkeys(tags))
        recipe = [i for i in listed if i in known]
        code = str(p.get('code') or '')
        if code and len(recipe) >= 3 and len(recipe) >= 0.8 * len(listed) and code not in out:
            out[code] = {'code': code, 'name': (p.get('product_name') or '').strip() or code, 'recipe': recipe,
                         'declared_allergens': sorted(set(p.get('allergens_tags') or [])), 'listed': len(listed), 'src': src}
    return [out[k] for k in sorted(out)]


def open_store():
    """A cursor on a temp copy of whyform.rl (Relate rewrites a store file on open)."""
    src = os.path.join(ROOT, 'whyform.rl')
    tmp = tempfile.mkdtemp(prefix='whyform-cat-')
    atexit.register(shutil.rmtree, tmp, ignore_errors=True)  # a run leaves no temp copies
    dst = os.path.join(tmp, 'whyform.rl')
    (shutil.copytree if os.path.isdir(src) else shutil.copy)(src, dst)
    return engine.connect(dst)


def load(c, products, parts=()):
    q(c, "UNWIND $r AS r CREATE (:Product {id: 'off:' + r.code, name: r.name, catalogue: true})",
      r=[{'code': p['code'], 'name': p['name']} for p in products])
    q(c, 'UNWIND $e AS e MATCH (p:Product {id: e.p}), (i:Ingredient {id: e.i}) CREATE (p)-[:CONTAINS]->(i)',
      e=[{'p': 'off:' + p['code'], 'i': i} for p in products for i in dict.fromkeys(p['recipe'])])
    for i in parts:
        q(c, "MATCH (i:Ingredient {id: $i}) CREATE (:Part {id: 'supplier/' + $i, name: $i, supplier: true})-[:CONTAINS]->(i)", i=i)
        q(c, 'MATCH (p:Product {catalogue: true})-[r:CONTAINS]->(:Ingredient {id: $i}) MATCH (s:Part {id: $s}) '
             'DELETE r CREATE (p)-[:CONTAINS]->(s) RETURN count(*) AS n', i=i, s='supplier/' + i)
    return len(products)


def touched(c, change):
    if 'part' in change:
        rows = q(c, 'MATCH (s:Part {id: $s})<-[:CONTAINS]-(p:Product {catalogue: true}) RETURN DISTINCT p.id AS pid ORDER BY pid',
                 s=change['part'])
    else:
        rows = q(c, 'MATCH (x:Ingredient {id: $x})<-[:IS_A*0..8]-(:Ingredient)<-[:CONTAINS*1..2]-(p:Product {catalogue: true}) '
                    'RETURN DISTINCT p.id AS pid ORDER BY pid', x=change['node'])
    return [r['pid'] for r in rows]


def facts(c, pids):
    """{pid: food facts shaped like engine.food_facts}. Nearest ancestor per property; at equal depth the
    alphabetically smallest value wins (the prereg tie rule)."""
    rows = q(c, 'UNWIND $pids AS pid MATCH (p:Product {id: pid})-[:CONTAINS*1..2]->(i:Ingredient) '
                'MATCH path=(i)-[:IS_A*0..8]->(a:Ingredient) '
                'RETURN DISTINCT pid, i.id AS i, a.allergens AS al, a.vegan AS ve, a.vegetarian AS vg, length(path) AS d',
             pids=list(pids))
    best, ings = {pid: {} for pid in pids}, {pid: set() for pid in pids}
    for r in rows:
        ings[r['pid']].add(r['i'])
        for col, key in (('al', 'allergens'), ('ve', 'vegan'), ('vg', 'vegetarian')):
            if r[col]:
                b, k = best[r['pid']], (r['i'], key)
                b[k] = min(b.get(k, (r['d'], r[col])), (r['d'], r[col]))
    out = {}
    for pid in pids:
        near = {k: v for k, (_, v) in best[pid].items()}
        f = {'allergens': sorted({x.strip() for (i, k), v in near.items() if k == 'allergens' for x in v.split(',')})}
        for key in ('vegan', 'vegetarian'):
            vals = {near.get((i, key)) for i in ings[pid]}
            f[key] = 'no' if 'no' in vals else ('yes' if vals == {'yes'} else 'maybe')
        out[pid] = f
    return out


def lines(f, name):
    """The 8 food-only lines. They read nothing but allergens, vegan and vegetarian, so food facts suffice."""
    return {k: render(k, f, name) for k in FOOD_LINES}


def apply(c, change):
    """Apply one change and return the change that undoes it.
    {'node': id, 'set': {'allergens' | 'vegan': value or None}}, or {'part': 'supplier/..', 'swap': old, 'with': new}."""
    if 'part' in change:
        if not q(c, 'MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', i=change['with']):  # refuse before deleting
            raise ValueError(f"unknown ingredient {change['with']!r}")
        if change['with'] == change['swap']:  # a no-op swap; its undo is itself
            return dict(change)
        if q(c, 'MATCH (:Part {id: $s})-[:CONTAINS]->(i:Ingredient {id: $i}) RETURN i.id AS id', s=change['part'], i=change['with']):
            raise ValueError(f"{change['with']!r} is already in {change['part']}")  # its undo could not restore both links
        gone = q(c, 'MATCH (:Part {id: $s})-[r:CONTAINS]->(:Ingredient {id: $i}) DELETE r RETURN count(*) AS n',
                 s=change['part'], i=change['swap'])
        if not gone or not gone[0]['n']:
            raise ValueError(f"{change['swap']!r} is not in {change['part']}")
        q(c, 'MATCH (s:Part {id: $s}), (i:Ingredient {id: $i}) CREATE (s)-[:CONTAINS]->(i)', s=change['part'], i=change['with'])
        return {'part': change['part'], 'swap': change['with'], 'with': change['swap']}
    (key, value), = change['set'].items()
    if key not in ('allergens', 'vegan'):
        raise ValueError(f'cannot set {key!r}')
    old = q(c, f'MATCH (i:Ingredient {{id: $i}}) RETURN i.{key} AS v', i=change['node'])
    if not old:
        raise ValueError(f"unknown ingredient {change['node']!r}")
    q(c, f'MATCH (i:Ingredient {{id: $i}}) SET i.{key} = $v', i=change['node'], v=value)
    if key == 'allergens':  # keep CARRIES in step, as load_taxonomy builds it
        q(c, 'MATCH (:Ingredient {id: $i})-[r:CARRIES]->(:Allergen) DELETE r', i=change['node'])
        q(c, 'UNWIND $a AS a MATCH (i:Ingredient {id: $i}) MERGE (x:Allergen {id: a}) CREATE (i)-[:CARRIES]->(x)',
          i=change['node'], a=[a.strip() for a in (value or '').split(',') if a.strip()])
    return {'node': change['node'], 'set': {key: old[0]['v']}}


def cause(c, change, pid):
    """The shortest path from the changed node (or the swapped-in ingredient) to the product, as node ids."""
    x = change.get('node') or change['with']
    # shortcut: two MATCHes, since Relate 1.5 does not name a path over two variable-length segments
    rows = q(c, 'MATCH up=(x:Ingredient {id: $x})<-[:IS_A*0..8]-(i:Ingredient) '
                'MATCH down=(i)<-[:CONTAINS*1..2]-(p:Product {id: $pid}) '
                'RETURN [n IN nodes(up) | n.id] AS a, [n IN nodes(down) | n.id] AS b, length(up) + length(down) AS d '
                'ORDER BY d LIMIT 1', x=x, pid=pid)
    return rows[0]['a'] + rows[0]['b'][1:] if rows else []


def export(n=None, path=os.path.join(ROOT, 'docs', 'data', 'catalogue.json')):
    with open(BARS, encoding='utf-8') as fh:
        bars = json.load(fh)
    prods = list(bars['products'])
    random.Random(13).shuffle(prods)  # sizes are prefixes of the seed 13 shuffle (prereg)
    prods = prods[:n] if n else prods
    count = {}
    for p in prods:
        for i in set(p['recipe']):
            count[i] = count.get(i, 0) + 1
    band = [i for i, k in count.items() if 0.02 * len(prods) <= k <= 0.15 * len(prods)]
    if 'en:pea-protein' in band:  # the US story: a supplier swaps pea protein for whey protein isolate
        demo = {'part': 'en:pea-protein', 'with': 'en:whey-protein-isolate'}
    else:
        part = 'en:coconut-oil' if count.get('en:coconut-oil', 0) >= 10 else max(band, key=lambda i: (count[i], i), default=None)
        demo = {'part': part, 'with': 'en:ghee'}
    out = {'source': bars['source'], 'fetched': bars['fetched'], 'synthetic': bars['synthetic'], 'n': len(prods),
           'products': [[p['code'], p['name'], p['recipe'], p['declared_allergens']] for p in prods], 'demo': demo}
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
    return out


if __name__ == '__main__':
    if sys.argv[1:2] != ['export']:
        raise SystemExit(__doc__)
    out = export(int(sys.argv[2]) if len(sys.argv) > 2 else None)
    print(f"wrote docs/data/catalogue.json: {out['n']} products, demo part {out['demo']['part']}")
