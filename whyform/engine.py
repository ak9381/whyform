"""The Relate graph behind Whyform: build it, grow claims from it, and re-derive claims when a fact changes.

Graph (all in one Relate store):
  (:Ingredient)-[:IS_A]->(:Ingredient)                  Open Food Facts taxonomy, allergens/vegan on any level
  (:Product)-[:CONTAINS]->(:Part)-[:CONTAINS]->(:Ingredient)   the brand's recipe, nested
  (:Fact)-[:DERIVES_FROM]->(:Fact | :Product)            pricing formulas; food facts derive from the recipe
  (:Claim)-[:USES]->(:Fact)                              every generated line, per surface
  (:Fact)-[:FROM_SOURCE]->(:Source), (:Claim)-[:IN_PACK]->(:Pack)   where food facts come from; the claim pack
  (:Product)-[:COMPETES_WITH]->(:Product)                a hand-entered rival, its recipe walked the same way
  (:Run)-[:PLANNED]->(:Need)-[:MET_BY]->(:Source), (:Run)-[:DECIDED]->(:Approval)-[:OF]->(:Source)   builder runs
  (:Viewer)-[:WORRIES {weight}]->(:Concern)-[:ANSWERED_BY]->(:Claim), (:Concern)-[:SERVES_ROLE]->(:Role)
  (:Client)-[:LEANS {value}]->(:TasteDim)-[:POLE]->(:TastePole)-[:NAMES]->(:Technique)
Role and Technique ids are canonical Iris taxonomy ids.
"""
import json
import math
import re
import os
import unicodedata
import relate
from . import pricing
from .claims import CLAIMS, fill, render
from .off import parse_cited

FOOD = ['allergens', 'vegan', 'vegetarian']
EXTRA = ['review_avg', 'review_count', 'rival_price', 'in_stock']  # editable base facts beside pricing
EDITABLE = pricing.BASE + EXTRA + ['name']
NAME_MAX = 60  # code points
# Control, line or paragraph separators, BOM and bidi overrides: never in a name (JS: NAME_BAD in engine.js, same class).
NAME_BAD = re.compile('[\x00-\x1f\x7f-\x9f\u2028\u2029\ufeff\u202a-\u202e\u2066-\u2069]')
# Unicode White_Space (the JS \p{White_Space} set). A name needs one character outside it that is not a format (Cf) one.
WHITE_SPACE = set('\t\n\x0b\x0c\r \x85\xa0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000')


def visible(v):
    return any(ch not in WHITE_SPACE and unicodedata.category(ch) != 'Cf' for ch in v)


# What each editable fact may hold: (test, plain words). Checked before any write, so a bad value changes nothing.
VALID = {
    'mrp': (lambda v: v > 0, 'a price above 0'),
    'sale_pct': (lambda v: 0 <= v < 100, 'a percent from 0 to under 100'),
    'code_pct': (lambda v: 0 <= v < 100, 'a percent from 0 to under 100'),
    'ship_threshold': (lambda v: v >= 0, 'an amount of 0 or more'),
    'ship_fee': (lambda v: v >= 0, 'an amount of 0 or more'),
    'emi_months': (lambda v: v >= 1 and float(v).is_integer(), 'a whole number of 1 or more'),
    'return_days': (lambda v: v >= 0 and float(v).is_integer(), 'a whole number of 0 or more'),
    'review_avg': (lambda v: 0 <= v <= 5, 'a rating from 0 to 5'),
    'review_count': (lambda v: v >= 0 and float(v).is_integer(), 'a whole number of 0 or more'),
    'rival_price': (lambda v: v > 0, 'a price above 0'),
}
WHOLE = {'emi_months', 'return_days', 'review_count'}


def check_fact(key, v):
    """The value to store for an editable fact, or ValueError in plain words."""
    if key not in EDITABLE:
        raise ValueError(f"{key!r} is derived or unknown; edit one of {EDITABLE}")
    if key == 'name':  # plain text on one line; every surface escapes it where it lands
        v = v.strip(' \t\n\r\f\v') if isinstance(v, str) else ''  # ASCII whitespace only, as the browser
        if not 0 < len(v) <= NAME_MAX or NAME_BAD.search(v) or not visible(v):
            raise ValueError(f'The product name must be 1 to {NAME_MAX} characters on one line. Nothing was changed.')
        return v
    if key == 'in_stock':
        if not isinstance(v, bool):
            raise ValueError('in_stock must be true or false. Nothing was changed.')
        return v
    ok, words = VALID[key]
    if not (isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and ok(v)):
        raise ValueError(f'{key} must be {words}. Nothing was changed.')
    return int(v) if key in WHOLE else v


def q(c, cypher, /, **params):
    c.execute(cypher, params)
    return c.fetchall()


def connect(path):
    return relate.connect(path).cursor()


# ---------- build ----------

