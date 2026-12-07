"""The Relate graph behind Whyform: build it, grow claims from it, and re-derive claims when a fact changes.

Graph (all in one Relate store):
  (:Ingredient)-[:IS_A]->(:Ingredient)                  Open Food Facts taxonomy, allergens/vegan on any level
  (:Product)-[:CONTAINS]->(:Part)-[:CONTAINS]->(:Ingredient)   the brand's recipe, nested
  (:Fact)-[:DERIVES_FROM]->(:Fact | :Product)            pricing formulas; food facts derive from the recipe
  (:Claim)-[:USES]->(:Fact)                              every generated line, per surface
"""
import json
import relate
from . import pricing
from .claims import CLAIMS, render
from .off import parse

FOOD = ['allergens', 'vegan', 'vegetarian']


def q(c, cypher, /, **params):
    c.execute(cypher, params)
    return c.fetchall()


def connect(path):
    return relate.connect(path).cursor()


# ---------- build ----------

def load_taxonomy(c, off_path):
    nodes = parse(off_path)
    rows = [{'id': n, 'al': v['props'].get('allergens'), 've': v['props'].get('vegan'), 'vg': v['props'].get('vegetarian')}
            for n, v in nodes.items()]
    q(c, 'UNWIND $r AS r CREATE (:Ingredient {id: r.id, allergens: r.al, vegan: r.ve, vegetarian: r.vg})', r=rows)
    edges = [{'a': n, 'b': p} for n, v in nodes.items() for p in v['parents'] if p in nodes]
    q(c, 'UNWIND $e AS e MATCH (a:Ingredient {id: e.a}), (b:Ingredient {id: e.b}) CREATE (a)-[:IS_A]->(b)', e=edges)
    return len(nodes), len(edges)


def add_product(c, product):
    pid = product['id']
    q(c, 'CREATE (:Product {id: $id, name: $name})', id=pid, name=product['name'])
    for item in product['recipe']:
        if isinstance(item, str):
            _contains(c, pid, 'Product', item)
        else:
            part = f"{pid}/{item['part']}"
            q(c, 'MATCH (p:Product {id: $p}) CREATE (p)-[:CONTAINS]->(:Part {id: $id, name: $n})', p=pid, id=part, n=item['part'])
            for ing in item['contains']:
                _contains(c, part, 'Part', ing)
    for k in pricing.BASE:
        q(c, 'CREATE (:Fact {id: $id, product: $p, key: $k, value: $v, base: true})',
          id=f'{pid}:{k}', p=pid, k=k, v=json.dumps(product['pricing'][k]))
    for k, (ins, _) in pricing.DERIVED.items():
        q(c, 'CREATE (:Fact {id: $id, product: $p, key: $k, base: false})', id=f'{pid}:{k}', p=pid, k=k)
    for k, (ins, _) in pricing.DERIVED.items():
        for i in ins:
            q(c, 'MATCH (a:Fact {id: $a}), (b:Fact {id: $b}) CREATE (a)-[:DERIVES_FROM]->(b)', a=f'{pid}:{k}', b=f'{pid}:{i}')
    for k in FOOD:
        q(c, 'MATCH (p:Product {id: $p}) CREATE (:Fact {id: $id, product: $p, key: $k, base: false})-[:DERIVES_FROM]->(p)',
          id=f'{pid}:{k}', p=pid, k=k)
    grow(c, pid, approved=product.get('approved', {}))


def _contains(c, parent_id, label, ing):
    found = q(c, f'MATCH (a:{label} {{id: $a}}), (i:Ingredient {{id: $i}}) CREATE (a)-[:CONTAINS]->(i) RETURN i.id AS id',
              a=parent_id, i=ing)
    if not found:
        raise ValueError(f'unknown ingredient {ing!r}: not in the Open Food Facts taxonomy')


# ---------- derive ----------

