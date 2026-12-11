"""Preregistered catalogue eval (eval/PREREG-catalogue.md): when one taxonomy node or one shared supplier part changes,
which lines across a catalogue of real products are now wrong, and how much work does each method do to rewrite them?

  python eval/run_catalogue.py     writes results/catalogue.json and results/CATALOGUE.md, prints PASS or FAIL

Exit code: 0 when all four clauses are MET. Clause 4 (WASM p50) stays pending when results/catalogue-browser.json is
absent; that alone also exits 0 (run node scripts/bench_catalogue.mjs to settle it). Anything else exits 1.

Methods: graph (Relate, whyform/catalogue.py), a_trigger (per-product trigger), b_one_hop (one-hop inverted index),
c_flat (full flat recompute). Truth is a plain Python full recompute on a Python copy of the taxonomy.
"""
import datetime, json, math, os, random, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from whyform import catalogue, engine  # noqa: E402
from whyform.claims import CLAIMS  # noqa: E402

METHODS = ['graph', 'a_trigger', 'b_one_hop', 'c_flat']
KINDS = ['set_allergen', 'clear_allergen', 'flip_vegan', 'supplier']
KEY = {'allergens': 'al', 'vegan': 've', 'vegetarian': 'vg'}
TAX_Q = ('MATCH (i:Ingredient) OPTIONAL MATCH (i)-[:IS_A]->(p:Ingredient) '
         'RETURN i.id AS id, i.allergens AS al, i.vegan AS ve, i.vegetarian AS vg, collect(p.id) AS parents')


# ---------- a Python model of the store: taxonomy, parts, recipes. Truth and the flat baselines read only this ----------

class Model:
    def __init__(self, tax, products, parts):
        self.tax = {r['id']: dict(r) for r in tax}
        self.parts = {'supplier/' + i: i for i in parts}  # each part holds one ingredient
        self.recipe = {'off:' + p['code']: [('supplier/' + i if i in parts else i) for i in dict.fromkeys(p['recipe'])]
                       for p in products}
        self.name = {'off:' + p['code']: p['name'] for p in products}
        self.users = {}  # part -> products linked to it
        for pid, r in self.recipe.items():
            for x in r:
                if x in self.parts:
                    self.users.setdefault(x, []).append(pid)

    def ings(self, pid):
        return [self.parts.get(x, x) for x in self.recipe[pid]]

    def apply(self, ch):
        """Mirror of catalogue.apply; returns the undo."""
        if 'part' in ch:
            old, self.parts[ch['part']] = self.parts[ch['part']], ch['with']
            return {'part': ch['part'], 'swap': ch['with'], 'with': old}
        (key, v), = ch['set'].items()
        old, self.tax[ch['node']][KEY[key]] = self.tax[ch['node']][KEY[key]], v
        return {'node': ch['node'], 'set': {key: old}}


def nearest(m, ing, memo):
    """{col: value} per property: the nearest ancestor within 8 hops; at equal depth the alphabetically smallest value."""
    if ing in memo:
        return memo[ing]
    found, front, seen = {}, [ing], {ing}
    for _ in range(9):  # depths 0..8
        for col in KEY.values():
            vals = sorted({m.tax[x][col] for x in front if m.tax[x][col]})
            if col not in found and vals:
                found[col] = vals[0]
        front = [p for x in front for p in m.tax[x]['parents'] if p in m.tax and p not in seen]
        seen.update(front)
    memo[ing] = found
    return found


def fold(m, pid, memo):
    """The same fold as catalogue.facts."""
    near = [nearest(m, i, memo) for i in set(m.ings(pid))]
    f = {'allergens': sorted({x.strip() for n in near if n.get('al') for x in n['al'].split(',')})}
    for key in ('vegan', 'vegetarian'):
        vals = {n.get(KEY[key]) for n in near}
        f[key] = 'no' if 'no' in vals else ('yes' if vals == {'yes'} else 'maybe')
    return f


def recompute(m, pids):
    memo = {}
    return {p: catalogue.lines(fold(m, p, memo), m.name[p]) for p in pids}


