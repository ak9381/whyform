"""Preregistered eval (eval/PREREG.md): after an edit, which method leaves wrong lines, and which rewrites approved lines it
did not need to?

  python eval/run_eval.py        writes results/eval-dev.json, results/eval-heldout.json, results/SUMMARY.md

40 synthetic products (20 dev, 20 held out) from real Open Food Facts ingredient ids, 30 edits each.
Every method starts each edit from the true lines, so each edit is scored on its own.
"""
import datetime, json, os, random, re, sys, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from whyform import engine, pricing  # noqa: E402
from whyform.claims import CLAIMS, render  # noqa: E402
from whyform.off import parse  # noqa: E402

OFF = os.path.join(ROOT, 'data', 'sources', 'off-ingredients', 'ingredients.txt')
SEED = 13
N_PRODUCTS, N_EDITS, APPROVE_SHARE = 40, 30, 0.3
METHODS = ['find_replace', 'one_hop', 'regenerate_all', 'recompute_flat', 'graph']
DERIVED_ALL = list(pricing.DERIVED) + engine.FOOD  # what a full recompute touches
# Common snack ingredients; every id is checked against the taxonomy at startup.
POOL = ['en:oat-flakes', 'en:almond', 'en:peanut', 'en:jaggery', 'en:dark-chocolate', 'en:milk-chocolate', 'en:whey',
        'en:ghee', 'en:paneer', 'en:chickpea-flour', 'en:coconut-oil', 'en:cashew-nuts', 'en:wheat-flour', 'en:rice-flour',
        'en:millet', 'en:finger-millet', 'en:date', 'en:honey', 'en:cocoa-powder', 'en:skimmed-milk-powder',
        'en:soya-lecithin', 'en:sea-salt', 'en:sunflower-oil', 'en:butter', 'en:pea-protein', 'en:gelatin', 'en:quinoa',
        'en:raisin', 'en:pistachio-nuts', 'en:sesame-seeds', 'en:casein', 'en:egg', 'en:coconut-sugar', 'en:cocoa-butter',
        'en:sunflower-lecithin', 'en:milk-solids', 'en:cardamom', 'en:hazelnut', 'en:flax-seed', 'en:yogurt']
PRICE_CHOICES = {'mrp': list(range(149, 1000, 10)), 'sale_pct': [0, 10, 15, 20, 25, 30, 40], 'code_pct': [0, 5, 10, 15],
                 'ship_threshold': [299, 399, 499, 599], 'ship_fee': [29, 49, 59, 79], 'emi_months': [3, 6, 9],
                 'return_days': [7, 10, 15, 30]}
PROOF_CHOICES = {'review_avg': [round(3.5 + x / 10, 1) for x in range(15)], 'review_count': [0, 5, 12, 19, 20, 48, 212, 960],
                 'rival_price': list(range(199, 700, 25))}


# ---------- ground truth: plain Python, full ancestor walk (this is also the recompute_flat method) ----------

def nearest(nodes, ing, onehop=False):
    """Per property, the value on the nearest ancestor (IS_A*0..8, as the engine walks). onehop: the ingredient only."""
    found, front, seen = {}, [ing], {ing}
    for _ in range(1 if onehop else 9):
        for key in engine.FOOD:
            vals = sorted({nodes[x]['props'][key] for x in front if nodes[x]['props'].get(key)})
            if key not in found and vals:
                found[key] = vals[0]  # no ties at equal depth in POOL (checked in main)
        front = [p for x in front for p in nodes[x]['parents'] if p in nodes and p not in seen]
        seen.update(front)
    return found


def food(nodes, ings, onehop=False):
    near = {i: nearest(nodes, i, onehop) for i in set(ings)}
    out = {'allergens': sorted({x.strip() for n in near.values() if n.get('allergens') for x in n['allergens'].split(',')})}
    for key in ('vegan', 'vegetarian'):
        vals = {n.get(key) for n in near.values()}
        out[key] = 'no' if 'no' in vals else ('yes' if vals == {'yes'} else 'maybe')
    return out


def leaves(recipe):
    return [i for ings in recipe.values() for i in ings]


