import json, os, sys, unittest
from tests.test_engine import fresh, HERE

sys.path.insert(0, os.path.join(HERE, '..', 'eval'))
import run_catalogue  # noqa: E402

with open(os.path.join(HERE, 'fixtures', 'catalogue-min.json')) as fh:
    PRODUCTS = json.load(fh)


def run():
    return run_catalogue.run(fresh, PRODUCTS, sizes=(6,), n_changes=12, band=(0, 0.4))


class CatalogueEval(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.res = run()

    def test_graph_and_flat_leave_no_wrong_lines(self):
        size = self.res['sizes']['6']
        self.assertEqual((size['graph']['wrong_lines'], size['c_flat']['wrong_lines']), (0, 0))
        self.assertEqual(len(self.res['changes']), 12)

    def test_trigger_recomputes_nothing_on_taxonomy_changes(self):
        rows = [r for r in self.res['per_change']['6'] if r['kind'] != 'supplier']
        self.assertEqual(len(rows), 6)
        self.assertTrue(all(r['recomputed']['a_trigger'] == 0 for r in rows))

    def test_flat_recomputes_every_product(self):
        self.assertTrue(all(r['recomputed']['c_flat'] == 6 for r in self.res['per_change']['6']))

    def test_same_seed_same_changes(self):
        self.assertEqual(run()['changes'], self.res['changes'])