def load_taxonomy(c, off_path, src='off'):
    """Ingredient, IS_A and CARRIES from an Open Food Facts taxonomy file. Each carries src (the source id) and line
    (the file line that states it: the name line, the < parent line, the allergens line)."""
    nodes = parse_cited(off_path)[0]
    rows = [{'id': n, 'al': v['props'].get('allergens'), 've': v['props'].get('vegan'), 'vg': v['props'].get('vegetarian'),
             'ln': v['line']} for n, v in nodes.items()]
    q(c, 'UNWIND $r AS r CREATE (:Ingredient {id: r.id, allergens: r.al, vegan: r.ve, vegetarian: r.vg, src: $s, line: r.ln})',
      r=rows, s=src)
    edges = [{'a': n, 'b': p, 'ln': ln} for n, v in nodes.items() for p, ln in zip(v['parents'], v['parent_lines']) if p in nodes]
    q(c, 'UNWIND $e AS e MATCH (a:Ingredient {id: e.a}), (b:Ingredient {id: e.b}) CREATE (a)-[:IS_A {src: $s, line: e.ln}]->(b)',
      e=edges, s=src)
    carries = [{'i': n, 'a': a.strip(), 'ln': v['prop_lines'].get('allergens')}
               for n, v in nodes.items() for a in (v['props'].get('allergens') or '').split(',') if a.strip()]
    q(c, 'UNWIND $e AS e MATCH (i:Ingredient {id: e.i}) MERGE (a:Allergen {id: e.a}) CREATE (i)-[:CARRIES {src: $s, line: e.ln}]->(a)',
      e=carries, s=src)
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
    proof, rival = product.get('proof', {}), product.get('rival')
    extra = {'name': product['name'], 'market': product.get('market', 'in'), 'review_avg': proof.get('review_avg', 0), 'review_count': proof.get('review_count', 0),
             'demo': bool(proof.get('demo')), 'in_stock': bool(product.get('in_stock', True)),
             'certified_gluten_free': bool(product.get('labels', {}).get('certified_gluten_free')),
             'rival_price': rival['price'] if rival else 0, 'rival_name': rival['name'] if rival else ''}
    if product.get('listed'):  # known only by a published ingredient list: a fact only such a product has (claims._badge_list)
        extra['listed'] = True
    if rival:
        rid = f'{pid}~rival'
        q(c, 'MATCH (p:Product {id: $p}) CREATE (p)-[:COMPETES_WITH]->(:Product {id: $r, name: $n, rival: true})',
          p=pid, r=rid, n=rival['name'])
        for ing in rival['recipe']:
            _contains(c, rid, 'Product', ing)
        rf = food_facts(c, rid)
        extra.update(rival_allergens=rf['allergens'], rival_vegan=rf['vegan'])
    else:
        extra.update(rival_allergens=[], rival_vegan='')
    for k, v in extra.items():
        q(c, 'CREATE (:Fact {id: $id, product: $p, key: $k, value: $v, base: true})', id=f'{pid}:{k}', p=pid, k=k, v=json.dumps(v))
    grow(c, pid, approved=product.get('approved', {}))
    link_concerns(c, pid)


# ---------- a person's own product file (the studio's "Use your own product"; JS: readProduct) ----------

OWN = 'my-product'  # the one product loaded from a person's file
OWN_MAX = 64 * 1024  # bytes of the file
LIST_MAX = 60  # items in a recipe, a part or a rival's recipe
ID_MAX = 100  # code points in an ingredient id


def _refuse(words):
    return ValueError(f'{words} Nothing was loaded.')


def _own(key, v):
    try:
        return check_fact(key, v)
    except ValueError as e:
        raise _refuse(str(e).replace(' Nothing was changed.', '')) from None


def _no_constant(name):
    raise ValueError(name)


def _ids(c, xs, flagged):
    """Known taxonomy ids from a list, once each, in order; plain-text ids that are not in the taxonomy go to flagged."""
    if not (isinstance(xs, list) and 0 < len(xs) <= LIST_MAX):
        raise _refuse(f'Each ingredient list must hold 1 to {LIST_MAX} ids.')
    for x in xs:
        if not (isinstance(x, str) and 0 < len(x) <= ID_MAX and not NAME_BAD.search(x) and visible(x)):
            raise _refuse('Each ingredient must be a taxonomy id, such as en:oat-flakes.')
    xs = list(dict.fromkeys(xs))
    known = {r['id'] for r in q(c, 'UNWIND $ids AS i MATCH (x:Ingredient {id: i}) RETURN x.id AS id', ids=xs)}
    flagged.extend(x for x in xs if x not in known)
    return [x for x in xs if x in known]


def read_product(c, text):
    """A person's product file, in the shape of data/demo/*.json: (product for add_product, ids not in the taxonomy).
    Plain values only, checked in a fixed order; the first problem is named in plain words and nothing is loaded.
    The id is always OWN, the reviews are never demo numbers, and approved wording is not read: every line is a draft."""
    if len(text.encode('utf-8')) > OWN_MAX:
        raise _refuse('The file is over 64 KB.')
    try:
        p = json.loads(text, parse_constant=_no_constant)
    except (ValueError, RecursionError):
        raise _refuse('The file is not JSON.') from None
    if not isinstance(p, dict):
        raise _refuse('The file must be one product: a JSON object.')
    name = _own('name', p.get('name'))
    market = p.get('market', 'us')
    if market not in ('us', 'in'):
        raise _refuse('market must be "us" or "in".')
    items, flagged, recipe, parts = p.get('recipe'), [], [], set()
    if not (isinstance(items, list) and 0 < len(items) <= LIST_MAX):
        raise _refuse(f'recipe must be a list of 1 to {LIST_MAX} items.')
    for item in items:
        if isinstance(item, str):
            recipe.extend(i for i in _ids(c, [item], flagged) if i not in recipe)
            continue
        if not (isinstance(item, dict) and isinstance(item.get('part'), str)):
            raise _refuse('Each recipe item must be an ingredient id or a part: {"part": name, "contains": [ids]}.')
        part = _own('name', item['part'])
        if part in parts:
            raise _refuse('Two parts have the same name.')
        parts.add(part)
        inside = _ids(c, item.get('contains'), flagged)
        if inside:
            recipe.append({'part': part, 'contains': inside})
    if not recipe:
        raise _refuse('None of the ingredients are in the taxonomy.')
    pr = p.get('pricing') if isinstance(p.get('pricing'), dict) else {}
    out = {'id': OWN, 'name': name, 'market': market, 'recipe': recipe,
           'pricing': {k: _own(k, pr.get(k)) for k in pricing.BASE}, 'in_stock': _own('in_stock', p.get('in_stock', True))}
    pf = p.get('proof') if isinstance(p.get('proof'), dict) else {}
    out['proof'] = {'review_avg': _own('review_avg', pf.get('review_avg', 0)),
                    'review_count': _own('review_count', pf.get('review_count', 0)), 'demo': False}
    labels = p.get('labels') if isinstance(p.get('labels'), dict) else {}
    out['labels'] = {'certified_gluten_free': labels.get('certified_gluten_free') is True}
    if p.get('listed') is True:
        out['listed'] = True
    rival = p.get('rival')
    if rival is not None:
        if not isinstance(rival, dict):
            raise _refuse('rival must be an object with a name, a price and a recipe.')
        out['rival'] = {'name': _own('name', rival.get('name')), 'price': _own('rival_price', rival.get('price')),
                        'recipe': _ids(c, rival.get('recipe'), flagged)}
    return out, sorted(set(flagged))