def ties(m, pids):
    """(ingredient, property) pairs used by the catalogue with more than one value at the nearest depth."""
    out = set()
    for i in {i for p in pids for i in m.ings(p)}:
        front, seen = [i], {i}
        done = set()
        for _ in range(9):
            for col in KEY.values():
                vals = {m.tax[x][col] for x in front if m.tax[x][col]}
                if col not in done and vals:
                    done.add(col)
                    if len(vals) > 1:
                        out.add((i, col))
            front = [p for x in front for p in m.tax[x]['parents'] if p in m.tax and p not in seen]
            seen.update(front)
    return sorted(out)


# ---------- sampling (seeded, once on the full catalogue) ----------

def sample(tax, products, seed, n_changes, n_parts, band):
    rng = random.Random(seed)
    count = {}
    for p in products:
        for i in set(p['recipe']):
            count[i] = count.get(i, 0) + 1
    ok = sorted(i for i, k in count.items() if band[0] * len(products) <= k <= band[1] * len(products))
    parts = sorted(rng.sample(ok, min(n_parts, len(ok))))
    t = {r['id']: r for r in tax}
    eligible, front = set(count), set(count)  # ids at or above a catalogue ingredient, within 8 hops
    for _ in range(8):
        front = {p for x in front for p in t[x]['parents'] if p in t} - eligible
        eligible |= front
    eligible = sorted(eligible)
    owned = [i for i in eligible if t[i]['al']]
    allergens = sorted({x.strip() for r in tax if r['al'] for x in r['al'].split(',')})
    vocab = sorted(count)
    n_tax = n_changes // 2
    n_clear = n_flip = n_tax // 3
    out = []
    for _ in range(n_tax - n_clear - n_flip):
        out.append({'kind': 'set_allergen', 'node': rng.choice(eligible), 'set': {'allergens': rng.choice(allergens)}})
    for _ in range(n_clear):
        out.append({'kind': 'clear_allergen', 'node': rng.choice(owned), 'set': {'allergens': None}})
    for _ in range(n_flip):
        node = rng.choice(eligible)
        out.append({'kind': 'flip_vegan', 'node': node, 'set': {'vegan': 'yes' if t[node]['ve'] == 'no' else 'no'}})
    for _ in range(n_changes - n_tax) if parts else ():
        part = rng.choice(parts)
        out.append({'kind': 'supplier', 'part': 'supplier/' + part, 'swap': part,
                    'with': rng.choice([v for v in vocab if v != part])})  # a swap to itself is no change
    rng.shuffle(out)  # mixed order, so the C3 batches of 5 consecutive changes mix kinds
    return parts, out


def pct(xs, q):
    s = sorted(xs)
    return round(s[max(0, math.ceil(q * len(s)) - 1)] * 1000, 2) if s else None


def props(ch):
    return {'allergens'} if 'allergens' in ch.get('set', {}) else ({'vegan'} if 'set' in ch else set(engine.FOOD))


# ---------- the experiment ----------

def run(connect=catalogue.open_store, products=None, sizes=(100, 300, 1000), n_changes=200, seed=13, n_parts=20,
        band=(0.02, 0.15), c3=True):
    products = list(products)
    random.Random(seed).shuffle(products)  # sizes are prefixes of the seed 13 shuffle (as catalogue.export)
    c = connect()
    tax = engine.q(c, TAX_Q)
    parts, changes = sample(tax, products, seed, n_changes, n_parts, band)
    own = {r['id']: r['al'] for r in tax}
    res = {'seed': seed, 'n_products': len(products), 'parts': parts, 'changes': changes, 'sizes': {}, 'per_change': {},
           'noop_set_allergen': sum(ch['kind'] == 'set_allergen' and own[ch['node']] == ch['set']['allergens'] for ch in changes)}
    for n in sizes:
        c = c if n == sizes[0] else connect()
        res['sizes'][str(n)], res['per_change'][str(n)], extra = one_size(c, tax, products[:n], parts, changes, c3 and n == max(sizes))
        res.update(extra)
    big = res['sizes'][str(max(sizes))]
    g = big['graph']['wrong_lines']
    res['pass'] = {'c1': g == 0,
                   'a_10x': big['a_trigger']['wrong_lines'] >= 10 * max(g, 1),
                   'b_10x': big['b_one_hop']['wrong_lines'] >= 10 * max(g, 1),
                   'cost_10pct': big['graph']['recomputed'] <= 0.1 * big['c_flat']['recomputed'],
                   'wasm_p50': 'pending'}
    py = all(v for k, v in res['pass'].items() if k != 'wasm_p50')
    res['pass']['all'] = 'pending' if py else False
    return res


