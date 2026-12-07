"""QA sweep 3 (Task 19): a swap keeps the ingredient's place in the recipe, the same order the studio reads."""
import unittest
from whyform import engine
from tests.test_engine import fresh

US = 'daybreak-bar-us'
ORDER = 'MATCH (:Product {id: $p})-[r:CONTAINS]->(x) RETURN x.id AS id ORDER BY coalesce(r.at, id(r))'


class SwapPlace(unittest.TestCase):
    def test_swap_keeps_place_and_swapping_back_restores(self):
        c = fresh()
        ids = lambda: [r['id'] for r in engine.q(c, ORDER, p=US)]
        before = ids()
        engine.edit(c, US, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        self.assertEqual(ids(), [('en:whey-protein-isolate' if i == 'en:pea-protein' else i) for i in before])
        engine.edit(c, US, {'swap': 'en:whey-protein-isolate', 'with': 'en:pea-protein'})
        self.assertEqual(ids(), before)


if __name__ == '__main__':
    unittest.main()
