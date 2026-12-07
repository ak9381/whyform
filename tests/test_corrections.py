"""Product schema lines: schema.org properties only, availability from the in_stock fact (JS: tests/js/shippack.test.mjs)."""
import json, unittest
from whyform import engine
from tests.test_engine import fresh


def schema(c, pid):
    lines = engine.lines(c, pid)
    return json.loads('{' + lines['jsonld.offer'] + ', ' + lines['jsonld.diet'] + '}')


class ProductSchema(unittest.TestCase):
    def test_both_demo_products_parse_with_availability_and_no_suitable_for_diet(self):
        c = fresh()
        for pid in ('daybreak-bar', 'daybreak-bar-us'):
            s = schema(c, pid)
            self.assertNotIn('suitableForDiet', s)
            self.assertEqual(s['offers']['availability'], 'https://schema.org/InStock')
            self.assertIn({'@type': 'PropertyValue', 'name': 'Diet', 'value': 'Vegan'}, s['additionalProperty'])

    def test_in_stock_is_an_editable_validated_fact(self):
        c = fresh()
        out = engine.edit(c, 'daybreak-bar-us', {'fact': 'in_stock', 'value': False})
        self.assertEqual([l['claim'] for l in out['lines']], ['jsonld.offer'])
        self.assertEqual(schema(c, 'daybreak-bar-us')['offers']['availability'], 'https://schema.org/OutOfStock')
        for bad in (1, 0, 'yes', None):
            with self.assertRaises(ValueError):
                engine.edit(c, 'daybreak-bar-us', {'fact': 'in_stock', 'value': bad})

    def test_whey_drops_the_vegan_diet_property(self):
        c = fresh()
        engine.edit(c, 'daybreak-bar-us', {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        self.assertNotIn('Vegan', [p['value'] for p in schema(c, 'daybreak-bar-us')['additionalProperty']])


if __name__ == '__main__':
    unittest.main()
