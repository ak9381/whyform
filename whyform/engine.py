"""The Relate graph behind Whyform: build it, grow claims from it, and re-derive claims when a fact changes.

Graph (all in one Relate store):
  (:Ingredient)-[:IS_A]->(:Ingredient)                  Open Food Facts taxonomy, allergens/vegan on any level
  (:Product)-[:CONTAINS]->(:Part)-[:CONTAINS]->(:Ingredient)   the brand's recipe, nested
  (:Fact)-[:DERIVES_FROM]->(:Fact | :Product)            pricing formulas; food facts derive from the recipe
  (:Claim)-[:USES]->(:Fact)                              every generated line, per surface
  (:Product)-[:COMPETES_WITH]->(:Product)                a hand-entered rival, its recipe walked the same way
  (:Viewer)-[:WORRIES {weight}]->(:Concern)-[:ANSWERED_BY]->(:Claim), (:Concern)-[:SERVES_ROLE]->(:Role)
  (:Client)-[:LEANS {value}]->(:TasteDim)-[:POLE]->(:TastePole)-[:NAMES]->(:Technique)
Role and Technique ids are canonical Iris taxonomy ids.
"""
import json
import os
import relate
from . import pricing
from .claims import CLAIMS, render
from .off import parse

FOOD = ['allergens', 'vegan', 'vegetarian']
EXTRA = ['review_avg', 'review_count', 'rival_price']  # editable base facts beside pricing
EDITABLE = pricing.BASE + EXTRA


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
    proof, rival = product.get('proof', {}), product.get('rival')
    extra = {'review_avg': proof.get('review_avg', 0), 'review_count': proof.get('review_count', 0),
             'rival_price': rival['price'] if rival else 0, 'rival_name': rival['name'] if rival else ''}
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
        if change['fact'] not in EDITABLE:
            raise ValueError(f"{change['fact']!r} is derived or unknown; edit one of {EDITABLE}")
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
    hits.sort(key=lambda h: list(CLAIMS).index(h['k']))  # row order is up to the engine; keep it stable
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
    new = change.get('with') or change.get('add')
    if new and not q(c, 'MATCH (i:Ingredient {id: $i}) RETURN i.id AS id', i=new):  # refuse before deleting anything
        raise ValueError(f'unknown ingredient {new!r}: not in the Open Food Facts taxonomy')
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


def approve(c, pid, claim_key, wording=None):
    """A person approves a line, optionally in their own wording. It stays put until its facts make it untrue."""
    rows = q(c, 'MATCH (cl:Claim {id: $id}) SET cl.approved = true, cl.shown = coalesce($w, cl.text) RETURN cl.shown AS s',
             id=f'{pid}:{claim_key}', w=wording)
    if not rows:
        raise ValueError(f'no line {claim_key!r}')
    return rows[0]['s']


# ---------- viewer and client profiles ----------

def load_viewers(c, path):
    with open(path) as fh:
        pack = json.load(fh)
    for cid, k in pack['concerns'].items():
        q(c, 'MERGE (r:Role {id: $role}) CREATE (k:Concern {id: $id, question: $qn, principle: $pr, rule: $rule, claims: $cl})'
             '-[:SERVES_ROLE]->(r)', role=k['role'], id=cid, qn=k['question'], pr=k['principle'],
          rule=pack['principles'][k['principle']], cl=k['claims'])
    for vid, v in pack['viewers'].items():
        q(c, 'CREATE (:Viewer {id: $id, name: $n})', id=vid, n=v['name'])
        for cid, w in v['worries'].items():
            q(c, 'MATCH (v:Viewer {id: $v}), (k:Concern {id: $k}) CREATE (v)-[:WORRIES {weight: $w}]->(k)', v=vid, k=cid, w=w)
    return len(pack['viewers'])


def link_concerns(c, pid):
    q(c, 'MATCH (k:Concern) UNWIND k.claims AS key MATCH (cl:Claim {product: $p, key: key}) MERGE (k)-[:ANSWERED_BY]->(cl)', p=pid)


def page_plan(c, pid, viewer):
    """Sections in the order this viewer needs them: heaviest worry first. Lines that render empty are skipped."""
    rows = q(c, 'MATCH (v:Viewer {id: $v})-[w:WORRIES]->(k:Concern)-[:ANSWERED_BY]->(cl:Claim {product: $p}) '
                'MATCH (k)-[:SERVES_ROLE]->(r:Role) '
                'RETURN k.id AS concern, k.question AS question, k.rule AS why, r.id AS role, w.weight AS weight, '
                'collect(cl.key) AS claims ORDER BY weight DESC', v=viewer, p=pid)
    shown = lines(c, pid)
    return [dict(r, lines={k: shown[k] for k in r['claims'] if shown.get(k)}) for r in rows
            if any(shown.get(k) for k in r['claims'])]


