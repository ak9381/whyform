import json, os, unittest
from whyform import engine

HERE = os.path.dirname(__file__)
FIXTURE = os.path.join(HERE, 'fixtures', 'ingredients-min.txt')
DEMO = os.path.join(HERE, '..', 'data', 'demo', 'daybreak-bar.json')


def fresh():
    c = engine.connect(':memory:')
    engine.load_taxonomy(c, FIXTURE)
    engine.add_product(c, json.load(open(DEMO)))
    return c


class TaxonomyWalk(unittest.TestCase):
    def test_ghee_is_milk_four_hops_up(self):
        c = engine.connect(':memory:')
        engine.load_taxonomy(c, FIXTURE)
        rows = engine.q(c, "MATCH p=(:Ingredient {id: 'en:ghee'})-[:IS_A*1..8]->(a:Ingredient) "
                           "WHERE a.allergens IS NOT NULL RETURN [n IN nodes(p) | n.id] AS path")
        self.assertEqual(rows[0]['path'], ['en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy'])


class Grow(unittest.TestCase):
    def test_lines_from_the_recipe_and_prices(self):
        c = fresh()
        lines = engine.lines(c, 'daybreak-bar')
        self.assertEqual(lines['hero.badges'], 'Vegan. Dairy-free. Gluten-free. Seriously good.')  # approved wording kept
        self.assertEqual(lines['faq.allergens'], 'Contains: nuts.')  # almond -> nuts, only on an ancestor
        self.assertEqual(lines['hero.price'], '₹479 (MRP ₹599)')
        self.assertEqual(lines['offer.shipping'], 'Ships free')
        self.assertIn('VeganDiet', lines['jsonld.diet'])


class EditRecipe(unittest.TestCase):
    def test_milk_solids_in_the_chips_pull_vegan_and_dairy_free_everywhere(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'add': 'en:milk-solids', 'part': 'chocolate chips'})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['hero.badges']['after'], 'Gluten-free')
        self.assertTrue(changed['hero.badges']['was_approved'])  # stale approved line is replaced, not kept
        self.assertEqual(changed['faq.allergens']['after'], 'Contains: milk, nuts.')
        for k in ('faq.vegan', 'ad.diet', 'seo.title', 'jsonld.diet', 'aeo.answer', 'email.subject'):
            self.assertIn(k, changed)
        self.assertNotIn('VeganDiet', changed['jsonld.diet']['after'])
        self.assertEqual(changed['faq.allergens']['path'][:2], ['chocolate chips', 'en:milk-solids'])
        self.assertNotIn('hero.price', changed)  # nothing about price moved
        self.assertIn('faq.returns', res['untouched_approved'])

    def test_ghee_for_coconut_oil_shows_the_four_hop_path(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'swap': 'en:coconut-oil', 'with': 'en:ghee'})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['faq.allergens']['path'],
                         ['recipe', 'en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy', 'faq.allergens'])
        self.assertEqual(changed['faq.allergens']['after'], 'Contains: milk, nuts.')

    def test_unknown_ingredient_is_refused(self):
        c = fresh()
        with self.assertRaises(ValueError):
            engine.edit(c, 'daybreak-bar', {'add': 'en:unicorn-dust'})


class EditPrice(unittest.TestCase):
    def test_mrp_change_flows_through_derived_facts_only(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'fact': 'mrp', 'value': 449})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['hero.price']['after'], '₹359 (MRP ₹449)')
        self.assertEqual(changed['offer.shipping']['after'], 'Shipping ₹49 (free over ₹399)')  # 3 hops: mrp->sale->code->ships_free
        self.assertEqual(changed['offer.shipping']['path'], ['mrp', 'sale_price', 'code_price', 'ships_free', 'offer.shipping'])
        self.assertNotIn('hero.badges', changed)
        self.assertNotIn('return_days', res['reachable_facts'])

    def test_derived_fact_cannot_be_edited(self):
        with self.assertRaises(ValueError):
            engine.edit(fresh(), 'daybreak-bar', {'fact': 'savings', 'value': 1})

    def test_change_that_reads_the_same_leaves_approved_wording(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'fact': 'ship_fee', 'value': 59})  # still ships free: no line changes
        self.assertEqual(res['lines'], [])
        self.assertEqual(engine.lines(c, 'daybreak-bar')['hero.badges'], 'Vegan. Dairy-free. Gluten-free. Seriously good.')


if __name__ == '__main__':
    unittest.main()