# ---------- before you change it: every product and line that one node reaches, in one walk (JS: impact) ----------

IMPACT = {'Allergen': 'MATCH (:Allergen {id: $id})<-[:CARRIES]-(:Ingredient)', 'Ingredient': 'MATCH (:Ingredient {id: $id})'}
IMPACT_WALK = ('<-[:IS_A*0..8]-(:Ingredient)<-[:CONTAINS*1..2]-(p:Product) WHERE p.rival IS NULL WITH DISTINCT p '
               'OPTIONAL MATCH (p)<-[:DERIVES_FROM]-(f:Fact)<-[:USES]-(cl:Claim) WHERE f.key IN $keys '
               'RETURN p.id AS id, p.catalogue AS catalogue, collect(DISTINCT cl.key) AS lines ORDER BY id')


def impact_keys(kind):
    """The facts a change to this node can move: an allergen moves the allergen facts; an ingredient all three."""
    return ['allergens'] if kind == 'Allergen' else list(FOOD)


def impact(c, kind, node_id):
    """Every product whose recipe walks up to this node (an allergen: through an ingredient that carries it), with the
    lines that read the facts it can move. [{id, catalogue, lines}] by id."""
    rows = q(c, IMPACT[kind] + IMPACT_WALK, id=node_id, keys=impact_keys(kind))
    return [{'id': r['id'], 'catalogue': bool(r['catalogue']), 'lines': sorted(r['lines'])} for r in rows]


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
    best = {}  # nearest level; at equal depth the alphabetically smallest value (the prereg tie rule, as catalogue.facts)
    for r in rows:
        for col, key in (('al', 'allergens'), ('ve', 'vegan'), ('vg', 'vegetarian')):
            if r[col]:
                k = (r['i'], key)
                best[k] = min(best.get(k, (r['d'], r[col])), (r['d'], r[col]))
    nearest = {k: v for k, (_, v) in best.items()}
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


SOURCES = ('MATCH (:Product {id: $p})-[:CONTAINS*1..4]->(i:Ingredient) MATCH (s:Source {id: i.src}) '
           'RETURN DISTINCT s.id AS id, s.name AS name, s.licence AS licence, s.pinned AS pinned ORDER BY id')


def add_pack(c, pack):
    """After the Source nodes: each product's sources fact (name, licence, short pinned ref of every source behind its
    recipe), FROM_SOURCE from its food facts, the pack's template lines, and IN_PACK for every line in the pack.
    shortcut: sources is not re-derived on edit; every recipe ingredient is an Open Food Facts node, so it cannot change.
    Re-derive it in edit when a second ingredient source exists."""
    q(c, 'CREATE (:Pack {id: $id})', id=pack['pack'])
    for pid in [r['id'] for r in q(c, 'MATCH (p:Product) WHERE p.rival IS NULL RETURN p.id AS id ORDER BY id')]:
        src = q(c, SOURCES, p=pid)
        q(c, 'MATCH (p:Product {id: $p}) CREATE (:Fact {id: $id, product: $p, key: "sources", value: $v, base: false})-[:DERIVES_FROM]->(p)',
          id=f'{pid}:sources', p=pid, v=json.dumps([f"{s['name']} ({s['licence']}, {s['pinned'][:7]})" for s in src]))
        q(c, 'MATCH (f:Fact {product: $p}) WHERE f.key IN $ks MATCH (s:Source) WHERE s.id IN $ids CREATE (f)-[:FROM_SOURCE]->(s)',
          p=pid, ks=FOOD + ['sources'], ids=[s['id'] for s in src])
        facts = stored_facts(c, pid)
        for cl in pack['claims']:
            if cl['render'] == 'code':
                continue
            text = fill(cl['render'], facts)
            q(c, 'CREATE (:Claim {id: $id, product: $p, key: $k, surface: $s, text: $t, shown: $t, approved: false})',
              id=f"{pid}:{cl['id']}", p=pid, k=cl['id'], s=cl['surface'], t=text)
            q(c, 'MATCH (cl:Claim {id: $c}) UNWIND $us AS u MATCH (f:Fact {id: $p + ":" + u}) CREATE (cl)-[:USES]->(f)',
              c=f"{pid}:{cl['id']}", p=pid, us=cl['uses'])
    q(c, 'MATCH (k:Pack {id: $id}) MATCH (cl:Claim) WHERE cl.key IN $ks CREATE (cl)-[:IN_PACK]->(k)',
      id=pack['pack'], ks=[cl['id'] for cl in pack['claims']])


# ---------- builder runs (run evidence) ----------

def add_runs(c, rows):
    """Committed builder runs as Run, Need and Approval nodes (whyform/__main__.py read_runs gives the rows):
    (:Run)-[:PLANNED]->(:Need)-[:MET_BY {proposed_by, reused, pos}]->(:Source), (:Run)-[:DECIDED]->(:Approval)-[:OF]->(:Source),
    (:Run)-[:IMPORTED {nodes, rels}]->(:Source). A proposed source with no snapshot gets a Source node with candidate: true."""
    for r in rows:
        rid = r['run']['id']
        q(c, 'CREATE (x:Run) SET x = $p', p=r['run'])
        have = {x['id'] for x in q(c, 'MATCH (s:Source) RETURN s.id AS id')}
        new = {s['source']: s for n in r['needs'] for s in n['sources'] if s['source'] not in have}
        q(c, 'UNWIND $s AS s CREATE (:Source {id: s.source, name: s.source, url: s.url, licence: s.licence, candidate: true})',
          s=list(new.values()))
        q(c, 'UNWIND $n AS n MATCH (x:Run {id: $r}) CREATE (x)-[:PLANNED]->(:Need {id: n.id, what: n.what, why: n.why, pos: n.pos})',
          r=rid, n=[{k: n[k] for k in ('id', 'what', 'why', 'pos')} for n in r['needs']])
        q(c, 'UNWIND $m AS m MATCH (n:Need {id: m.need}), (s:Source {id: m.source}) '
             'CREATE (n)-[:MET_BY {proposed_by: m.proposed_by, reused: m.reused, pos: m.pos}]->(s)',
          m=[dict(s, need=n['id']) for n in r['needs'] for s in n['sources']])
        q(c, 'UNWIND $a AS a CREATE (x:Approval) SET x = a.p', a=[{'p': {k: v for k, v in a.items() if k != 'source'}}
                                                                 for a in r['approvals']])
        q(c, 'UNWIND $a AS a MATCH (x:Run {id: $r}), (y:Approval {id: a}) CREATE (x)-[:DECIDED]->(y)',
          r=rid, a=[a['id'] for a in r['approvals']])
        q(c, 'UNWIND $a AS a MATCH (y:Approval {id: a.id}), (s:Source {id: a.source}) CREATE (y)-[:OF]->(s)',
          a=[{'id': a['id'], 'source': a['source']} for a in r['approvals']])
        q(c, 'UNWIND $i AS i MATCH (x:Run {id: $r}), (s:Source {id: i.source}) CREATE (x)-[:IMPORTED {nodes: i.nodes, rels: i.rels}]->(s)',
          r=rid, i=r['imported'])