def all_facts(nodes, base, recipe, extra, onehop=False):
    return {**pricing.derive(base), **food(nodes, leaves(recipe), onehop), **extra}


def render_all(facts, name):
    return {cid: render(cid, facts, name) for cid in CLAIMS}


def diff_lines(prev, texts):
    """A line whose text moved is rewritten and loses approval; a line that reads the same stays as it was."""
    return {cid: prev[cid] if texts[cid] == prev[cid]['text'] else {'text': texts[cid], 'shown': texts[cid], 'approved': False}
            for cid in CLAIMS}


# ---------- products and edits (synthetic, fixed seed) ----------

def make_product(r, i):
    recipe = {'': r.sample(POOL, r.randint(3, 5))}
    for part in r.sample(['coating', 'filling', 'chocolate chips', 'crunch'], r.randint(1, 2)):
        recipe[part] = r.sample(POOL, r.randint(2, 3))
    base = {k: r.choice(v) for k, v in PRICE_CHOICES.items()}
    rival = {'name': f'Rival bar {i}', 'price': r.choice(PROOF_CHOICES['rival_price']), 'recipe': r.sample(POOL, 4)} \
        if r.random() < 0.5 else None
    return {'id': f'eval-{i:02d}', 'name': f'Eval Bar {i}', 'note': 'synthetic eval product, real OFF ingredient ids',
            'recipe': recipe[''] + [{'part': p, 'contains': v} for p, v in recipe.items() if p],
            'pricing': base, 'rival': rival,
            'proof': {'review_avg': r.choice(PROOF_CHOICES['review_avg']), 'review_count': r.choice(PROOF_CHOICES['review_count'])}}


def make_edit(r, recipe, base, extra):
    roll = r.random()
    if roll < 0.5:
        part = r.choice(list(recipe))
        ings = recipe[part]
        kind = r.choice(['swap', 'swap', 'add', 'remove'] if len(ings) > 1 else ['swap', 'add'])
        outside = [p for p in POOL if p not in ings]
        ch = {'swap': {'swap': r.choice(ings), 'with': r.choice(outside)}, 'add': {'add': r.choice(outside)},
              'remove': {'remove': r.choice(ings)}}[kind]
        if part:
            ch['part'] = part
        return 'recipe', ch
    choices = PRICE_CHOICES if roll < 0.85 else PROOF_CHOICES
    key = r.choice(list(choices))
    cur = base.get(key, extra.get(key))
    return ('pricing' if choices is PRICE_CHOICES else 'proof_rival'), {'fact': key, 'value': r.choice([v for v in choices[key] if v != cur])}


def apply_truth(recipe, base, extra, ch):
    recipe, base, extra = {k: list(v) for k, v in recipe.items()}, dict(base), dict(extra)
    if 'fact' in ch:
        (base if ch['fact'] in pricing.BASE else extra)[ch['fact']] = ch['value']
    else:
        ings = recipe[ch.get('part', '')]
        if 'swap' in ch:
            ings[ings.index(ch['swap'])] = ch['with']
        elif 'add' in ch:
            ings.append(ch['add'])
        else:
            ings.remove(ch['remove'])
    return recipe, base, extra


# ---------- the four baselines ----------

def find_replace(prev, ch, old_val):
    """Today's edit: replace the old value's text with the new one wherever it appears. Recipe lines never name the
    ingredient, so a recipe edit changes no line. Derived numbers (sale price, savings, EMI) are left as they were."""
    if 'fact' not in ch:
        return {cid: dict(v) for cid, v in prev.items()}, 0
    pat = re.compile(rf'(?<![\d.]){re.escape(str(old_val))}(?![\d.])')
    sub = lambda s: None if s is None else pat.sub(str(ch['value']), s)
    return {cid: {'text': sub(v['text']), 'shown': sub(v['shown']), 'approved': v['approved']} for cid, v in prev.items()}, 0