def wasm(res, path=os.path.join(ROOT, 'results', 'catalogue-browser.json')):
    """Clause 4 from node scripts/bench_catalogue.mjs. Only a 1,000-product, 200-change file counts; else it stays pending."""
    b = None
    if os.path.exists(path):
        with open(path, encoding='utf-8') as fh:
            b = json.load(fh)
    if not b or b.get('n_products') != 1000 or b.get('n_changes') != len(res['changes']) or len(res['changes']) != 200:
        return res
    res['wasm'] = b
    res['pass']['wasm_p50'] = b['p50_ms'] < 200
    res['pass']['all'] = all(v is True for k, v in res['pass'].items() if k != 'all')
    return res


def one_size(c, tax, products, parts, changes, big):
    catalogue.load(c, products, parts)
    m = Model(tax, products, parts)
    pids = sorted(m.recipe)
    base = recompute(m, pids)
    gbase = {p: catalogue.lines(f, m.name[p]) for p, f in catalogue.facts(c, pids).items()}
    assert gbase == base, 'graph and truth disagree before any change'
    index = {}  # (b): exact id -> products listing it, directly or in a part
    for p in pids:
        for x in m.recipe[p]:
            for i in {x, m.parts.get(x, x)}:
                index.setdefault(i, set()).add(p)
    stats = {k: {'wrong_lines': 0, 'recomputed': 0, 't': []} for k in METHODS}
    rows = []
    for ch in changes:
        row = {'kind': ch['kind'], 'recomputed': {}, 'wrong': {}}
        # graph, timed: apply, touched, facts, lines
        t0 = time.perf_counter()
        undo = catalogue.apply(c, ch)
        hit = catalogue.touched(c, ch)
        got = {p: catalogue.lines(f, m.name[p]) for p, f in catalogue.facts(c, hit).items()}
        t_graph = time.perf_counter() - t0
        mundo = m.apply(ch)
        truth = recompute(m, pids)
        moved = {p for p in pids if truth[p] != base[p]}
        outs = {'graph': (got, t_graph)}
        for name, pick in (('a_trigger', lambda: m.users.get(ch.get('part'), [])),
                           ('b_one_hop', lambda: sorted(index.get(ch.get('node') or ch['swap'], ()))),
                           ('c_flat', lambda: pids)):
            t0 = time.perf_counter()
            out = recompute(m, pick())
            outs[name] = (out, time.perf_counter() - t0)
        for name, (out, t) in outs.items():
            wrong = sum(1 for p in moved | set(out) for k, v in out.get(p, base[p]).items() if v != truth[p][k])
            row['recomputed'][name], row['wrong'][name] = len(out), wrong
            stats[name]['wrong_lines'] += wrong
            stats[name]['recomputed'] += len(out)
            stats[name]['t'].append(t)
        rows.append(row)
        catalogue.apply(c, undo)
        m.apply(mundo)
    sizes = {k: {'wrong_lines': s['wrong_lines'], 'recomputed': s['recomputed'],
                 'recomputed_per_change': round(s['recomputed'] / max(1, len(changes)), 2),
                 'p50_ms': pct(s['t'], 0.5), 'p95_ms': pct(s['t'], 0.95)} for k, s in stats.items()}
    extra = {}
    if big:
        extra['by_kind'] = {kd: {'n': sum(r['kind'] == kd for r in rows),
                                 **{k: {'wrong_lines': sum(r['wrong'][k] for r in rows if r['kind'] == kd),
                                        'recomputed': sum(r['recomputed'][k] for r in rows if r['kind'] == kd)} for k in METHODS}}
                            for kd in KINDS}
        tied = ties(m, pids)
        extra['ties'] = {'n': len(tied), 'pairs': ['%s %s' % t for t in tied]}
        extra['c3'] = c3_batches(c, m, pids, base, changes, index)
        extra['miss_rate'] = miss_rate(m, products)
        after = {p: catalogue.lines(f, m.name[p]) for p, f in catalogue.facts(c, pids).items()}
        assert after == base, 'undo did not restore the catalogue'
    return sizes, rows, extra