def food_facts(c, pid):
    """Walk recipe CONTAINS* then taxonomy IS_A*; the nearest level carrying a property wins per ingredient."""
    rows = q(c, 'MATCH (p:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) '
                'MATCH path=(i)-[:IS_A*0..8]->(a:Ingredient) '
                'RETURN DISTINCT i.id AS i, a.allergens AS al, a.vegan AS ve, a.vegetarian AS vg, length(path) AS d '
                'ORDER BY i, d', p=pid)
    nearest = {}
    for r in rows:
        for col, key in (('al', 'allergens'), ('ve', 'vegan'), ('vg', 'vegetarian')):
            if r[col] and (r['i'], key) not in nearest:
                nearest[(r['i'], key)] = r[col]
    ings = {r['i'] for r in rows}
    allergens = sorted({x.strip() for (i, k), v in nearest.items() if k == 'allergens' for x in v.split(',')})
    out = {'allergens': allergens}
    for key in ('vegan', 'vegetarian'):
        vals = {nearest.get((i, key)) for i in ings}
        out[key] = 'no' if 'no' in vals else ('yes' if vals == {'yes'} else 'maybe')
    return out


def stored_facts(c, pid):
    """Fact values as Python values (stored as JSON text in the graph)."""
    return {r['k']: (json.loads(r['v']) if r['v'] is not None else None)
            for r in q(c, 'MATCH (f:Fact {product: $p}) RETURN f.key AS k, f.value AS v', p=pid)}


def _derived_values(c, pid, only=None):
    return pricing.derive(stored_facts(c, pid), only)


def _save(c, pid, values):
    for k, v in values.items():
        q(c, 'MATCH (f:Fact {id: $id}) SET f.value = $v', id=f'{pid}:{k}', v=json.dumps(v))


# ---------- grow ----------

def grow(c, pid, approved=None):
    """Derive every fact, then write every claim (line) with USES edges to the facts it reads."""
    _save(c, pid, {**_derived_values(c, pid), **food_facts(c, pid)})
    facts = stored_facts(c, pid)
    name = q(c, 'MATCH (p:Product {id: $p}) RETURN p.name AS n', p=pid)[0]['n']
    approved = approved or {}
    for cid, (surface, uses, _) in CLAIMS.items():
        text = render(cid, facts, name)
        is_ok = cid in approved and approved[cid]['value_text'] == text
        q(c, 'CREATE (:Claim {id: $id, product: $p, key: $k, surface: $s, text: $t, shown: $sh, approved: $a})',
          id=f'{pid}:{cid}', p=pid, k=cid, s=surface, t=text, sh=approved[cid]['wording'] if is_ok else text, a=is_ok)
        for u in uses:
            q(c, 'MATCH (cl:Claim {id: $c}), (f:Fact {id: $f}) CREATE (cl)-[:USES]->(f)', c=f'{pid}:{cid}', f=f'{pid}:{u}')


# ---------- edit ----------

