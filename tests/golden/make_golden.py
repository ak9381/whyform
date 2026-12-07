"""Golden outputs of the Python engine, for the browser engine parity test (tests/js/parity.test.mjs).

  python tests/golden/make_golden.py      writes tests/golden/graph.json and tests/golden/expected.json

Each scenario starts from a fresh store (tests/test_engine.py fresh()) and runs its steps in order.
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(os.path.dirname(HERE)))
from tests.test_engine import fresh  # noqa: E402
from whyform import engine  # noqa: E402
from whyform.export import write  # noqa: E402

PID = 'daybreak-bar'
SCENARIOS = {
    'start': [],
    'ghee-for-coconut-oil': [{'edit': {'swap': 'en:coconut-oil', 'with': 'en:ghee'}}],
    'milk-solids-in-chips': [{'edit': {'add': 'en:milk-solids', 'part': 'chocolate chips'}}],
    'mrp-449': [{'edit': {'fact': 'mrp', 'value': 449}}],
    'ship-fee-59': [{'edit': {'fact': 'ship_fee', 'value': 59}}],
    'review-count-7': [{'edit': {'fact': 'review_count', 'value': 7}}],
    'rival-price-599': [{'edit': {'fact': 'rival_price', 'value': 599}}],
    'remove-almond': [{'edit': {'remove': 'en:almond'}}],
    'approve-then-edit': [{'approve': ['hero.price', 'Just ₹479. Worth it.']}, {'edit': {'fact': 'ship_fee', 'value': 59}},
                          {'edit': {'fact': 'mrp', 'value': 699}}, {'approve': ['hero.price', None]}],
    'odd-prices': [{'edit': {'fact': 'mrp', 'value': 625}}, {'edit': {'fact': 'sale_pct', 'value': 10}},
                   {'edit': {'fact': 'emi_months', 'value': 4}}],  # 562.5 -> 562 checks Python's half-to-even round
    'swap-in-part': [{'edit': {'swap': 'en:cocoa-butter', 'with': 'en:butterfat', 'part': 'chocolate chips'}}],
    'refused': [{'edit': {'add': 'en:unicorn-dust'}}, {'edit': {'swap': 'en:coconut-oil', 'with': 'en:unicorn-dust'}},
                {'edit': {'remove': 'en:milk'}}, {'edit': {'fact': 'savings', 'value': 1}}, {'approve': ['no.such', None]}],
    'taste': [{'taste': {'density': 0.9, 'voice': 0.2, 'colour': 0.5, 'copy': 2}}, {'taste': {'density': 0.1}}],
}


def run(c, step):
    try:
        if 'edit' in step:
            return engine.edit(c, PID, step['edit'])
        if 'approve' in step:
            return engine.approve(c, PID, *step['approve'])
        return engine.save_taste(c, PID, step['taste'])
    except ValueError as e:
        return {'error': str(e)}


def main():
    write(fresh(), os.path.join(HERE, 'graph.json'))
    viewers = [r['id'] for r in engine.q(fresh(), 'MATCH (v:Viewer) RETURN v.id AS id')]
    out = {}
    for name, steps in SCENARIOS.items():
        c = fresh()
        results = [run(c, s) for s in steps]
        out[name] = {'steps': steps, 'results': results, 'lines': engine.lines(c, PID), 'facts': engine.stored_facts(c, PID),
                     'plans': {v: engine.page_plan(c, PID, v) for v in viewers}}
    with open(os.path.join(HERE, 'expected.json'), 'w', encoding='utf-8') as fh:
        json.dump(out, fh, ensure_ascii=False, indent=1)
    print(f'wrote {len(out)} scenarios for {len(viewers)} viewers')


if __name__ == '__main__':
    main()