def chain(m, batch):
    """Apply a batch to the model in order. A later swap on a part swaps whatever the part holds by then."""
    undos = []
    for ch in batch:
        if 'part' in ch:
            ch = dict(ch, swap=m.parts[ch['part']])
        undos.append(m.apply(ch))
    return undos


def c3_batches(c, m, pids, base, changes, index):
    """40 batches of 5 consecutive changes. A changed line scores when a method names >= 1 true cause and no false one.
    True causes by leave one out. A method names change k for line L of product p when it would recompute p for k and k
    moves a property L reads (supplier swaps move all three). flat_per_change (added after round 4, see the prereg
    deviations) recomputes the whole catalogue once per change, each applied alone from the base, and names change k
    for line L of product p when that single-change recompute moves L. Cost is products recomputed per batch."""
    uses = {k: set(CLAIMS[k][1]) for k in catalogue.FOOD_LINES}
    score = {k: 0 for k in METHODS + ['flat_per_change']}
    cost = {k: 0 for k in score}
    changed_lines = batches = 0
    for b in range(0, len(changes) - 4, 5):
        batch = changes[b:b + 5]
        batches += 1
        g_undo, m_undo, hits = [], [], []
        for ch in batch:  # the graph, in order on the store; the model follows so a later swap sees the current part
            if 'part' in ch:
                ch = dict(ch, swap=m.parts[ch['part']])
            g_undo.append(catalogue.apply(c, ch))
            hits.append(set(catalogue.touched(c, ch)))
            m_undo.append(m.apply(ch))
        full = recompute(m, pids)
        for u in reversed(g_undo):
            catalogue.apply(c, u)
        for u in reversed(m_undo):
            m.apply(u)
        loo = []
        for k in range(5):
            undos = chain(m, batch[:k] + batch[k + 1:])
            loo.append(recompute(m, pids))
            for u in reversed(undos):
                m.apply(u)
        single = []  # flat per change: one full recompute per change, applied alone from the base
        for ch in batch:
            undos = chain(m, [ch])
            single.append(recompute(m, pids))
            for u in reversed(undos):
                m.apply(u)
        named = {'graph': hits,
                 'a_trigger': [set(m.users.get(ch.get('part'), [])) for ch in batch],
                 'b_one_hop': [index.get(ch.get('node') or ch['swap'], set()) for ch in batch],
                 'c_flat': [set()] * 5}
        cost['graph'] += len(set().union(*hits))
        cost['a_trigger'] += len(set().union(*named['a_trigger']))
        cost['b_one_hop'] += len(set().union(*named['b_one_hop']))
        cost['c_flat'] += len(pids)
        cost['flat_per_change'] += 5 * len(pids)
        for p in pids:
            for L in catalogue.FOOD_LINES:
                if full[p][L] == base[p][L]:
                    continue
                changed_lines += 1
                true = {k for k in range(5) if loo[k][p][L] != full[p][L]}
                for meth, sets in named.items():
                    names = {k for k in range(5) if p in sets[k] and props(batch[k]) & uses[L]}
                    if names and names <= true:
                        score[meth] += 1
                names = {k for k in range(5) if single[k][p][L] != base[p][L]}
                if names and names <= true:
                    score['flat_per_change'] += 1
    return {'batches': batches, 'changed_lines': changed_lines, 'recomputed': cost,
            'recomputed_per_batch': {k: round(v / max(1, batches), 1) for k, v in cost.items()},
            'scored': score, 'share': {k: round(v / changed_lines, 3) if changed_lines else None for k, v in score.items()}}


