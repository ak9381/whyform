"""Design data from visual-taxonomy at d5b077c (Task 49): the curated slice, its citations and the honest pattern ids."""
import json, os, unittest
from whyform import sources, vt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRAPH = os.path.join(ROOT, 'docs', 'data', 'graph.json')
ENTRY = next(e for e in sources.read_lock() if e['id'] == 'vt')
SLICE = json.loads(sources.path(ENTRY).read_text(encoding='utf-8'))
TEMPLATES = ('feature-grid', 'testimonial-wall', 'stats-band', 'steps-band', 'cta-band')  # docs/js/page.js


class Parser(unittest.TestCase):
    def test_the_yaml_subset(self):
        text = ('# comment\nversion: 1\nthings:\n  - id: a\n    name: "Say \\"hi\\""\n    note: it\'s plain # trailing\n'
                "    list:\n      - 'one'\n      - two, three\n    long: first part\n      second part\n    fold: >-\n"
                "      folded\n      text\n  - {id: b, name: B, tags: [x, 'y z'], m: {k: v}}\nother:\n  - id: c\n")
        self.assertEqual(vt.items(text, 'things'), [
            (4, {'id': 'a', 'name': 'Say "hi"', 'note': "it's plain", 'list': ['one', 'two, three'],
                 'long': 'first part second part', 'fold': 'folded text'}),
            (15, {'id': 'b', 'name': 'B', 'tags': ['x', 'y z'], 'm': {'k': 'v'}})])


class Slice(unittest.TestCase):
    def test_only_the_kept_fields_and_house_palettes(self):
        for kind, keep in vt.KEEP.items():
            for r in SLICE[kind]:
                self.assertLessEqual(set(r), set(keep) | {'file', 'line'}, (kind, r['id']))
                self.assertEqual(r['file'], vt.FILES[kind])
        self.assertEqual([p['id'] for p in SLICE['palettes']], list(vt.PALETTES))
        self.assertTrue(all(p['origin'] == 'house' for p in SLICE['palettes']))
        self.assertEqual({k: len(SLICE[k]) for k in vt.FILES},
                         {'palettes': 7, 'genres': 2, 'roles': 12, 'patterns': 53, 'components': 37, 'tells': 25, 'candidates': 11})

    def test_no_links_or_credits_in_the_records(self):
        text = json.dumps({k: v for k, v in SLICE.items() if k in vt.FILES})
        for bad in ('http', '@', 'instagram', 'evidence_ids', 'screenshot', '.png', '"source"', '"detect"', '"sources"'):
            self.assertNotIn(bad, text)

    def test_lock_pins_every_file_read(self):
        self.assertEqual(ENTRY['pinned'], vt.COMMIT)
        self.assertEqual([f['path'] for f in ENTRY['files']], list(vt.FILES.values()))

    @unittest.skipUnless(os.environ.get('WHYFORM_VT'), 'needs a local visual-taxonomy clone in WHYFORM_VT')
    def test_reextract_matches_the_committed_slice_and_the_lock(self):
        data, files = vt.extract(vt.read_git(os.environ['WHYFORM_VT']))
        self.assertEqual(data, SLICE)
        self.assertEqual(files, ENTRY['files'])


class Graph(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        g = json.loads(open(GRAPH, encoding='utf-8').read())
        cls.nodes, cls.rels = g['nodes'], g['rels']
        cls.by = lambda self, label: {p['id']: p for l, p in self.nodes if l == [label]}

    def test_every_pattern_says_whether_it_is_canonical(self):
        pats = self.by('Pattern')
        canon = {k for k, p in pats.items() if p['canonical']}
        cands = {k: p for k, p in pats.items() if not p['canonical']}
        self.assertEqual((len(canon), len(cands)), (28, 15))
        self.assertTrue(canon <= {p['id'] for p in SLICE['patterns']})
        for k, p in cands.items():
            self.assertTrue(p['candidate'].startswith('prov-') and p['candidate_note'], k)
            self.assertEqual((p['file'], p['line']), next((c['file'], c['line']) for c in SLICE['candidates'] if c['id'] == p['candidate']))
        for k in TEMPLATES:
            self.assertEqual(pats[k]['candidate'], f'prov-{k}')
        self.assertTrue(all(pats[k]['problem'] and pats[k]['solution'] for k in canon))

    def test_role_cards_components_tells_and_genres(self):
        roles = self.by('Role')
        self.assertEqual(len(roles), 12)
        self.assertTrue(all(r['name'] and r['description'] and r['buyer_worries'] and r['line'] for r in roles.values()))
        self.assertEqual(sum(1 for x in self.by('Component').values() if not x.get('provisional')), 37)
        self.assertEqual(set(self.by('Tell')['low-contrast-body']), {'id', 'name', 'src', 'file', 'line'})
        self.assertEqual(self.by('Genre')['d2c-food']['palette_rule'], next(g['palette'] for g in SLICE['genres'] if g['id'] == 'd2c-food'))
        uses = [(a, b) for t, a, b, _ in self.rels if t == 'USES_COMPONENT']
        self.assertIn(('Pattern|faq-accordion', 'Component|accordion'), uses)

    def test_each_suggestion_links_a_real_pole_to_a_house_palette(self):
        choice = json.load(open(os.path.join(ROOT, 'data', 'packs', 'palettes.json'), encoding='utf-8'))
        sug = [(a, b) for t, a, b, _ in self.rels if t == 'SUGGESTS']
        self.assertEqual(sug, [(f'TastePole|{s["pole"]}', f'Palette|{s["palette"]}') for s in choice['suggests']])
        self.assertTrue(self.by('Palette')[choice['neutral']]['neutral'])


if __name__ == '__main__':
    unittest.main()