def edit(c, pid, change):
    """Apply one change, re-derive only what is reachable, and return the lines that changed, each with its path.

    change: {'fact': key, 'value': v}                      a pricing fact
            {'swap': old_id, 'with': new_id, 'part': name?} an ingredient in the recipe
            {'add': ing_id, 'part': name?}                  a new ingredient
            {'remove': ing_id, 'part': name?}
    """
    before = {r['id']: r for r in q(c, 'MATCH (cl:Claim {product: $p}) RETURN cl.id AS id, cl.text AS text, '
                                        'cl.shown AS shown, cl.approved AS approved', p=pid)}
    old_facts = stored_facts(c, pid)
    if 'fact' in change:
        start = f"{pid}:{change['fact']}"
        if change['fact'] not in pricing.BASE:
            raise ValueError(f"{change['fact']!r} is derived; edit one of {pricing.BASE}")
        q(c, 'MATCH (f:Fact {id: $id}) SET f.value = $v', id=start, v=json.dumps(change['value']))
        reach = {r['k'] for r in q(c, 'MATCH (s:Fact {id: $s})<-[:DERIVES_FROM*1..10]-(d:Fact) RETURN DISTINCT d.key AS k', s=start)}
        new_vals = {k: v for k, v in _derived_values(c, pid, only=reach).items() if k in reach}
    else:
        _rewire(c, pid, change)
        reach = set(FOOD)
        new_vals = food_facts(c, pid)
    _save(c, pid, new_vals)
    new_facts = stored_facts(c, pid)
    changed = sorted(k for k in new_facts if new_facts[k] != old_facts.get(k))
    facts = stored_facts(c, pid)
    name = q(c, 'MATCH (p:Product {id: $p}) RETURN p.name AS n', p=pid)[0]['n']
    hits = q(c, 'MATCH (cl:Claim {product: $p})-[:USES]->(f:Fact) WHERE f.key IN $ks RETURN DISTINCT cl.id AS id, cl.key AS k',
             p=pid, ks=changed)
    out = []
    for h in hits:
        text = render(h['k'], facts, name)
        was = before[h['id']]
        if text == was['text']:
            continue  # its facts moved but the line reads the same: leave it, approved or not
        q(c, 'MATCH (cl:Claim {id: $id}) SET cl.text = $t, cl.shown = $t, cl.approved = false', id=h['id'], t=text)
        out.append({'claim': h['k'], 'before': was['shown'], 'after': text, 'was_approved': was['approved'],
                    'path': why(c, pid, h['k'], change)})
    return {'reachable_facts': sorted(reach), 'changed_facts': changed, 'lines': out,
            'untouched_approved': sorted(v['id'].split(':', 1)[1] for v in before.values()
                                         if v['approved'] and v['id'].split(':', 1)[1] not in {o['claim'] for o in out})}


def _rewire(c, pid, change):
    holder, label = (f"{pid}/{change['part']}", 'Part') if change.get('part') else (pid, 'Product')
    if 'swap' in change or 'remove' in change:
        gone = q(c, f'MATCH (a:{label} {{id: $a}})-[r:CONTAINS]->(i:Ingredient {{id: $i}}) DELETE r RETURN count(*) AS n',
                 a=holder, i=change.get('swap') or change['remove'])
        if not gone or not gone[0]['n']:
            raise ValueError(f"{change.get('swap') or change['remove']!r} is not in {holder}")
    if 'swap' in change or 'add' in change:
        _contains(c, holder, label, change.get('with') or change['add'])


def why(c, pid, claim_key, change):
    """The path from the change to the claim, as node ids."""
    if 'fact' in change:
        rows = q(c, 'MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) MATCH p=(f)-[:DERIVES_FROM*0..10]->(s:Fact {id: $s}) '
                    'RETURN [n IN nodes(p) | n.key] AS path ORDER BY length(p) LIMIT 1',
                 c=f'{pid}:{claim_key}', s=f"{pid}:{change['fact']}")
        return [change['fact']] + list(reversed(rows[0]['path']))[1:] + [claim_key] if rows else [claim_key]
    ing = change.get('with') or change.get('add') or change.get('remove')
    prop = 'allergens' if 'allergens' in CLAIMS[claim_key][1] else 'vegan'
    rows = q(c, f'MATCH p=(i:Ingredient {{id: $i}})-[:IS_A*0..8]->(a:Ingredient) WHERE a.{prop} IS NOT NULL '
                'RETURN [n IN nodes(p) | n.id] AS path ORDER BY length(p) LIMIT 1', i=ing)
    tail = rows[0]['path'] if rows else [ing]
    return [change.get('part') or 'recipe'] + tail + [claim_key]


def lines(c, pid):
    return {r['k']: r['shown'] for r in q(c, 'MATCH (cl:Claim {product: $p}) RETURN cl.key AS k, cl.shown AS shown', p=pid)}