def miss_rate(m, products):
    """Over products with declared allergens (src original): declared allergens missed by an ingredient-only lookup,
    and by the full walk. Raw recipes, base taxonomy."""
    memo, n_p, n_d, miss1, missw = {}, 0, 0, 0, 0
    for p in products:
        if not p['declared_allergens'] or p['src'] != 'original':
            continue
        n_p += 1
        ids = list(dict.fromkeys(p['recipe']))
        own = {x.strip() for i in ids if m.tax[i]['al'] for x in m.tax[i]['al'].split(',')}
        walk = {x.strip() for i in ids if nearest(m, i, memo).get('al') for x in nearest(m, i, memo)['al'].split(',')}
        for a in p['declared_allergens']:
            n_d += 1
            miss1 += a not in own
            missw += a not in walk
    return {'products': n_p, 'declared': n_d, 'missed_one_hop': miss1, 'missed_walk': missw,
            'one_hop': round(miss1 / n_d, 3) if n_d else None, 'walk': round(missw / n_d, 3) if n_d else None}


# ---------- publish ----------

def mark(v):
    return 'MET' if v is True else ('pending' if v == 'pending' else 'NOT MET')


def clause4(res):
    w = res.get('wasm')
    if not w:
        return '4. Graph p50 under 200 ms in Relate WASM (Node 22) at 1,000: **pending** (run `node scripts/bench_catalogue.mjs`).'
    return (f"4. Graph p50 under 200 ms in Relate WASM (Node 22) at 1,000: **{mark(res['pass']['wasm_p50'])}** "
            f"({w['p50_ms']} ms p50, {w['p95_ms']} ms p95, n = {w['n_changes']} changes on {w['n_products']} products, "
            f"Node {w['node']}, {w['date']}, `node scripts/bench_catalogue.mjs`; the {w['load_ms']} ms catalogue load is not in p50; "
            'raw numbers in `results/catalogue-browser.json`). In the studio tab the demo button (31 products) read 18 to 130 ms over '
            'n = 9 presses in Chrome on the 8 GB laptop on 2026-12-07: it times the same span (apply, touched, facts, lines) on a live page, '
            'so it differs from the Node p50.')