def one_hop(nodes, prev_facts, recipe, base, extra, ch, prev, name):
    """Recipe edit: each ingredient's own properties only. Fact edit: recompute only the facts read straight from it."""
    facts = dict(prev_facts, **base, **extra)
    if 'fact' in ch:
        direct = [k for k, (ins, _) in pricing.DERIVED.items() if ch['fact'] in ins]
        for k in direct:
            facts[k] = pricing.DERIVED[k][1](facts)
        n = len(direct)
    else:
        facts.update(food(nodes, leaves(recipe), onehop=True))
        n = len(engine.FOOD)
    return diff_lines(prev, render_all(facts, name)), n


def regenerate_all(truth_texts):
    return {cid: {'text': t, 'shown': t, 'approved': False} for cid, t in truth_texts.items()}, len(DERIVED_ALL)


def graph_lines(c, pid):
    return {r['k']: {'text': r['t'], 'shown': r['s'], 'approved': r['a']}
            for r in engine.q(c, 'MATCH (cl:Claim {product: $p}) RETURN cl.key AS k, cl.text AS t, cl.shown AS s, cl.approved AS a', p=pid)}


# ---------- run ----------

def run_split(nodes, products, seed):
    c = engine.connect(':memory:')
    engine.load_taxonomy(c, OFF)
    zero = {'M1': 0, 'M2': 0, 'M3': 0}
    tot = {m: dict(zero) for m in METHODS}
    by_kind = {k: {m: dict(zero) for m in METHODS} for k in ('recipe', 'pricing', 'proof_rival')}
    counts = {'products': len(products), 'edits': 0, 'lines_scored': 0, 'approved_lines_at_edit': 0, 'lines_that_had_to_change': 0,
              'edits_by_kind': {'recipe': 0, 'pricing': 0, 'proof_rival': 0}}
    for prod in products:
        r = random.Random(f'{seed}:{prod["id"]}')
        pid, name = prod['id'], prod['name']
        engine.add_product(c, prod)
        recipe = {'': [x for x in prod['recipe'] if isinstance(x, str)],
                  **{x['part']: list(x['contains']) for x in prod['recipe'] if not isinstance(x, str)}}
        base = dict(prod['pricing'])
        rv = prod['rival']
        rf = food(nodes, rv['recipe']) if rv else {'allergens': [], 'vegan': ''}
        extra = {'review_avg': prod['proof']['review_avg'], 'review_count': prod['proof']['review_count'],
                 'rival_price': rv['price'] if rv else 0, 'rival_name': rv['name'] if rv else '',
                 'rival_allergens': rf['allergens'], 'rival_vegan': rf['vegan']}
        facts = all_facts(nodes, base, recipe, extra)
        texts = render_all(facts, name)
        assert graph_lines(c, pid) == {k: {'text': t, 'shown': t, 'approved': False} for k, t in texts.items()}, pid
        keep = sorted(cid for cid, t in texts.items() if t is not None and r.random() < APPROVE_SHARE)  # 30% approved

        def reapprove(lines, n):  # the person re-approves their lines in new wording after a rewrite
            for cid in keep:
                if not lines[cid]['approved'] and lines[cid]['text'] is not None:
                    w = f'[house style v{n}] {lines[cid]["text"]}'
                    lines[cid] = {'text': lines[cid]['text'], 'shown': w, 'approved': True}
                    engine.approve(c, pid, cid, w)
            return lines

        truth = reapprove({k: {'text': t, 'shown': t, 'approved': False} for k, t in texts.items()}, 0)
        for n in range(1, N_EDITS + 1):
            kind, ch = make_edit(r, recipe, base, extra)
            old_val = base.get(ch.get('fact'), extra.get(ch.get('fact')))
            recipe, base, extra = apply_truth(recipe, base, extra, ch)
            new_facts = all_facts(nodes, base, recipe, extra)
            new_texts = render_all(new_facts, name)
            want = diff_lines(truth, new_texts)
            res = engine.edit(c, pid, ch)
            outs = {'find_replace': find_replace(truth, ch, old_val),
                    'one_hop': one_hop(nodes, facts, recipe, base, extra, ch, truth, name),
                    'regenerate_all': regenerate_all(new_texts),
                    'recompute_flat': (want, len(DERIVED_ALL)),
                    'graph': (graph_lines(c, pid), len(res['reachable_facts']))}
            counts['edits'] += 1
            counts['edits_by_kind'][kind] += 1
            counts['lines_scored'] += len(CLAIMS)
            counts['approved_lines_at_edit'] += sum(v['approved'] for v in truth.values())
            counts['lines_that_had_to_change'] += sum(want[k]['text'] != truth[k]['text'] for k in CLAIMS)
            for m, (out, recomputed) in outs.items():
                m1 = sum(out[k]['text'] != want[k]['text'] for k in CLAIMS)
                m2 = sum(truth[k]['approved'] and want[k]['text'] == truth[k]['text'] and out[k]['shown'] != truth[k]['shown']
                         for k in CLAIMS)
                for bucket in (tot[m], by_kind[kind][m]):
                    bucket['M1'] += m1
                    bucket['M2'] += m2
                    bucket['M3'] += recomputed
            truth, facts = reapprove(want, n), new_facts
            if graph_lines(c, pid) != truth:  # the store is never reset, so a drift would also show up in later edits

                counts.setdefault('graph_drift_edits', 0)
                counts['graph_drift_edits'] += 1
    return {'counts': counts, 'totals': tot, 'by_edit_kind': by_kind}


