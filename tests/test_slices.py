"""The hosted import's slices (whyform/slices.py): regenerated from docs/data/graph.json they are the committed files,
byte for byte, and base plus every slice merges back to graph.json."""
import json, pathlib, unittest
from whyform import slices

OUT = pathlib.Path(slices.OUT)


class SlicesTest(unittest.TestCase):
    def setUp(self):
        self.graph = pathlib.Path(slices.GRAPH).read_text(encoding='utf-8')
        self.files = slices.build(self.graph)

    def test_regenerated_slices_are_the_committed_files(self):
        self.assertEqual(sorted(self.files), sorted(p.name for p in OUT.glob('*.json')))
        for name, text in self.files.items():
            self.assertEqual((OUT / name).read_bytes(), text.encode('utf-8'), f'{name}: run python -m whyform.slices')
            # the copy app.html loads in the tab on each approve
            self.assertEqual((pathlib.Path(slices.DOCS) / name).read_bytes(), text.encode('utf-8'), f'docs {name}: run python -m whyform.slices')

    def test_slices_merge_back_to_the_export(self):
        parts = [json.loads(self.files[f'{s}.json']) for s in slices.ORDER]
        self.assertEqual(slices.dump(slices.merge(parts)), self.graph)  # export.write: no newline at the end

    def test_a_slice_points_only_at_itself_or_earlier_slices(self):
        man = json.loads(self.files['manifest.json'])
        where = {}
        for s in slices.ORDER:
            for labels, p in json.loads(self.files[f'{s}.json'])['nodes']:
                where[f'{labels[0]}|{p["id"]}'] = s
        for s in slices.ORDER:
            for t, a, b, _ in json.loads(self.files[f'{s}.json'])['rels']:
                self.assertLessEqual(max(slices.ORDER.index(where[a]), slices.ORDER.index(where[b])), slices.ORDER.index(s), t)
        # the taxonomy slice is exactly what the Python import wrote, plus its Source and the build's lock-file approval
        off = man['slices']['off']
        self.assertEqual(off['nodes']['Ingredient'], off['python_import']['nodes'])
        self.assertEqual(off['rels']['IS_A Ingredient Ingredient'] + off['rels']['CARRIES Ingredient Allergen'], off['python_import']['rels'])


if __name__ == '__main__':
    unittest.main()