def add_picks(c, rows):
    """The domain agent's reference picks (runs/<id>/references.json): (:Run)-[:PICKED {why, pos, proposed_by}]->(:Section).
    A run that is not in the graph yet (it has picks but no completed import) gets a Run node with kind "references"."""
    for r in rows:
        if not q(c, 'MATCH (x:Run {id: $r}) RETURN x.id AS id', r=r['run']['id']):
            q(c, 'CREATE (x:Run) SET x = $p', p=r['run'])
        made = q(c, 'UNWIND $p AS p MATCH (x:Run {id: $r}), (s:Section {id: p.section}) '
                    'CREATE (x)-[:PICKED {why: p.why, pos: p.pos, proposed_by: p.proposed_by}]->(s) RETURN count(*) AS n',
                 r=r['run']['id'], p=r['picked'])[0]['n'] if r['picked'] else 0
        if made != len(r['picked']):
            raise ValueError(f'run {r["run"]["id"]}: {len(r["picked"]) - made} picked sections are not in the graph')


# The studio's Graph step reads a run with these same queries (docs/js/sources.js runEvidence).
RUN_Q = ('MATCH (r:Run) WHERE r.id <> "build" AND r.kind IS NULL RETURN r.id AS id, r.note AS note, r.planned_at AS planned_at, '
         'r.proposed_by AS proposed_by, r.planned_model AS model, r.scripted AS scripted, r.fixture AS fixture, '
         'r.status AS status, r.model_calls AS model_calls ORDER BY id')
NEED_Q = 'MATCH (:Run {id: $r})-[:PLANNED]->(n:Need) RETURN n.id AS id, n.what AS what, n.why AS why ORDER BY n.pos'
SOURCE_Q = ('MATCH (:Need {id: $n})-[m:MET_BY]->(s:Source) OPTIONAL MATCH (:Run {id: $r})-[i:IMPORTED]->(s) '
            'RETURN s.id AS id, s.name AS name, s.licence AS licence, s.url AS url, s.candidate AS candidate, '
            'm.proposed_by AS proposed_by, m.reused AS reused, i.nodes AS nodes, i.rels AS rels ORDER BY m.pos')
DECISION_Q = ('MATCH (:Run {id: $r})-[:DECIDED]->(a:Approval)-[:OF]->(:Source {id: $s}) '
              'RETURN a.item AS item, a.kind AS kind, a.decision AS decision, a.by AS by, a.at AS at, a.note AS note ORDER BY a.seq')


def run_evidence(c):
    """Every builder run in the graph (not the build itself), per need its sources, decisions and import counts."""
    out = []
    for r in q(c, RUN_Q):
        needs = []
        for n in q(c, NEED_Q, r=r['id']):
            srcs = [dict(s, decisions=q(c, DECISION_Q, r=r['id'], s=s['id'])) for s in q(c, SOURCE_Q, r=r['id'], n=n['id'])]
            needs.append(dict(n, sources=srcs))
        out.append(dict(r, needs=needs))
    return out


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
        value = check_fact(change['fact'], change['value'])
        q(c, 'MATCH (f:Fact {id: $id}) SET f.value = $v', id=start, v=json.dumps(value))
        if change['fact'] == 'name':  # every reader of the name (pages, downloads, CLI) reads the product node
            q(c, 'MATCH (p:Product {id: $p}) SET p.name = $n', p=pid, n=value)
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
    hits.sort(key=lambda h: list(CLAIMS).index(h['k']))  # row order is up to the engine; keep it stable
    out = []
    for h in hits:
        text = render(h['k'], facts, name)
        was = before[h['id']]
        if text == was['text']:
            continue  # its facts moved but the line reads the same: leave it, approved or not
        q(c, 'MATCH (cl:Claim {id: $id}) SET cl.text = $t, cl.shown = $t, cl.approved = false', id=h['id'], t=text)
        out.append({'claim': h['k'], 'before': was['shown'], 'after': text, 'was_approved': was['approved'],
                    'path': why(c, pid, h['k'], change, old_facts, new_facts)})
    return {'reachable_facts': sorted(reach), 'changed_facts': changed, 'lines': out,
            'untouched_approved': sorted(v['id'].split(':', 1)[1] for v in before.values()
                                         if v['approved'] and v['id'].split(':', 1)[1] not in {o['claim'] for o in out})}


