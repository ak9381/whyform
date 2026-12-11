"""QA wave 1 (7 Dec 2026): US cents, edit validation, honest price lines, the gluten-free rule and the tie rule."""
import json, os, unittest
from whyform import engine, pricing
from whyform.claims import render
from tests.test_engine import fresh

US, IN = 'daybreak-bar-us', 'daybreak-bar'


class UsCents(unittest.TestCase):
    def test_us_price_keeps_cents(self):
        c = fresh()
        engine.edit(c, US, {'fact': 'mrp', 'value': 39.99})
        lines = engine.lines(c, US)
        self.assertEqual(lines['hero.price'], '$31.99 (was $39.99)')
        self.assertEqual(lines['offer.savings'], 'You save $8 (20% off)')
        self.assertIn('"price": "31.99"', lines['jsonld.offer'])
        self.assertEqual(engine.stored_facts(c, US)['code_price'], 31.99)

    def test_small_us_price_is_not_rounded_to_dollars(self):
        f = pricing.derive({'mrp': 2.5, 'sale_pct': 0, 'code_pct': 0, 'ship_threshold': 35, 'ship_fee': 6,
                            'emi_months': 4, 'return_days': 30, 'market': 'us'})
        self.assertEqual(f['code_price'], 2.5)
        self.assertEqual(f['emi'], 2.12)  # (2.5 + 6) / 4 = 2.125, two decimals, Python's round (ties to even)

    def test_whole_amounts_stay_whole(self):
        f = pricing.derive({'mrp': 40, 'sale_pct': 20, 'code_pct': 0, 'ship_threshold': 35, 'ship_fee': 6,
                            'emi_months': 4, 'return_days': 30, 'market': 'us'})
        self.assertEqual(json.dumps([f['code_price'], f['savings'], f['delivered']]), '[32, 8, 38]')

    def test_india_stays_in_whole_rupees(self):
        self.assertEqual(engine.lines(fresh(), IN)['hero.price'], '₹479 (MRP ₹599)')


class Validation(unittest.TestCase):
    BAD = [('mrp', 0), ('mrp', -10), ('mrp', 'abc'), ('mrp', None), ('mrp', True), ('mrp', float('inf')),
           ('sale_pct', 150), ('sale_pct', 100), ('sale_pct', -20), ('code_pct', 100),
           ('emi_months', 0), ('emi_months', 1.5), ('return_days', 7.5), ('return_days', -1),
           ('review_avg', 7), ('review_avg', -1), ('review_count', -1), ('review_count', 2.5), ('review_count', 'many'),
           ('rival_price', -5), ('rival_price', 0), ('ship_fee', -1), ('ship_threshold', -1)]

    def test_bad_values_are_refused_and_nothing_changes(self):
        c = fresh()
        facts, lines = engine.stored_facts(c, US), engine.lines(c, US)
        for key, v in self.BAD:
            with self.assertRaises(ValueError, msg=(key, v)) as cm:
                engine.edit(c, US, {'fact': key, 'value': v})
            self.assertIn('Nothing was changed', str(cm.exception))
            self.assertEqual(engine.stored_facts(c, US), facts, (key, v))
            self.assertEqual(engine.lines(c, US), lines, (key, v))
        engine.edit(c, US, {'fact': 'mrp', 'value': 44})  # the store still works afterwards
        self.assertEqual(engine.lines(c, US)['hero.price'], '$35.20 (was $44)')

    def test_good_edge_values_pass(self):
        c = fresh()
        for key, v in [('sale_pct', 0), ('code_pct', 0), ('emi_months', 1), ('review_avg', 5), ('review_count', 0),
                       ('ship_fee', 0), ('return_days', 0), ('mrp', 0.5)]:
            engine.edit(c, US, {'fact': key, 'value': v})


class HonestPriceLines(unittest.TestCase):
    def facts(self, **kw):
        f = {'mrp': 40, 'sale_pct': 20, 'code_pct': 0, 'ship_threshold': 35, 'ship_fee': 6, 'emi_months': 4,
             'return_days': 30, 'market': 'us'}
        return pricing.derive({**f, **kw})

    def test_no_sale_no_was_no_savings(self):
        f = {**self.facts(sale_pct=0), 'vegan': 'yes'}
        self.assertEqual(render('hero.price', f, 'X'), '$40')
        self.assertIsNone(render('offer.savings', f, 'X'))
        self.assertEqual(render('ad.price', f, 'X'), 'Ships free\nShips free. 30-day easy returns.')
        self.assertEqual(render('email.subject', f, 'X'), 'X (vegan)')

    def test_no_sale_and_no_free_shipping_hides_the_ad_price(self):
        f = self.facts(sale_pct=0, ship_threshold=99)
        self.assertIsNone(render('ad.price', f, 'X'))

    def test_india_keeps_mrp(self):
        f = self.facts(sale_pct=0, market='in')
        self.assertEqual(render('hero.price', f, 'X'), '₹40 (MRP ₹40)')


class GlutenFree(unittest.TestCase):
    """Ruling 7 Dec: Gluten-free needs no gluten in the walk AND the product fact certified_gluten_free."""
    BASE = {'vegan': 'yes', 'vegetarian': 'yes', 'allergens': []}

    def test_no_certificate_no_claim(self):
        f = dict(self.BASE)
        for cid in ('hero.badges', 'seo.title', 'jsonld.diet', 'ad.diet'):
            self.assertNotIn('Gluten', render(cid, f, 'X') or '', cid)

    def test_certificate_and_no_gluten_gives_the_claim(self):
        f = {**self.BASE, 'certified_gluten_free': True}
        self.assertIn('Gluten-free', render('hero.badges', f, 'X'))
        self.assertIn('"value": "Gluten-free"', render('jsonld.diet', f, 'X'))

    def test_gluten_in_the_walk_beats_the_certificate(self):
        f = {**self.BASE, 'allergens': ['en:gluten'], 'certified_gluten_free': True}
        self.assertNotIn('Gluten', render('hero.badges', f, 'X'))
        self.assertNotIn('GlutenFree', render('jsonld.diet', f, 'X'))

    def test_demo_products_carry_the_labelled_fact(self):
        c = fresh()
        for pid in (US, IN):
            self.assertIs(engine.stored_facts(c, pid)['certified_gluten_free'], True)
            self.assertIn('Gluten-free', engine.lines(c, pid)['seo.title'])
        with open(os.path.join(os.path.dirname(__file__), '..', 'data', 'demo', 'daybreak-bar-us.json'), encoding='utf-8') as fh:
            self.assertIn('certified_gluten_free', json.load(fh)['labels'])


class TieRule(unittest.TestCase):
    def test_equal_depth_tie_picks_the_alphabetically_smallest_value(self):
        for first, second in (('maybe', 'yes'), ('yes', 'maybe')):  # row order must not matter
            c = engine.connect(':memory:')
            engine.q(c, "CREATE (:Ingredient {id: 'en:x'})")
            for n, v in (('en:p1', first), ('en:p2', second)):
                engine.q(c, "MATCH (x:Ingredient {id: 'en:x'}) CREATE (x)-[:IS_A]->(:Ingredient {id: $n, vegetarian: $v})", n=n, v=v)
            engine.q(c, "CREATE (p:Product {id: 'p'}) WITH p MATCH (x:Ingredient {id: 'en:x'}) CREATE (p)-[:CONTAINS]->(x)")
            self.assertEqual(engine.food_facts(c, 'p')['vegetarian'], 'maybe', (first, second))