def report(res, secs, bars):
    N, C, big = res['n_products'], len(res['changes']), str(max(int(k) for k in res['sizes']))
    kinds = {k: sum(ch['kind'] == k for ch in res['changes']) for k in KINDS}
    out = [f"# Catalogue eval: taxonomy and supplier changes across {N} real bars", '',
           f"Run {res['date']}, seed {res['seed']}, `python eval/run_catalogue.py` ({secs:.0f}s on an 8 GB laptop). "
           'Preregistration: `eval/PREREG-catalogue.md`. Raw numbers: `results/catalogue.json`.', '',
           f"Data: {N} Open Food Facts cereal and energy bars ({bars['source']}, fetched {bars['fetched']}, {bars['license']}). "
           f"Recipes are real. The {len(res['parts'])} shared supplier parts are **synthetic links on real products** "
           f"(seed {res['seed']}, ids listed by 2% to 15% of the {N} products).", '',
           f"Changes: n = {C} ({', '.join(f'{v} {k}' for k, v in kinds.items())}), sampled once at {N} and reused at every "
           'size. Each change is applied alone, scored against a full Python recompute, then undone. '
           f"Lines scored per product: {len(catalogue.FOOD_LINES)} ({', '.join(catalogue.FOOD_LINES)}).", '']
    names = {'graph': '**graph** (Relate)', 'a_trigger': '(a) per-product trigger', 'b_one_hop': '(b) one-hop index',
             'c_flat': '(c) full flat recompute'}
    for n, row in res['sizes'].items():
        out += [f"## {n} products, n = {C} changes, {int(n) * len(catalogue.FOOD_LINES) * C} line checks", '',
                '| Method | C1 wrong lines left | products recomputed (per change) | p50 ms | p95 ms |', '|---|---|---|---|---|']
        out += [f"| {names[k]} | {v['wrong_lines']} | {v['recomputed']} ({v['recomputed_per_change']}) | {v['p50_ms']} | {v['p95_ms']} |"
                for k, v in row.items()]
        out.append('')
    out += ['Times are Python wall time per change (n = %d each). Graph time covers `apply`, `touched`, `facts` and `lines` '
            'in Relate 1.5.0 (Python); the flat methods are timed on lookup, recompute and render. ' % C
            + (res['timing_note'] + ' ' if res.get('timing_note') else ''), '',
            f'## By change kind, at {big} products', '',
            '| Kind | n | graph wrong / recomputed | (a) | (b) | (c) |', '|---|---|---|---|---|---|']
    for kd, v in res['by_kind'].items():
        out.append(f"| {kd} | {v['n']} | " + ' | '.join(f"{v[k]['wrong_lines']} / {v[k]['recomputed']}" for k in METHODS) + ' |')
    c3, mr, ps = res['c3'], res['miss_rate'], res['pass']
    out += ['', f"## C3 cause naming (reported only), at {big} products", '',
            f"{c3['batches']} batches of 5 consecutive changes, n = {c3['changed_lines']} changed lines. A line scores when "
            'the method names at least one true cause (leave one out) and no false one. A method names change k for a line '
            'when it would recompute the product for k and k moves a property the line reads (a supplier swap moves all three).', '',
            '(e) flat per change (added after the round 4 review, a stronger baseline): one full flat recompute per change '
            'in the batch, each applied alone from the base, naming the changes whose single-change diff moves the line. '
            'Cost is products recomputed per batch (finding which lines moved in the batch also needs one more full '
            'recompute for every flat method; not counted).', '',
            '| Method | lines scored | share | products recomputed per batch |', '|---|---|---|---|']
    names = {**names, 'flat_per_change': '(e) flat per change'}
    out += [f"| {names[k]} | {c3['scored'][k]} / {c3['changed_lines']} | {c3['share'][k]} | {c3['recomputed_per_batch'][k]} |"
            for k in METHODS + ['flat_per_change']]
    out += ['', '## Real-data one-hop miss rate (reported only)', '',
            f"Over n = {mr['products']} products with declared allergens and `src: original`, n = {mr['declared']} declared "
            f"allergens: an ingredient-only lookup misses {mr['missed_one_hop']} ({mr['one_hop']:.1%}); the full taxonomy walk "
            f"misses {mr['missed_walk']} ({mr['walk']:.1%}).", '',
            f"Ties (equal-depth ancestors with different values, broken alphabetically): {res['ties']['n']} "
            f"ingredient-property pairs used by the {big} products ({', '.join(res['ties']['pairs']) or 'none'}).", '',
            '## Pass rule', '',
            f"1. Graph C1 = 0 at {big}: **{mark(ps['c1'])}** ({res['sizes'][big]['graph']['wrong_lines']} wrong lines, n = {C} changes).",
            f"2. (a) leaves at least 10x the graph (at least 10 with the graph at 0): **{mark(ps['a_10x'])}** "
            f"({res['sizes'][big]['a_trigger']['wrong_lines']}). (b): **{mark(ps['b_10x'])}** ({res['sizes'][big]['b_one_hop']['wrong_lines']}).",
            f"3. Graph recomputes at most 10% of what (c) recomputes at {big}: **{mark(ps['cost_10pct'])}** "
            f"({res['sizes'][big]['graph']['recomputed']} of {res['sizes'][big]['c_flat']['recomputed']}, "
            f"{res['sizes'][big]['graph']['recomputed'] / res['sizes'][big]['c_flat']['recomputed']:.1%}).",
            clause4(res), '',
            f"Pass rule: **{mark(ps['all'])}** ("
            + ('all four clauses MET' if ps['all'] is True else 'clauses 1 to 3 MET, clause 4 pending' if ps['all'] == 'pending'
               else 'a clause above is NOT MET') + ').', '',
            '## Stated limits', '',
            '- (c) ties with the graph on C1. The graph\'s win over (c) is cost (products recomputed), not correctness. '
            'In Python wall time the graph is slower than (c) at p95 at every size ('
            + ', '.join(f"{v['graph']['p95_ms']} vs {v['c_flat']['p95_ms']}" for v in res['sizes'].values())
            + ' ms at ' + '/'.join(res['sizes']) + ' products) and at p50 at '
            + (' and '.join(n for n, v in res['sizes'].items() if v['graph']['p50_ms'] > v['c_flat']['p50_ms']) or 'no size')
            + f"; its win is products recomputed ({res['sizes'][big]['graph']['recomputed'] / res['sizes'][big]['c_flat']['recomputed']:.1%} "
            f"of (c) at {big}), not Python speed.",
            '- (a) and (b) tie on supplier changes (see the by-kind table).',
            '- A hand-built closure table (ancestor to products) would match the graph.',
            '- Open Food Facts data is crowd-sourced. Supplier parts are synthetic links.', '',
            '## Deviations', '',
            '- A supplier swap draws its new ingredient from the catalogue vocabulary minus the part\'s own id (a swap to '
            'itself is no change). The prereg does not say.',
            '- The 200 changes are shuffled once (same seed) after sampling, so the C3 batches of 5 consecutive changes mix '
            'kinds. Order does not affect C1 or C2 (each change is scored alone).',
            '- In a C3 batch, a later swap on a part already swapped earlier in the batch swaps whatever the part holds by '
            'then (otherwise it could not apply).',
            '- C3 needs a rule for which change a method names per line; the rule used is stated in the C3 section. '
            'C3 is run at the largest size only.',
            f"- {res['noop_set_allergen']} of {kinds['set_allergen']} set_allergen changes sets the value the node already "
            'has (a no-op), as drawn by the preregistered uniform sampling; it is kept.',
            '- `run()` takes `n_parts` and `band` keywords so the unit test can use a 6-product fixture (whose 2% to 15% band '
            'is empty); this run uses the preregistered values (20, 2% to 15%).',
            '- C3 baseline (e) flat per change was added on 2026-12-07 after the round 4 review as a stronger baseline; '
            'see the prereg deviations.',
            '- The API\'s `allergens` field stands in for `allergens_tags` (see the prereg deviations), and the miss rate '
            'uses the raw recipe ids (before supplier parts).',
            '- On 2026-12-08 the vegan answer rule changed: it now names only animal-derived ingredients. The baselines\' wrong '
            'lines and the C3 n moved; the graph\'s wrong lines (0) and products recomputed did not. See the prereg deviations.', '']
    return '\n'.join(out)