def load_taste(c, path):
    with open(path) as fh:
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
    with open(slice_path) as fh:
        sl = json.load(fh)
    with open(slots_path) as fh:
        slots = json.load(fh)
    q(c, 'UNWIND $s AS s CREATE (:Site {id: s.id, industry: s.industry, region: s.region})', s=sl['sites'])
    q(c, 'UNWIND $s AS s MATCH (x:Site {id: s.site}) MERGE (p:Pattern {id: s.pattern}) '
         'CREATE (x)-[:HAS]->(sec:Section {id: s.id, ord: s.ord})-[:IS]->(p)', s=sl['sections'])
    pairs = [{'s': x['id'], 't': t} for x in sl['sections'] for t in x['techniques']]
    q(c, 'UNWIND $e AS e MATCH (s:Section {id: e.s}) MERGE (t:Technique {id: e.t}) CREATE (s)-[:STYLED_WITH]->(t)', e=pairs)
    links = [dict(x, source='taxonomy') for x in sl['pattern_serves_role']]
    with open(os.path.join(os.path.dirname(slots_path), 'viewers.json')) as fh:
        concern_role = {k: v['role'] for k, v in json.load(fh)['concerns'].items()}
    links += [{'pattern': p, 'role': slots['hero']['role'], 'source': 'whyform'} for p in slots['hero']['patterns']]
    links += [{'pattern': p, 'role': concern_role[k], 'source': 'whyform'} for k, ps in slots['concerns'].items() for p in ps]
    q(c, 'UNWIND $l AS l MERGE (p:Pattern {id: l.pattern}) MERGE (r:Role {id: l.role}) MERGE (p)-[s:SERVES]->(r) '
         'ON CREATE SET s.source = l.source', l=links)
    for k, ps in slots['concerns'].items():
        q(c, 'MATCH (k:Concern {id: $k}) SET k.patterns = $ps', k=k, ps=ps)
    q(c, 'MERGE (h:Slot {id: "hero"}) SET h.patterns = $ps, h.role = $r', ps=slots['hero']['patterns'], r=slots['hero']['role'])
    return len(sl['sections'])


def _technique_shares(c, patterns, techniques):
    rows = q(c, 'MATCH (p:Pattern)<-[:IS]-(s:Section) WHERE p.id IN $ps '
                'OPTIONAL MATCH (s)-[:STYLED_WITH]->(t:Technique) WHERE t.id IN $ts '
                'RETURN p.id AS p, s.id AS s, collect(t.id) AS ts', ps=patterns, ts=techniques)
    per = {}
    for r in rows:
        d = per.setdefault(r['p'], {'n': 0, 'hits': {}})
        d['n'] += 1
        for t in r['ts']:
            d['hits'][t] = d['hits'].get(t, 0) + 1
    return per


def design(c, taste, slot_patterns):
    """Pick one pattern per slot. taste: {dim: 0..1}. slot_patterns: {slot: [pattern ids]}.

    Each dim leans (v - 0.5) * 2 toward its second pole's technique and away from its first. A pattern scores the
    sum over dims of lean x (share of its real sections using the second technique minus the share using the first),
    each share measured against the share across all sections. Patterns with no real sections are not chosen.
    """
    poles = q(c, 'MATCH (d:TasteDim)-[e:POLE]->(:TastePole)-[:NAMES]->(t:Technique) RETURN d.id AS d, e.end AS end, t.id AS t')
    tech = {}
    for r in poles:
        tech.setdefault(r['d'], [None, None])[r['end']] = r['t']
    techs = sorted({t for pair in tech.values() for t in pair})
    allp = sorted({p for ps in slot_patterns.values() for p in ps})
    per = _technique_shares(c, allp, techs)
    total = q(c, 'MATCH (s:Section) RETURN count(s) AS n')[0]['n'] or 1
    base = {r['t']: r['n'] / total for r in q(c, 'MATCH (s:Section)-[:STYLED_WITH]->(t:Technique) WHERE t.id IN $ts '
                                                 'RETURN t.id AS t, count(DISTINCT s) AS n', ts=techs)}
    out, used = {}, set()
    for slot, ps in slot_patterns.items():
        scored = []
        for p in ps:
            d = per.get(p)
            if not d or not d['n']:
                continue
            share = lambda t: d['hits'].get(t, 0) / d['n'] - base.get(t, 0)
            parts = {dim: (taste.get(dim, 0.5) - 0.5) * 2 * (share(t1) - share(t0)) for dim, (t0, t1) in tech.items()}
            scored.append((sum(parts.values()), d['n'], p, parts))
        if not scored:
            continue
        scored.sort(key=lambda x: (-round(x[0], 9), -x[1], x[2]))
        fresh = [x for x in scored if x[2] not in used]  # one pattern once per page, while there is a choice
        score, n, p, parts = (fresh or scored)[0]
        used.add(p)
        top = max(parts, key=lambda k: parts[k]) if any(v > 0 for v in parts.values()) else None
        sites = [r['s'] for r in q(c, 'MATCH (x:Site)-[:HAS]->(:Section)-[:IS]->(:Pattern {id: $p}) '
                                      'RETURN DISTINCT x.id AS s ORDER BY s LIMIT 6', p=p)]
        out[slot] = {'pattern': p, 'score': round(score, 4), 'sections': n, 'example_sites': sites, 'driver': top,
                     'driver_technique': tech[top][1 if taste.get(top, 0.5) >= 0.5 else 0] if top else None,
                     'runner_up': next((x[2] for x in scored if x[2] != p), None)}
    return out


def slots_for(c, pid, viewer):
    """The hero slot, then one slot per worry, in this reader's order."""
    hero = q(c, 'MATCH (h:Slot {id: "hero"}) RETURN h.patterns AS ps')
    slots = {'hero': hero[0]['ps']} if hero else {}
    for sec in page_plan(c, pid, viewer):
        ps = q(c, 'MATCH (k:Concern {id: $k}) RETURN k.patterns AS ps', k=sec['concern'])
        if ps and ps[0]['ps']:
            slots[sec['concern']] = ps[0]['ps']
    return slots


def lines(c, pid):
    return {r['k']: r['shown'] for r in q(c, 'MATCH (cl:Claim {product: $p}) RETURN cl.key AS k, cl.shown AS shown', p=pid)}
