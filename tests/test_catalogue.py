import json, os, unittest
from whyform import catalogue, engine
from tests.test_engine import fresh, HERE

with open(os.path.join(HERE, 'fixtures', 'catalogue-min.json'), encoding='utf-8') as fh:
    PRODUCTS = json.load(fh)
COCO = ['off:0000000000001', 'off:0000000000002']
ALL = ['off:' + p['code'] for p in PRODUCTS]


def loaded():
    c = fresh()
    catalogue.load(c, PRODUCTS, parts=('en:coconut-oil',))
    return c


class Catalogue(unittest.TestCase):
    def test_keep_drops_unknown_ids_and_thin_products(self):
        known = {'en:a', 'en:b', 'en:c', 'en:d', 'en:e'}
        raw = [{'code': '3', 'product_name': 'ok', 'ingredients_original_tags': ['en:a', 'en:b', 'en:c', 'en:d', 'en:x']},
               {'code': '2', 'product_name': 'thin', 'ingredients_original_tags': ['en:a', 'en:b']},
               {'code': '1', 'product_name': 'mostly unknown', 'ingredients_original_tags': ['en:a', 'en:b', 'en:c', 'en:x', 'en:y']},
               {'code': '4', 'product_name': 'tags', 'ingredients_tags': ['en:a', 'en:c', 'en:e'], 'allergens_tags': ['en:milk']},
               {'code': '3', 'product_name': 'dup', 'ingredients_original_tags': ['en:a', 'en:b', 'en:c']}]
        out = catalogue.keep(raw, known)
        self.assertEqual([p['code'] for p in out], ['3', '4'])
        self.assertEqual(out[0], {'code': '3', 'name': 'ok', 'recipe': ['en:a', 'en:b', 'en:c', 'en:d'],
                                  'declared_allergens': [], 'listed': 5, 'src': 'original'})
        self.assertEqual((out[1]['src'], out[1]['declared_allergens']), ('tags', ['en:milk']))

    def test_load_leaves_demo_lines_unchanged(self):
        c = fresh()
        before = {p: engine.lines(c, p) for p in ('daybreak-bar', 'daybreak-bar-us')}
        self.assertEqual(catalogue.load(c, PRODUCTS, parts=('en:coconut-oil',)), 6)
        self.assertEqual({p: engine.lines(c, p) for p in before}, before)
        self.assertEqual(len(catalogue.FOOD_LINES), 8)

    def test_supplier_swap_to_ghee_touches_only_linked_products(self):
        c = loaded()
        change = {'part': 'supplier/en:coconut-oil', 'swap': 'en:coconut-oil', 'with': 'en:ghee'}
        self.assertEqual(catalogue.touched(c, change), COCO)
        before = catalogue.facts(c, ALL)
        catalogue.apply(c, change)
        after = catalogue.facts(c, ALL)
        self.assertEqual([p for p in ALL if after[p] != before[p]], COCO)
        for p in COCO:
            self.assertNotIn('milk', catalogue.lines(before[p], p)['faq.allergens'])
            self.assertIn('milk', catalogue.lines(after[p], p)['faq.allergens'])
        self.assertEqual(catalogue.cause(c, change, COCO[0]), ['en:ghee', 'supplier/en:coconut-oil', COCO[0]])

    def test_apply_then_undo_restores_facts(self):
        c = loaded()
        base = catalogue.facts(c, ALL)
        for change in ({'node': 'en:date', 'set': {'allergens': 'en:sesame-seeds'}},
                       {'node': 'en:tree-nut', 'set': {'allergens': None}},
                       {'node': 'en:honey', 'set': {'vegan': 'yes'}},
                       {'part': 'supplier/en:coconut-oil', 'swap': 'en:coconut-oil', 'with': 'en:whey'}):
            undo = catalogue.apply(c, change)
            moved = catalogue.facts(c, ALL)
            self.assertNotEqual(moved, base, change)
            self.assertEqual(sorted(p for p in ALL if moved[p] != base[p]),
                             [p for p in catalogue.touched(c, change) if moved[p] != base[p]])
            catalogue.apply(c, undo)
            self.assertEqual(catalogue.facts(c, ALL), base, change)
        part = "MATCH (:Part {id: 'supplier/en:coconut-oil'})-[:CONTAINS]->(i:Ingredient) RETURN i.id AS i"
        self.assertEqual(engine.q(c, part), [{'i': 'en:coconut-oil'}])  # the original link, once
        same = {'part': 'supplier/en:coconut-oil', 'swap': 'en:coconut-oil', 'with': 'en:coconut-oil'}
        catalogue.apply(c, catalogue.apply(c, same))
        self.assertEqual(engine.q(c, part), [{'i': 'en:coconut-oil'}])  # a no-op swap adds no duplicate edge
        self.assertEqual(engine.q(c, "MATCH (:Ingredient {id: 'en:date'})-[:CARRIES]->(a:Allergen) RETURN a.id AS a"), [])

    def test_tie_at_equal_depth_takes_the_alphabetically_smallest_value(self):
        c = fresh()
        engine.q(c, "CREATE (x:Ingredient {id: 'en:tie-x'})-[:IS_A]->(:Ingredient {id: 'en:tie-b', allergens: 'en:sesame', vegan: 'yes'}), "
                    "(x)-[:IS_A]->(:Ingredient {id: 'en:tie-a', allergens: 'en:celery', vegan: 'no'})")
        catalogue.load(c, [{'code': 'tie', 'name': 'Tie bar', 'recipe': ['en:tie-x']}])
        f = catalogue.facts(c, ['off:tie'])['off:tie']
        self.assertEqual((f['allergens'], f['vegan']), (['en:celery'], 'no'))  # 'en:celery' < 'en:sesame', 'no' < 'yes'
        engine.q(c, "MATCH (a:Ingredient {id: 'en:tie-a'}) SET a.allergens = 'en:wheat', a.vegan = 'yes', a.vegetarian = 'yes'")
        engine.q(c, "MATCH (b:Ingredient {id: 'en:tie-b'}) SET b.vegan = 'no'")
        f = catalogue.facts(c, ['off:tie'])['off:tie']
        self.assertEqual((f['allergens'], f['vegan']), (['en:sesame'], 'no'))  # order of creation does not decide

    def test_facts_match_engine_food_facts_on_demo_recipe(self):
        c = fresh()
        for p in ('daybreak-bar', 'daybreak-bar-us'):
            self.assertEqual(catalogue.facts(c, [p])[p], engine.food_facts(c, p))


    def test_fetch_normalises_a_search_hit(self):
        import sys
        sys.path.insert(0, os.path.join(HERE, '..', 'scripts'))
        import fetch_catalogue
        hit = {'code': '1', 'product_name': 'Bar', 'ingredients_tags': ['en:oat'], 'allergens': ['en:milk'],
               'ingredients': [{'id': 'en:chocolate', 'ingredients': [{'id': 'en:milk-powder'}]}, {'id': 'en:oat'}]}
        self.assertEqual(fetch_catalogue.norm(hit), {'code': '1', 'product_name': 'Bar', 'ingredients_tags': ['en:oat'],
                         'allergens_tags': ['en:milk'], 'ingredients_original_tags': ['en:chocolate', 'en:milk-powder', 'en:oat']})

if __name__ == '__main__':
    unittest.main()
