"""The claim pack (data/packs/food.claims.json): it binds to the committed store and both engines, each binding rule of
eval/PREREG-builder.md H2 catches its fault, and template lines stay words and {fact} slots."""
import copy, json, os, shutil, tempfile, unittest
from whyform import engine, pack
from whyform.claims import CLAIMS, fill

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = 'Ingredient facts come from Open Food Facts ingredients taxonomy (ODbL 1.0, ebb4273).'


class Pack(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(cls.tmp, 'w.rl'))
        cls.c = engine.connect(os.path.join(cls.tmp, 'w.rl'))
        cls.pack = pack.load()

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def fails(self, edit):
        p = copy.deepcopy(self.pack)
        edit({c['id']: c for c in p['claims']}, p)
        return pack.check(p, self.c)

    def test_the_committed_pack_binds(self):
        self.assertEqual(pack.check(self.pack, self.c), [])
        ids = [c['id'] for c in self.pack['claims']]
        self.assertEqual(ids[:len(CLAIMS)], list(CLAIMS))  # the 19 code lines, in engine order, then the template lines
        self.assertEqual(ids[len(CLAIMS):], ['trust.sources'])
        self.assertNotIn('trust.sources', CLAIMS)  # the evals score CLAIMS only: the template line is outside both line sets
        self.assertEqual(len(CLAIMS), 19)

    def test_rule_1_a_fact_no_product_has(self):
        self.assertEqual(self.fails(lambda c, p: c['trust.sources']['uses'].append('shelf_life')),
                         [f'rule 1: trust.sources uses "shelf_life", but {p} has no such fact.' for p in ('daybreak-bar', 'daybreak-bar-us')])

    def test_rule_2_answers_a_concern(self):
        self.assertEqual(self.fails(lambda c, p: c['trust.sources'].update(answers=['trust'])),
                         ['rule 2: trust.sources answers "trust", which is not a concern.'])

    def test_rule_3_same_uses_in_both_engines(self):
        f = self.fails(lambda c, p: c['ad.price']['uses'].remove('return_days'))
        self.assertEqual([x[:30] for x in f], ['rule 3: the Python engine says', 'rule 3: the browser engine say'])
        f = self.fails(lambda c, p: c['trust.sources'].update(render='code'))
        self.assertIn('rule 3: trust.sources renders in code, but the Python engine has no render for it.', f)
        js = dict(pack.js_claims(), **{'faq.vegan': ['allergens']})
        self.assertEqual(pack.check(self.pack, self.c, js), ["rule 3: the browser engine says faq.vegan uses ['allergens'], the pack says ['vegan']."])

    def test_rule_4_template_slots_name_its_facts(self):
        bad = {'template': 'Ingredient facts come from {sources} and {shelf_life}.', 'when': 'sources'}
        self.assertEqual(self.fails(lambda c, p: c['trust.sources'].update(render=bad)),
                         ['rule 4: trust.sources names "shelf_life", which is not one of its facts.'])

    def test_no_code_expressions_or_html_in_a_template(self):
        for t in ('{sources.upper()}', '{ sources }', '<b>{sources}</b>', '{sources}{{x}}'):
            f = self.fails(lambda c, p: c['trust.sources'].update(render={'template': t, 'when': 'sources'}))
            self.assertIn('rule 4: trust.sources may hold only words and {fact} slots.', f, t)

    def test_every_code_render_is_in_the_pack(self):
        f = self.fails(lambda c, p: p['claims'].remove(c['email.subject']))
        self.assertEqual(f, ['email.subject: renders in code but is not in the pack.'])

    def test_the_js_table_reads_every_browser_render(self):
        self.assertEqual(pack.js_claims(), {k: v[1] for k, v in CLAIMS.items()})


class SourcesLine(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp()
        shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(cls.tmp, 'w.rl'))
        cls.c = engine.connect(os.path.join(cls.tmp, 'w.rl'))

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_every_product_page_names_its_source(self):
        for pid in ('daybreak-bar', 'daybreak-bar-us'):
            self.assertEqual(engine.lines(self.c, pid)['trust.sources'], SRC)

    def test_the_why_path_ends_at_the_source_node(self):
        rows = engine.q(self.c, 'MATCH p=(:Claim {id: "daybreak-bar-us:trust.sources"})-[:USES]->(:Fact)-[:FROM_SOURCE]->(s:Source) '
                                'RETURN [n IN nodes(p) | n.id] AS path, s.name AS name')
        self.assertEqual(rows, [{'path': ['daybreak-bar-us:trust.sources', 'daybreak-bar-us:sources', 'off'],
                                 'name': 'Open Food Facts ingredients taxonomy'}])
        from whyform import mcp
        shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(self.tmp, 'm.rl'))  # one connection per store file
        why = mcp.Server(os.path.join(self.tmp, 'm.rl')).why('daybreak-bar-us', 'trust.sources')
        self.assertEqual(why['uses'], [{'fact': 'sources', 'value': [SRC[27:-1]], 'from_sources': ['off']}])

    def test_food_facts_come_from_the_taxonomy_and_every_line_is_in_the_pack(self):
        rows = engine.q(self.c, 'MATCH (f:Fact {product: "daybreak-bar"})-[:FROM_SOURCE]->(s:Source) RETURN f.key AS k, s.id AS s ORDER BY k')
        self.assertEqual(rows, [{'k': k, 's': 'off'} for k in ('allergens', 'sources', 'vegan', 'vegetarian')])
        n = engine.q(self.c, 'MATCH (cl:Claim)-[:IN_PACK]->(:Pack {id: "food"}) RETURN count(cl) AS n')[0]['n']
        self.assertEqual(n, 2 * 20)

    def test_fill(self):
        spec = {'template': 'Ingredient facts come from {sources}.', 'when': 'sources'}
        self.assertIsNone(fill(spec, {'sources': []}))
        self.assertIsNone(fill(spec, {}))
        self.assertEqual(fill(spec, {'sources': ['A', 'B', 'C']}), 'Ingredient facts come from A, B and C.')
        self.assertEqual(fill(spec, {'sources': ['A', 'B']}), 'Ingredient facts come from A and B.')
        self.assertEqual(fill({'template': '{n}-day returns, {ok}', 'when': 'n'}, {'n': 30.0, 'ok': True}), '30-day returns, yes')


if __name__ == '__main__':
    unittest.main()