def pass_rule(res):
    t = res['totals']
    g = t['graph']
    beats = {m: t[m]['M1'] >= 10 * max(g['M1'], 1) or t[m]['M2'] >= 10 * max(g['M2'], 1)
             for m in ('find_replace', 'one_hop', 'regenerate_all')}
    return {'graph_M1_zero': g['M1'] == 0, 'graph_M2_zero': g['M2'] == 0, 'beats_by_10x': beats,
            'passed': g['M1'] == 0 and g['M2'] == 0 and all(beats.values())}


def table(res):
    t, n = res['totals'], res['counts']['edits']
    rows = ['| Method | M1 wrong lines left | M2 approved lines needlessly rewritten | M3 facts recomputed (per edit) |',
            '|---|---|---|---|']
    for m in METHODS:
        name = f'**{m}** (Relate)' if m == 'graph' else m
        rows.append(f"| {name} | {t[m]['M1']} | {t[m]['M2']} | {t[m]['M3']} ({t[m]['M3'] / n:.2f}) |")
    return '\n'.join(rows)


def kind_table(res):
    rows = ['| Edit kind | edits | ' + ' | '.join(METHODS) + ' |', '|---|---|' + '---|' * len(METHODS)]
    for k, v in res['by_edit_kind'].items():
        rows.append(f"| {k} | {res['counts']['edits_by_kind'][k]} | " + ' | '.join(f"{v[m]['M1']} / {v[m]['M2']}" for m in METHODS) + ' |')
    return '\n'.join(rows)


def main():
    if not os.path.exists(OFF):
        raise SystemExit('missing data/sources/off-ingredients/ingredients.txt: it is committed; restore it with git')
    t0 = time.time()
    nodes = parse(OFF)
    missing = [p for p in POOL if p not in nodes]
    assert not missing, f'not in the taxonomy: {missing}'
    r = random.Random(SEED)
    products = [make_product(r, i) for i in range(N_PRODUCTS)]
    order = list(range(N_PRODUCTS))
    r.shuffle(order)
    splits = {'dev': [products[i] for i in sorted(order[:20])], 'heldout': [products[i] for i in sorted(order[20:])]}
    out_dir = os.path.join(ROOT, 'results')
    os.makedirs(out_dir, exist_ok=True)
    today = datetime.date.today().isoformat()
    results = {}
    for split, prods in splits.items():
        res = run_split(nodes, prods, SEED)
        res.update(split=split, seed=SEED, date=today, pass_rule=pass_rule(res), products=[p['id'] for p in prods],
                   pool_size=len(POOL), seconds=round(time.time() - t0, 1))
        results[split] = res
        with open(os.path.join(out_dir, f'eval-{split}.json'), 'w', encoding='utf-8', newline='\n') as fh:
            json.dump(res, fh, indent=1)
        print(f'{split}: {res["counts"]["edits"]} edits, pass={res["pass_rule"]["passed"]}, {res["seconds"]}s')
        print(table(res))
    write_summary(results, today, out_dir)