def _rewire(c, pid, change):
    for k in ('swap', 'with', 'add', 'remove', 'part'):
        if k in change and not (isinstance(change[k], str) and change[k].strip()):
            raise ValueError(f'{k} needs a name, not {change[k]!r}')
    holder, label = (f"{pid}/{change['part']}", 'Part') if change.get('part') else (pid, 'Product')
    if label == 'Part' and not q(c, 'MATCH (:Product {id: $p})-[:CONTAINS]->(a:Part {id: $a}) RETURN a.id AS id', p=pid, a=holder):
        raise ValueError(f"no part {change['part']!r} in {pid}")
    new = change.get('with') or change.get('add')
    if new and q(c, f'MATCH (:{label} {{id: $a}})-[:CONTAINS]->(i:Ingredient {{id: $i}}) RETURN i.id AS id', a=holder, i=new):
        raise ValueError(f'{new!r} is already in {holder}')  # a second CONTAINS edge could not be undone cleanly
    if new and not q(c, 'MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', i=new):  # refuse before deleting anything
        raise ValueError(f'unknown ingredient {new!r}: not in the Open Food Facts taxonomy')
    if 'swap' in change or 'remove' in change:
        gone = q(c, f'MATCH (a:{label} {{id: $a}})-[r:CONTAINS]->(i:Ingredient {{id: $i}}) '
                    'WITH r, coalesce(r.at, id(r)) AS at DELETE r RETURN at', a=holder, i=change.get('swap') or change['remove'])
        if not gone:
            raise ValueError(f"{change.get('swap') or change['remove']!r} is not in {holder}")
    if 'swap' in change:  # the new ingredient takes the old one's place: recipe order means something on a label
        q(c, f'MATCH (a:{label} {{id: $a}}), (i:Ingredient {{id: $i}}) CREATE (a)-[:CONTAINS {{at: $at}}]->(i)',
          a=holder, i=new, at=gone[0]['at'])
    elif 'add' in change:
        _contains(c, holder, label, change['add'])


def why(c, pid, claim_key, change, old=None, new=None):
    """The path from the change to the claim, as node ids. old/new: the product's facts before and after the change.
    A price path runs only through facts whose value changed. A recipe path starts at the ingredient that explains the
    line: the one that left when the line lost an allergen or became more plant-based, else the one that came in."""
    old, new = old or {}, new or {}
    moved = [k for k in new if new[k] != old.get(k)] if new else None  # None: no before and after given, any path
    if 'fact' in change:
        rows = q(c, 'MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) MATCH p=(f)-[:DERIVES_FROM*0..10]->(s:Fact {id: $s}) '
                    'WHERE $moved IS NULL OR all(n IN nodes(p) WHERE n.key IN $moved) '
                    'RETURN [n IN nodes(p) | n.key] AS path ORDER BY length(p) LIMIT 1',
                 c=f'{pid}:{claim_key}', s=f"{pid}:{change['fact']}", moved=moved)
        return [change['fact']] + list(reversed(rows[0]['path']))[1:] + [claim_key] if rows else [change['fact'], claim_key]
    uses = CLAIMS[claim_key][1]
    prop = next((k for k in ('allergens', 'vegan', 'vegetarian') if k in uses and k in (moved or [])), None) \
        or ('allergens' if 'allergens' in uses else 'vegan')
    rank = {'no': 0, 'maybe': 1, 'yes': 2}
    lost = (set(old.get(prop) or []) - set(new.get(prop) or [])) if prop == 'allergens' \
        else rank.get(new.get(prop), 0) > rank.get(old.get(prop), 0)
    ing = change.get('swap') if lost and 'swap' in change else (change.get('with') or change.get('add') or change.get('remove'))
    rows = q(c, f'MATCH p=(i:Ingredient {{id: $i}})-[:IS_A*0..8]->(a:Ingredient) WHERE a.{prop} IS NOT NULL '
                'RETURN [n IN nodes(p) | n.id] AS path ORDER BY length(p) LIMIT 1', i=ing)
    tail = rows[0]['path'] if rows else [ing]
    return [change.get('part') or 'recipe'] + tail + [claim_key]


def approve(c, pid, claim_key, wording=None):
    """A person approves a line, optionally in their own wording. It stays put until its facts make it untrue."""
    rows = q(c, 'MATCH (cl:Claim {id: $id}) SET cl.approved = true, cl.shown = coalesce($w, cl.text) RETURN cl.shown AS s',
             id=f'{pid}:{claim_key}', w=wording)
    if not rows:
        raise ValueError(f'no line {claim_key!r}')
    return rows[0]['s']


# ---------- viewer and client profiles ----------

def load_viewers(c, path):
    with open(path, encoding='utf-8') as fh:
        pack = json.load(fh)
    for cid, k in pack['concerns'].items():
        q(c, 'MERGE (r:Role {id: $role}) CREATE (k:Concern {id: $id, question: $qn, principle: $pr, rule: $rule, claims: $cl})'
             '-[:SERVES_ROLE]->(r)', role=k['role'], id=cid, qn=k['question'], pr=k['principle'],
          rule=pack['principles'][k['principle']], cl=k['claims'])
    for vid, v in pack['viewers'].items():
        q(c, 'CREATE (:Viewer {id: $id, name: $n})', id=vid, n=v['name'])
        for a in v.get('avoids', []):
            q(c, 'MATCH (v:Viewer {id: $v}) MERGE (a:Allergen {id: $a}) CREATE (v)-[:AVOIDS]->(a)', v=vid, a=a)
        for cid, w in v['worries'].items():
            q(c, 'MATCH (v:Viewer {id: $v}), (k:Concern {id: $k}) CREATE (v)-[:WORRIES {weight: $w}]->(k)', v=vid, k=cid, w=w)
    return len(pack['viewers'])


def link_concerns(c, pid):
    q(c, 'MATCH (k:Concern) UNWIND k.claims AS key MATCH (cl:Claim {product: $p, key: key}) MERGE (k)-[:ANSWERED_BY]->(cl)', p=pid)


