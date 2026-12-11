"""Golden outputs of the Python engine, for the browser engine parity test (tests/js/parity.test.mjs).

  python tests/golden/make_golden.py      writes tests/golden/graph.json and tests/golden/expected.json

Each scenario starts from a fresh store (tests/test_engine.py fresh(), both demo products) and runs its steps in order.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(os.path.dirname(HERE)))
from tests.test_ads import RANDOM  # noqa: E402
from tests.test_engine import fresh  # noqa: E402
from whyform import __main__ as cli, catalogue, engine, sources  # noqa: E402
from whyform.builder import gate, runs as builder_runs  # noqa: E402
from whyform.claims import ad_parts, fill  # noqa: E402
from whyform.export import write  # noqa: E402

IN, US = 'daybreak-bar', 'daybreak-bar-us'
SCENARIOS = {
    'start': (IN, []),
    'ghee-for-coconut-oil': (IN, [{'edit': {'swap': 'en:coconut-oil', 'with': 'en:ghee'}}]),
    'milk-solids-in-chips': (IN, [{'edit': {'add': 'en:milk-solids', 'part': 'chocolate chips'}}]),
    'mrp-449': (IN, [{'edit': {'fact': 'mrp', 'value': 449}}]),
    'ship-fee-59': (IN, [{'edit': {'fact': 'ship_fee', 'value': 59}}]),
    'review-count-7': (IN, [{'edit': {'fact': 'review_count', 'value': 7}}]),
    'rival-price-599': (IN, [{'edit': {'fact': 'rival_price', 'value': 599}}]),
    'remove-almond': (IN, [{'edit': {'remove': 'en:almond'}}]),
    'approve-then-edit': (IN, [{'approve': ['hero.price', 'Just ₹479. Worth it.']}, {'edit': {'fact': 'ship_fee', 'value': 59}},
                               {'edit': {'fact': 'mrp', 'value': 699}}, {'approve': ['hero.price', None]}]),
    'odd-prices': (IN, [{'edit': {'fact': 'mrp', 'value': 625}}, {'edit': {'fact': 'sale_pct', 'value': 10}},
                        {'edit': {'fact': 'emi_months', 'value': 4}}]),  # 562.5 -> 562 checks Python's half-to-even round
    'swap-in-part': (IN, [{'edit': {'swap': 'en:cocoa-butter', 'with': 'en:butterfat', 'part': 'chocolate chips'}}]),
    'refused': (IN, [{'edit': {'add': 'en:unicorn-dust'}}, {'edit': {'swap': 'en:coconut-oil', 'with': 'en:unicorn-dust'}},
                     {'edit': {'remove': 'en:milk'}}, {'edit': {'fact': 'savings', 'value': 1}}, {'approve': ['no.such', None]}]),
    'taste': (IN, [{'taste': {'density': 0.9, 'voice': 0.2, 'colour': 0.5, 'copy': 2}}, {'taste': {'density': 0.1}}]),
    'us-start': (US, []),
    'us-mrp-37': (US, [{'edit': {'fact': 'mrp', 'value': 37}}, {'edit': {'fact': 'emi_months', 'value': 7}},
                       {'edit': {'fact': 'rival_price', 'value': 32}}]),  # odd cents in the US pay-in-N line
    'us-ghee-for-coconut-oil': (US, [{'edit': {'swap': 'en:coconut-oil', 'with': 'en:ghee'}}]),
    'us_whey_isolate': (US, [{'edit': {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'}}]),
    'undo-whey': (US, [{'edit': {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'}},
                       {'edit': {'swap': 'en:whey-protein-isolate', 'with': 'en:pea-protein'}}]),  # names the whey that left
    'mrp-50-us': (US, [{'edit': {'fact': 'mrp', 'value': 50}}]),  # ad.price path skips savings_pct, which did not change
    'us-out-of-stock': (US, [{'edit': {'fact': 'in_stock', 'value': v}} for v in (1, 'false', None, False, True)]),  # only a boolean is stored
    'us-sugar-maybe': (US, [{'edit': {'add': 'en:sugar'}}]),  # sugar carries no vegan value: the tagline's maybe wording
    'refused-recipe': (US, [{'edit': {'add': 'en:milk', 'part': 'nopart'}}, {'edit': {'swap': 'en:pea-protein', 'with': 'en:almond'}},
                            {'edit': {'remove': ''}}, {'edit': {'add': 'en:milk', 'part': ''}}]),
    'us-cents': (US, [{'edit': {'fact': 'mrp', 'value': 39.99}}, {'edit': {'fact': 'code_pct', 'value': 15}},
                      {'edit': {'fact': 'sale_pct', 'value': 0}}, {'edit': {'fact': 'code_pct', 'value': 0}},
                      {'edit': {'fact': 'mrp', 'value': 2.5}}]),  # cents kept; no sale: no "was", no savings line
    'us-rename': (US, [{'edit': {'fact': 'name', 'value': v}} for v in (' Acme <b>"Oat"</b> & Co ', '', '   ', 'x' * 61, 'two\nlines', 42,
                                                                     None, 'Ünïcode bar', "Bar $& $' $` $$ it", '🍫' * 40, '🍫' * 61,
                                                                     'a\u2028b', 'a\u202eb', '\ufeffa', 'a\u0085', 'a\x9fb', ' \t\u00a0Nbsp bar\u00a0 \n',
                                                                     '\u200b', '\u00a0', '\u200b\u200d\u2060', '\u00ad', 'a\u200bb',
                                                                     'Dollar $1 bar')]),  # the name is a fact; bad ones change nothing
    'refused-values': (US, [{'edit': {'fact': k, 'value': v}} for k, v in (
        ('mrp', 0), ('mrp', -10), ('mrp', 'abc'), ('mrp', None), ('mrp', True), ('sale_pct', 100), ('code_pct', -1),
        ('emi_months', 0), ('emi_months', 1.5), ('return_days', 7.5), ('review_avg', 7), ('review_count', -1),
        ('rival_price', 0), ('ship_fee', -1), ('emi_months', 1))]),  # the last one is valid: the store still works
}
SCENARIOS.update(RANDOM)  # 50 seeded valid edits per demo product (tests/test_ads.py)
POINTS = [(-0.8, 0.0), (0.4, -0.3), (0.0, 1.2), (-0.25, 0.5)]
DECODE = [(0.0, 0.0), (-0.6, 0.9)]
SRC = 'Ingredient facts come from {sources}.'
TEMPLATES = [({'template': SRC, 'when': 'sources'}, {'sources': s}) for s in ([], ['A (ODbL 1.0, ebb4273)'], ['A', 'B'], ['A', 'B', 'C'])] + [
    ({'template': SRC, 'when': 'sources'}, {}),
    ({'template': '{n} days, {ok}, {t}. {n}!', 'when': 'n'}, {'n': 30.0, 'ok': True, 't': 'plain $& text'}),
    ({'template': '{n} days', 'when': 'n'}, {'n': 0}),
    ({'template': '{n} and {ok}', 'when': 'ok'}, {'n': 2.5, 'ok': False}),
    ({'template': 'No slots at all.', 'when': 't'}, {'t': 'x'})]  # tests/js/pack.test.mjs: claims.fill in both engines
CAT_PARTS = ['en:coconut-oil']
CAT_CHANGES = [{'part': 'supplier/en:coconut-oil', 'swap': 'en:coconut-oil', 'with': 'en:ghee'},
               {'node': 'en:date', 'set': {'allergens': 'en:sesame-seeds'}}]


_GOOD = {'name': 'Hill Oat Bar', 'market': 'us', 'recipe': ['en:oat-flakes', 'en:unicorn-dust', 'en:almond', 'en:almond',
          {'part': 'chips', 'contains': ['en:cocoa-paste', 'en:cocoa-butter', 'xx:not-real']}],
          'pricing': {'mrp': 4.5, 'sale_pct': 0, 'code_pct': 10, 'ship_threshold': 25, 'ship_fee': 5, 'emi_months': 4, 'return_days': 14},
          'proof': {'review_avg': 4.2, 'review_count': 31, 'demo': True}, 'labels': {'certified_gluten_free': 'yes'},
          'rival': {'name': 'A big brand bar', 'price': 3, 'recipe': ['en:whey-protein', 'en:sugar']},
          'approved': {'faq.returns': {'value_text': 'x', 'wording': 'y'}}, 'id': 'daybreak-bar-us'}
_MIN = {'name': ' <b>Bar</b> & "co" ', 'recipe': ['en:ghee'], 'pricing': {k: 1 for k in ('mrp', 'sale_pct', 'code_pct', 'ship_threshold',
        'ship_fee', 'emi_months', 'return_days')}, 'market': 'in'}
OWN_FILES = [json.dumps(_GOOD), json.dumps(_MIN), json.dumps({**_MIN, 'rival': None, 'in_stock': False}),
             'x' * (64 * 1024 + 1), '{"name": "a",}', '[1, 2]', '{"name": NaN}', '\ufeff{}', json.dumps({**_MIN, 'name': ''}),
             json.dumps({**_MIN, 'name': None}), json.dumps({**_MIN, 'market': 'uk'}), json.dumps({**_MIN, 'market': None}),
             json.dumps({**_MIN, 'recipe': []}), json.dumps({**_MIN, 'recipe': 'en:ghee'}), json.dumps({**_MIN, 'recipe': [1]}),
             json.dumps({**_MIN, 'recipe': [{'contains': ['en:ghee']}]}), json.dumps({**_MIN, 'recipe': ['en:a\nb']}),
             json.dumps({**_MIN, 'recipe': ['x' * 101]}), json.dumps({**_MIN, 'recipe': ['en:nope', 'xx:nope']}),
             json.dumps({**_MIN, 'recipe': [{'part': 'p', 'contains': ['en:ghee']}, {'part': 'p ', 'contains': ['en:almond']}]}),
             json.dumps({**_MIN, 'recipe': [{'part': 'p', 'contains': []}]}), json.dumps({**_MIN, 'recipe': ['en:ghee'] * 61}),
             json.dumps({**_MIN, 'pricing': None}), json.dumps({**_MIN, 'pricing': {**_MIN['pricing'], 'mrp': 0}}),
             json.dumps({**_MIN, 'pricing': {**_MIN['pricing'], 'emi_months': True}}), json.dumps({**_MIN, 'in_stock': 'yes'}),
             json.dumps({**_MIN, 'in_stock': None}), json.dumps({**_MIN, 'proof': {'review_avg': 6}}),
             json.dumps({**_MIN, 'rival': 'x'}), json.dumps({**_MIN, 'rival': {'name': 'r', 'price': 0, 'recipe': ['en:ghee']}}),
             json.dumps({**_MIN, 'rival': {'name': 'r', 'price': 2}})]  # tests/js/parity.test.mjs: own product
IMPACTS = [('Allergen', 'en:milk'), ('Ingredient', 'en:dairy'), ('Ingredient', 'en:almond'), ('Allergen', 'en:nuts'),
           ('Ingredient', 'en:nope'), ('Allergen', 'en:lupin')]


def own_golden():
    out = []
    for text in OWN_FILES:
        c = fresh()
        try:
            product, flagged = engine.read_product(c, text)
        except ValueError as e:
            out.append({'text': text, 'error': str(e)})
            continue
        engine.add_product(c, product)
        out.append({'text': text, 'product': product, 'flagged': flagged, 'lines': engine.lines(c, engine.OWN),
                    'facts': engine.stored_facts(c, engine.OWN)})
    return out


def impact_golden():
    """Before you change it: on the fresh store with the catalogue fixture and one own product loaded."""
    with open(os.path.join(os.path.dirname(HERE), 'fixtures', 'catalogue-min.json'), encoding='utf-8') as fh:
        products = json.load(fh)
    c = fresh()
    catalogue.load(c, products, CAT_PARTS)
    engine.add_product(c, engine.read_product(c, OWN_FILES[0])[0])
    return [{'kind': k, 'id': i, 'out': engine.impact(c, k, i)} for k, i in IMPACTS]


def run(c, pid, step):
    try:
        if 'edit' in step:
            return engine.edit(c, pid, step['edit'])
        if 'approve' in step:
            return engine.approve(c, pid, *step['approve'])
        return engine.save_taste(c, pid, step['taste'])
    except ValueError as e:
        return {'error': str(e)}


def catalogue_golden():
    """tests/fixtures/catalogue-min.json on the fresh store: each change alone, then undone."""
    with open(os.path.join(os.path.dirname(HERE), 'fixtures', 'catalogue-min.json'), encoding='utf-8') as fh:
        products = json.load(fh)
    name = {'off:' + p['code']: p['name'] for p in products}
    c = fresh()
    catalogue.load(c, products, CAT_PARTS)
    out = []
    for change in CAT_CHANGES:
        undo = catalogue.apply(c, change)
        hit = catalogue.touched(c, change)
        f = catalogue.facts(c, hit)
        out.append({'change': change, 'undo': undo, 'touched': hit, 'facts': f, 'lines': {p: catalogue.lines(f[p], name[p]) for p in hit},
                    'cause': {p: catalogue.cause(c, change, p) for p in hit}})
        catalogue.apply(c, undo)
    return {'parts': CAT_PARTS, 'changes': out}


def runs_golden():
    """The recorded fixture run as run evidence (scripted, so only this explicit flag loads it), in a small store with
    the locked Sources: tests/golden/runs.json for the studio's Graph step (tests/js/sources.test.mjs)."""
    fixtures = os.path.join(os.path.dirname(HERE), 'fixtures')
    c = engine.connect(':memory:')
    sources.write_sources(c, sources.read_lock())
    engine.add_runs(c, cli.read_runs(fixtures, include_scripted=True))
    write(c, os.path.join(HERE, 'runs.json'))
    plan = builder_runs.read_json(os.path.join(fixtures, 'run-loop', 'plan.json'))
    return engine.run_evidence(c), [[i, k] for i, k, _ in gate.items(plan)]


