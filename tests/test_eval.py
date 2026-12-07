import os, random, sys, unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'eval'))
import run_eval  # noqa: E402


@unittest.skipUnless(os.path.exists(run_eval.OFF), 'needs data/off/ingredients.txt (scripts/fetch_off.sh)')
class EvalHarness(unittest.TestCase):
    def test_python_walk_and_graph_agree_on_a_small_split(self):
        nodes = run_eval.parse(run_eval.OFF)
        self.assertEqual(run_eval.food(nodes, ['en:ghee'])['allergens'], ['en:milk'])
        self.assertEqual(run_eval.food(nodes, ['en:ghee'], onehop=True)['allergens'], [])  # the miss one_hop makes
        r = random.Random(1)
        res = run_eval.run_split(nodes, [run_eval.make_product(r, i) for i in range(2)], seed=1)
        self.assertEqual(res['counts']['edits'], 2 * run_eval.N_EDITS)
        self.assertEqual(res['totals']['graph']['M1'] + res['totals']['graph']['M2'], 0)
        self.assertEqual(res['totals']['regenerate_all']['M1'], 0)


if __name__ == '__main__':
    unittest.main()
