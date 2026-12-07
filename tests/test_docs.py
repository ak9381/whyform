import json, os, unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*p):
    with open(os.path.join(ROOT, *p)) as fh:
        return fh.read()


class Docs(unittest.TestCase):
    def test_readme_and_landing_quote_the_result_files(self):
        held = json.loads(read('results', 'eval-heldout.json'))['totals']
        cat = json.loads(read('results', 'catalogue.json'))
        big = cat['sizes'][str(cat['n_products'])]
        share = f"{100 * big['graph']['recomputed'] / big['c_flat']['recomputed']:.1f}%"
        want = [f'{held[m][k]:,}' for m in ('find_replace', 'one_hop', 'regenerate_all', 'graph') for k in ('M1', 'M3')]
        want += [f"{big[m][k]:,}" for m in ('graph', 'a_trigger', 'b_one_hop', 'c_flat') for k in ('wrong_lines', 'recomputed')]
        want += [share, f"{cat['n_products']:,}", cat['date']]
        for doc in ('README.md', os.path.join('docs', 'index.html')):
            text = read(doc)
            for v in want:
                self.assertIn(v, text, f'{doc} should quote {v}')
        self.assertEqual(share, '5.4%')


if __name__ == '__main__':
    unittest.main()