# (run.json, plan proposed_by) pairs for the studio's planLabel, against gate.label with no replay (tests/js/sources.test.mjs)
LABEL_RUNS = [{'model_calls': 2}, {'model_calls': 0}, {'model_calls': 2, 'fixture': 'hand-written'},
              {'model_calls': 2, 'scripted': True}, {'model_calls': 2, 'fixture': 'x', 'scripted': True}, {}]


def labels_golden():
    return [{'run': r, 'proposed_by': by, 'out': gate.label(r, {'proposed_by': by}, dry=False)}
            for r in LABEL_RUNS for by in ('claude', 'builder')]


def main():
    c0 = fresh()
    sources.vt_design(c0, next(e for e in sources.read_lock() if e['id'] == 'vt'), None)  # palettes for the page decoder
    write(c0, os.path.join(HERE, 'graph.json'))
    viewers = [r['id'] for r in engine.q(c0, 'MATCH (v:Viewer) RETURN v.id AS id')]
    scen = {}
    for name, (pid, steps) in SCENARIOS.items():
        c = fresh()
        results, ads = [], [ad_parts(engine.lines(c, pid))]
        for s in steps:
            results.append(run(c, pid, s))
            ads.append(ad_parts(engine.lines(c, pid)))  # the search ad after each step (tests/js/ads.test.mjs)
        scen[name] = {'pid': pid, 'steps': steps, 'results': results, 'ads': ads, 'lines': engine.lines(c, pid),
                      'facts': engine.stored_facts(c, pid), 'plans': {v: engine.page_plan(c, pid, v) for v in viewers}}
    pids = [IN, US]
    out = {
        'scenarios': scen,
        'market': {p: engine.market_of(c0, p) for p in pids},
        'design_at': [{'pid': p, 'viewer': v, 'x': x, 'y': y, 'out': engine.design_at(c0, p, v, x, y)}
                      for p in pids for v in ('student', 'allergy-parent') for x, y in POINTS],
        'decode_at': [{'market': m, 'x': x, 'y': y, 'out': engine.decode_at(c0, x, y, m)} for m in ('in', 'us') for x, y in DECODE],
        'conflicts': [{'pid': p, 'viewer': v, 'hops': h, 'out': engine.conflicts(c0, p, v, hops=h)}
                      for p in pids for v in viewers for h in (0, 8)],
        'catalogue': catalogue_golden(),
        'templates': [{'spec': s, 'facts': f, 'out': fill(s, f)} for s, f in TEMPLATES],
        'own': own_golden(),
        'impact': impact_golden(),
    }
    out['run_evidence'], out['plan_items'] = runs_golden()
    out['plan_labels'] = labels_golden()
    with open(os.path.join(HERE, 'expected.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print(f"wrote {len(scen)} scenarios for {len(viewers)} viewers, {len(out['design_at'])} design_at, "
          f"{len(out['decode_at'])} decode_at, {len(out['conflicts'])} conflicts")


if __name__ == '__main__':
    main()