def page_plan(c, pid, viewer):
    """Sections in the order this reader needs them. A worry's weight is the reader's weight, moved by the facts:
    an avoided allergen reached through the recipe and taxonomy puts the allergy section first, as a warning;
    a product that is not vegan stops leading with diet; too few reviews drops proof. Empty sections are skipped."""
    if not q(c, 'MATCH (v:Viewer {id: $v}) RETURN v.id AS id', v=viewer):
        known = ', '.join(r['id'] for r in q(c, 'MATCH (v:Viewer) RETURN v.id AS id ORDER BY id'))
        raise ValueError(f'unknown reader {viewer!r}. Readers: {known}')
    warn = conflicts(c, pid, viewer)
    rows = q(c, 'MATCH (v:Viewer {id: $v})-[w:WORRIES]->(k:Concern)-[:ANSWERED_BY]->(cl:Claim {product: $p}) '
                'MATCH (k)-[:SERVES_ROLE]->(r:Role) '
                'MATCH (vegan:Fact {id: $p + ":vegan"}), (rc:Fact {id: $p + ":review_count"}) '
                'WITH k, r, w, cl, CASE '
                '  WHEN k.id = "allergy" AND $warn THEN w.weight + 1.0 '
                '  WHEN k.id = "diet" AND vegan.value <> \'"yes"\' THEN w.weight * 0.3 '
                '  WHEN k.id = "proof" AND toInteger(rc.value) < 20 THEN w.weight * 0.2 '
                '  ELSE w.weight END AS weight '
                'RETURN k.id AS concern, k.question AS question, k.rule AS why, r.id AS role, weight, '
                'collect(cl.key) AS claims ORDER BY weight DESC, concern', v=viewer, p=pid, warn=bool(warn))
    shown = lines(c, pid)
    out = []
    for r in rows:
        if any(shown.get(k) for k in r['claims']):
            sec = dict(r, weight=round(r['weight'], 3), lines={k: shown[k] for k in r['claims'] if shown.get(k)})
            if r['concern'] == 'allergy' and warn:
                sec['warning'] = warn
            out.append(sec)
    return out


def load_taste(c, path):
    with open(path, encoding='utf-8') as fh:
        pack = json.load(fh)
    for pair in pack['pairs']:
        q(c, 'CREATE (:TasteDim {id: $d, question: $qn})', d=pair['dim'], qn=pair['question'])
        for side, end in (('a', 0), ('b', 1)):
            o = pair[side]
            q(c, 'MATCH (d:TasteDim {id: $d}) MERGE (t:Technique {id: $t}) '
                 'CREATE (d)-[:POLE {end: $e}]->(:TastePole {id: $id, label: $l})-[:NAMES]->(t)',
              d=pair['dim'], t=o['technique'], e=end, id=o['pole'], l=o['label'])
    return len(pack['pairs'])


def save_taste(c, pid, values):
    """values: {dim: 0..1}, 0 = the first pole, 1 = the second. Returns the technique each dim leans to."""
    q(c, 'MERGE (:Client {id: $p})', p=pid)
    out = {}
    for dim, v in values.items():
        v = max(0.0, min(1.0, float(v)))
        q(c, 'MATCH (cl:Client {id: $p})-[r:LEANS]->(:TasteDim {id: $d}) DELETE r', p=pid, d=dim)
        q(c, 'MATCH (cl:Client {id: $p}), (d:TasteDim {id: $d}) CREATE (cl)-[:LEANS {value: $v}]->(d)', p=pid, d=dim, v=v)
        r = q(c, 'MATCH (:TasteDim {id: $d})-[e:POLE]->(p:TastePole)-[:NAMES]->(t:Technique) WHERE e.end = $end '
                 'RETURN p.id AS pole, t.id AS technique', d=dim, end=1 if v >= 0.5 else 0)
        out[dim] = dict(r[0], value=v) if r else {'value': v}
    return out


# ---------- design retrieval: the taste sliders pick real section patterns ----------

def load_sections(c, slice_path, slots_path):
    with open(slice_path, encoding='utf-8') as fh:
        sl = json.load(fh)
    with open(slots_path, encoding='utf-8') as fh:
        slots = json.load(fh)
    q(c, 'UNWIND $s AS s CREATE (:Site {id: s.id, industry: s.industry, region: s.region})', s=sl['sites'])
    q(c, 'UNWIND $s AS s MATCH (x:Site {id: s.site}) MERGE (p:Pattern {id: s.pattern}) '
         'CREATE (x)-[:HAS]->(sec:Section)-[:IS]->(p) SET sec = s.props',
      s=[{'site': s['site'], 'pattern': s['pattern'],
          'props': {k: s[k] for k in ('id', 'ord', 'bbox', 'density', 'role', 'layout', 'confidence') if k in s}}
         for s in sl['sections']])
    pairs = [{'s': x['id'], 't': t} for x in sl['sections'] for t in x['techniques']]
    q(c, 'UNWIND $e AS e MATCH (s:Section {id: e.s}) MERGE (t:Technique {id: e.t}) CREATE (s)-[:STYLED_WITH]->(t)', e=pairs)
    links = [dict(x, source='taxonomy') for x in sl['pattern_serves_role']]
    with open(os.path.join(os.path.dirname(slots_path), 'viewers.json'), encoding='utf-8') as fh:
        concern_role = {k: v['role'] for k, v in json.load(fh)['concerns'].items()}
    links += [{'pattern': p, 'role': slots['hero']['role'], 'source': 'whyform'} for p in slots['hero']['patterns']]
    links += [{'pattern': p, 'role': concern_role[k], 'source': 'whyform'} for k, ps in slots['concerns'].items() for p in ps]
    q(c, 'UNWIND $l AS l MERGE (p:Pattern {id: l.pattern}) MERGE (r:Role {id: l.role}) MERGE (p)-[s:SERVES]->(r) '
         'ON CREATE SET s.source = l.source', l=links)
    latent = os.path.join(os.path.dirname(slice_path), 'latent.json')
    if os.path.exists(latent):
        load_latent(c, latent)
    fits = [{'p': p, 'k': k} for k, ps in slots['concerns'].items() for p in ps]
    q(c, 'UNWIND $f AS f MATCH (k:Concern {id: f.k}) MERGE (p:Pattern {id: f.p}) CREATE (p)-[:FITS {source: "whyform"}]->(k)', f=fits)
    q(c, 'MATCH (r:Role {id: $r}) CREATE (h:Slot {id: "hero"})-[:SERVES_ROLE]->(r)', r=slots['hero']['role'])
    q(c, 'UNWIND $ps AS pid MATCH (h:Slot {id: "hero"}) MERGE (p:Pattern {id: pid}) CREATE (p)-[:FITS {source: "whyform"}]->(h)',
      ps=slots['hero']['patterns'])
    q(c, 'MATCH (n) WHERE n:Slot OR n:Concern SET n:PageSlot')  # one label to seek page slots by id
    return len(sl['sections'])


