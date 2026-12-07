"""QA sweep 2 (Task 18): the page tagline is a claim derived from the recipe, so it cannot outlive a recipe change."""
import unittest
from whyform import engine
from whyform.claims import CLAIMS
from tests.test_engine import fresh

US = 'daybreak-bar-us'


class Tagline(unittest.TestCase):
    def test_tagline_is_a_claim_on_recipe_facts(self):
        surface, uses, _ = CLAIMS['hero.tagline']
        self.assertEqual(surface, 'page')
        self.assertTrue(set(uses) <= set(engine.FOOD))

    def test_tagline_follows_the_whey_change_with_a_cause(self):
        c = fresh()
        self.assertEqual(engine.lines(c, US)['hero.tagline'], 'Nothing in it comes from an animal.')
        res = engine.edit(c, US, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        line = next(x for x in res['lines'] if x['claim'] == 'hero.tagline')
        self.assertEqual(line['after'], 'Made with an animal ingredient.')
        self.assertEqual(line['path'][:2], ['recipe', 'en:whey-protein-isolate'])
        self.assertEqual(line['path'][-1], 'hero.tagline')

    def test_tagline_maybe_when_an_ingredient_has_no_vegan_value(self):
        c = fresh()
        engine.edit(c, US, {'add': 'en:sugar'})
        self.assertEqual(engine.lines(c, US)['hero.tagline'], 'Some ingredients may come from an animal.')

    def test_allergen_lines_read_as_words(self):
        f = {'allergens': ['en:sesame-seeds'], 'vegan': 'yes'}
        self.assertEqual(CLAIMS['faq.allergens'][2](f), 'Contains: sesame seeds.')


if __name__ == '__main__':
    unittest.main()