def main():
    with open(catalogue.BARS, encoding='utf-8') as fh:
        bars = json.load(fh)
    t0 = time.time()
    res = wasm(run(products=bars['products']))
    secs = time.time() - t0
    res = {'date': datetime.date.today().isoformat(), **res,
           'synthetic': {'recipes': bool(bars['synthetic']), 'supplier_parts': True}, 'runtime_s': round(secs, 1)}
    os.makedirs(os.path.join(ROOT, 'results'), exist_ok=True)
    with open(os.path.join(ROOT, 'results', 'catalogue.json'), 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(res, fh, indent=1)
    with open(os.path.join(ROOT, 'results', 'CATALOGUE.md'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(report(res, secs, bars))
    ok = res['pass']['all']
    print(f"{'PASS' if ok is True else 'FAIL' if ok is False else 'Clauses 1-3 PASS; WASM clause pending'}. {secs:.0f}s: " +
          ', '.join(f'{k}={v}' for k, v in res['pass'].items()))
    browser = os.path.exists(os.path.join(ROOT, 'results', 'catalogue-browser.json'))
    return 0 if ok is True or (ok == 'pending' and not browser) else 1


if __name__ == '__main__':
    if sys.argv[1:]:  # --help, or anything else: print usage, run nothing, write nothing
        print(__doc__)
        sys.exit(0 if sys.argv[1] in ('-h', '--help') else 2)
    sys.exit(main())