DESIGN = """
MATCH (slot:PageSlot {id: $slot})<-[:FITS]-(p:Pattern)<-[:IS]-(s:Section)<-[:EMBEDS]-(:Embedding)-[:OF_MODEL]->(:Model {id: $model})
OPTIONAL MATCH (s)-[:STYLED_WITH]->(:Technique)<-[:NAMES]-(:TastePole)<-[e:POLE]-(:TasteDim)<-[l:LEANS]-(:Client {id: $pid})
WITH p, s, sum(CASE WHEN l IS NULL THEN 0.0 ELSE (l.value - 0.5) * 2 * (CASE e.`end` WHEN 1 THEN 1 ELSE -1 END) END) AS sc
RETURN p.id AS pattern, count(s) AS sections, sum(sc) / count(s) AS score
ORDER BY score DESC, sections DESC, pattern
"""
DRIVERS = """
MATCH (:Model {id: $model})<-[:OF_MODEL]-(:Embedding)-[:EMBEDS]->(s:Section)-[:IS]->(:Pattern {id: $p})
MATCH (s)-[:STYLED_WITH]->(t:Technique)<-[:NAMES]-(:TastePole)<-[e:POLE]-(d:TasteDim)<-[l:LEANS]-(:Client {id: $pid})
RETURN d.id AS dim, t.id AS technique, sum((l.value - 0.5) * 2 * (CASE e.`end` WHEN 1 THEN 1 ELSE -1 END)) AS push
ORDER BY push DESC LIMIT 1
"""


def design(c, pid, viewer, taste=None):
    """Pick one section pattern per page slot with one traversal per slot:
    Client -LEANS-> TasteDim -POLE-> TastePole -NAMES-> Technique <-STYLED_WITH- Section -IS-> Pattern -FITS-> slot.
    A section scores the client's lean toward each technique it shows; a pattern scores the mean over its real sections.
    Slots are the hero, then the reader's worries in page_plan order (which itself depends on the facts).
    Only sections in this product's market model count (the same anchor as design_at)."""
    model = f'whyform-latent-{market_of(c, pid)}'
    if taste is not None:
        save_taste(c, pid, taste)
    order = ['hero'] + [sec['concern'] for sec in page_plan(c, pid, viewer)]
    out, used = {}, set()
    for slot in order:
        ranked = q(c, DESIGN, slot=slot, pid=pid, model=model)
        if not ranked:
            continue
        fresh = [r for r in ranked if r['pattern'] not in used]  # one pattern once per page, while there is a choice
        pick = (fresh or ranked)[0]
        used.add(pick['pattern'])
        drv = q(c, DRIVERS, p=pick['pattern'], pid=pid, model=model)
        drv = drv[0] if drv and drv[0]['push'] > 0 else None
        sites = [r['s'] for r in q(c, 'MATCH (:Model {id: $model})<-[:OF_MODEL]-(:Embedding)-[:EMBEDS]->(s:Section)-[:IS]->(:Pattern {id: $p}) '
                                      'MATCH (x:Site)-[:HAS]->(s) RETURN DISTINCT x.id AS s ORDER BY s LIMIT 6', p=pick['pattern'], model=model)]
        out[slot] = {'pattern': pick['pattern'], 'score': round(pick['score'], 4), 'sections': pick['sections'],
                     'example_sites': sites, 'model': model, 'driver': drv['dim'] if drv else None,
                     'driver_technique': drv['technique'] if drv else None,
                     'runner_up': next((r['pattern'] for r in ranked if r['pattern'] != pick['pattern']), None)}
    return out


def load_breakdown(c, slice_path):
    """What each captured section is made of: (:Section)-[:HAS_ELEMENT {count, variant}]->(:Component) and
    (:Section)-[:SHOWS {count}]->(:ImageRole). Component ids are the taxonomy's; a type the taxonomy only lists as
    provisional gets a Component node flagged provisional, with its prov- id in `candidate`. Returns (nodes, rels)."""
    with open(slice_path, encoding='utf-8') as fh:
        sl = json.load(fh)
    known = {r['id'] for r in q(c, 'MATCH (k:Component) RETURN k.id AS id')}
    prov = [{'id': k, 'candidate': v} for k, v in sl.get('component_candidates', {}).items() if k not in known]
    q(c, 'UNWIND $r AS r CREATE (:Component {id: r.id, provisional: true, candidate: r.candidate})', r=prov)
    els = [{'s': x['id'], 'k': e['type'], 'p': {k: e[k] for k in ('count', 'variant') if k in e}}
           for x in sl['sections'] for e in x.get('components', [])]
    made = q(c, 'UNWIND $e AS e MATCH (s:Section {id: e.s}), (k:Component {id: e.k}) CREATE (s)-[r:HAS_ELEMENT]->(k) SET r = e.p '
                'RETURN count(*) AS n', e=els)[0]['n'] if els else 0
    if made != len(els):
        raise ValueError(f'{len(els) - made} section elements name a component that is not in the graph')
    shows = [{'s': x['id'], 'r': i['role'], 'n': i['count']} for x in sl['sections'] for i in x.get('images', [])]
    roles = sorted({e['r'] for e in shows})
    q(c, 'UNWIND $r AS r CREATE (:ImageRole {id: r})', r=roles)
    q(c, 'UNWIND $e AS e MATCH (s:Section {id: e.s}), (i:ImageRole {id: e.r}) CREATE (s)-[:SHOWS {count: e.n}]->(i)', e=shows)
    return len(prov) + len(roles), len(els) + len(shows)