def write_summary(results, today, out_dir):
    h, d = results['heldout'], results['dev']
    g = h['totals']['graph']
    verdict = 'MET' if h['pass_rule']['passed'] else 'NOT MET'
    c = h['counts']
    text = f"""# Eval results: fact and recipe edits on generated lines

Run {today}, seed {SEED}, `python eval/run_eval.py` ({h['seconds']}s for both splits). Preregistration: `eval/PREREG.md`.
Raw numbers: `results/eval-heldout.json`, `results/eval-dev.json`.

## Held out (headline): {c['products']} products, {c['edits']} edits, {c['lines_scored']} lines scored

{table(h)}

Pass rule: **{verdict}**. Graph M1 = {g['M1']}, M2 = {g['M2']}; beats each of find_replace, one_hop, regenerate_all by 10x
on M1 or M2: {', '.join(f'{m} {"yes" if v else "no"}' for m, v in h['pass_rule']['beats_by_10x'].items())}.
(With graph at 0, "10x" is read as the baseline reaching at least 10.)

M1 / M2 by edit kind:

{kind_table(h)}

## Dev: {d['counts']['products']} products, {d['counts']['edits']} edits

{table(d)}

Pass rule on dev: **{'MET' if d['pass_rule']['passed'] else 'NOT MET'}**.

{kind_table(d)}

## What the numbers say

- **recompute_flat also reaches 0 / 0 on computable facts.** It is the same nearest-ancestor walk and the same formulas
  in plain Python, recomputing every derived fact and diffing. Every fact in this eval is computable, so it ties the graph
  on M1 and M2 by construction; it is also the ground truth. What the graph adds: it recomputes only the reachable facts
  (M3 {g['M3'] / c['edits']:.2f} per edit vs {h['totals']['recompute_flat']['M3'] / c['edits']:.0f}), it returns the path
  that explains each rewritten line (`recipe -> en:ghee -> en:butterfat -> en:milkfat -> en:dairy -> faq.allergens`),
  and the recipe, the taxonomy, the formulas and the lines are one queryable store instead of code.
- find_replace leaves derived lines wrong (sale price, savings, EMI, every allergen and diet line after a recipe edit).
- one_hop misses allergens and diet facts that sit on an ancestor (ghee carries no allergen itself; dairy, three hops up, does).
- regenerate_all is never wrong but throws away every approved wording it touches.
- "Non-computable facts" (prereg): this engine has none that are derived by a written edge. The closest are the hand-entered
  base facts with written USES edges (review count, review average, rival price), shown as `proof_rival` above. Methods 4 and 5
  both score M1 = 0 there, so the prereg's separate non-computable comparison is trivially a tie in this build.

## What is real and what is synthetic

- Real: the Open Food Facts ingredient taxonomy (`data/sources/off-ingredients/ingredients.txt`, {len(POOL)} common snack ingredient ids
  from it, Indian ones included: ghee, paneer, jaggery, chickpea flour (besan), finger millet (ragi), cardamom, yogurt);
  the engine (`whyform/engine.py`, `whyform/claims.py`, `whyform/pricing.py`) running on Relate 1.5.0 in memory.
- Synthetic: the 40 products (recipes, parts, prices, reviews, rivals), the 30 edits each, which 30% of lines are
  approved, and their custom wording. Ground truth is this script's own plain-Python full recompute, so it inherits the
  engine's rules (nearest ancestor wins; an ingredient with no vegan value makes the product "maybe").
- Each method starts each edit from the true lines; errors do not compound across edits. Approved lines that were
  rightly rewritten are re-approved in new wording, so about 30% of lines stay approved throughout.
- OFF data is crowd-sourced. An allergen missing in OFF is missing here too. Output is a draft for human approval.
"""
    with open(os.path.join(out_dir, 'SUMMARY.md'), 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(text)


if __name__ == '__main__':
    if sys.argv[1:]:  # --help, or anything else: print usage, run nothing, write nothing
        print(__doc__)
        sys.exit(0 if sys.argv[1] in ('-h', '--help') else 2)
    main()