def load_latent(c, path):
    """Our design models (scripts/train_latent.py), one per market, stored in the graph:
    (:Model {market})<-[:OF_MODEL]-(:Embedding {x, y})-[:EMBEDS]->(:Section) and (:Loading {mean, lx, ly})-[:FOR]->(:Technique).
    Embedding and Loading get an id (model/section, model/technique) so the JSON export can key their edges."""
    with open(path, encoding='utf-8') as fh:
        models = json.load(fh)['models']
    for market, m in models.items():
        q(c, 'CREATE (:Model {id: $id, market: $mk, kind: $k, trained_on: $t, explained: $e, heldout_error_reduction: $h})',
          id=m['model'], mk=market, k=m['kind'], t=m['trained_on'], e=m['explained_variance'], h=m['heldout']['error_reduction'])
        q(c, 'MATCH (md:Model {id: $id}) UNWIND $r AS r MATCH (s:Section {id: r.id}) '
             'CREATE (md)<-[:OF_MODEL]-(:Embedding {id: $id + "/" + r.id, model: $id, x: r.x, y: r.y})-[:EMBEDS]->(s)',
          id=m['model'], r=[{'id': k, 'x': v[0], 'y': v[1]} for k, v in m['coords'].items()])
        q(c, 'MATCH (e:Embedding {model: $id}) SET e.loc = point({x: e.x, y: e.y})', id=m['model'])
        q(c, 'MATCH (md:Model {id: $id}) UNWIND $r AS r MERGE (t:Technique {id: r.t}) '
             'CREATE (md)<-[:OF_MODEL]-(:Loading {id: $id + "/" + r.t, model: $id, mean: r.m, lx: r.lx, ly: r.ly})-[:FOR]->(t)',
          id=m['model'], r=[{'t': t, 'm': m['mean'][i], 'lx': m['components'][0][i], 'ly': m['components'][1][i]}
                            for i, t in enumerate(m['techniques'])])
    q(c, 'CREATE POINT INDEX embedding_loc IF NOT EXISTS FOR (e:Embedding) ON (e.loc)')
    return {k: len(v['coords']) for k, v in models.items()}


NEAREST = """
MATCH (e:Embedding {model: $model}) WHERE point.distance(e.loc, point({x: $x, y: $y})) < $r
MATCH (e)-[:EMBEDS]->(s:Section)-[:IS]->(p:Pattern)-[:FITS]->(slot:PageSlot) WHERE slot.id IN $slots
WITH slot.id AS slot_id, p, s, point.distance(e.loc, point({x: $x, y: $y})) AS d
ORDER BY d
WITH slot_id, p, collect(d) AS ds, collect(s.id) AS ids
RETURN slot_id AS slot, p.id AS pattern, size(ds) AS sections,
       reduce(a = 0.0, v IN ds[0..3] | a + v) / size(ds[0..3]) AS dist, ids[0..3] AS nearest
ORDER BY slot, dist, sections DESC, pattern
"""
RADII = (0.8, 1.6, 100.0)  # search near the cursor first (point index), widen only for slots still empty


def market_of(c, pid):
    r = q(c, 'MATCH (f:Fact {id: $id}) RETURN f.value AS v', id=f'{pid}:market')
    return json.loads(r[0]['v']) if r else 'in'


def design_at(c, pid, viewer, x, y, plan=None):
    """Drag-to-design: the cursor is a point in this market's model space. In one query, every page slot (hero, then
    this reader's worries in fact-driven order) ranks its patterns by how close their three nearest real sections are."""
    order = ['hero'] + [sec['concern'] for sec in (plan or page_plan(c, pid, viewer))]
    model = f'whyform-latent-{market_of(c, pid)}'
    by_slot = {}
    for radius in RADII:
        todo = [sl for sl in order if sl not in by_slot]
        if not todo:
            break
        for r in q(c, NEAREST, slots=todo, model=model, x=float(x), y=float(y), r=radius):
            by_slot.setdefault(r['slot'], []).append(r)
    picks, used = {}, set()
    for slot in order:
        ranked = by_slot.get(slot)
        if not ranked:
            continue
        fresh = [r for r in ranked if r['pattern'] not in used]
        pick = (fresh or ranked)[0]
        used.add(pick['pattern'])
        picks[slot] = (pick, ranked)
    ids = [i for pick, _ in picks.values() for i in pick['nearest']]
    site = {r['id']: r['site'] for r in q(c, 'MATCH (s:Section) WHERE s.id IN $ids MATCH (s)<-[:HAS]-(x:Site) RETURN s.id AS id, x.id AS site', ids=ids)}
    out = {}
    for slot, (pick, ranked) in picks.items():
        near = [{'id': i, 'site': site.get(i)} for i in pick['nearest']]
        out[slot] = {'pattern': pick['pattern'], 'sections': pick['sections'], 'distance': round(pick['dist'], 4), 'model': model,
                     'nearest': near, 'example_sites': [n['site'] for n in near],
                     'runner_up': next((r['pattern'] for r in ranked if r['pattern'] != pick['pattern']), None)}
    return out


def decode_at(c, x, y, market='us'):
    """The model's decoder: how likely each canonical technique is at this point (mean + loadings . latent)."""
    rows = q(c, 'MATCH (l:Loading {model: $m})-[:FOR]->(t:Technique) RETURN t.id AS t, l.mean + l.lx * $x + l.ly * $y AS p '
                'ORDER BY p DESC', m=f'whyform-latent-{market}', x=float(x), y=float(y))
    return {r['t']: round(max(0.0, min(1.0, r['p'])), 4) for r in rows}


def conflicts(c, pid, viewer, hops=8):
    """Allergens this reader avoids that the recipe reaches: CONTAINS* then IS_A* (0..hops) then CARRIES.
    hops=0 is the one-hop reading: only what an ingredient carries itself."""
    rows = q(c, f'MATCH (v:Viewer {{id: $v}})-[:AVOIDS]->(a:Allergen) '
                f'MATCH (:Product {{id: $p}})-[:CONTAINS*1..4]->(i:Ingredient) '
                f'MATCH up=(i)-[:IS_A*0..{int(hops)}]->(x:Ingredient) MATCH (x)-[:CARRIES]->(a) '
                'RETURN a.id AS allergen, [n IN nodes(up) | n.id] AS path ORDER BY length(up), allergen LIMIT 20', v=viewer, p=pid)
    seen, out = set(), []
    for r in rows:
        if r['allergen'] not in seen:
            seen.add(r['allergen'])
            out.append(r)
    return out


def lines(c, pid):
    return {r['k']: r['shown'] for r in q(c, 'MATCH (cl:Claim {product: $p}) RETURN cl.key AS k, cl.shown AS shown', p=pid)}
