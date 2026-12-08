"""QA sweep 4 (Task 20): free-from badges say only what the ingredient graph supports, the product name is a fact a
person edits through the engine, and the answer-engine line gives only animal-derived reasons for "not vegan"."""
import unittest
from whyform import engine
from tests.test_engine import fresh

US = 'daybreak-bar-us'


class FreeFrom(unittest.TestCase):
    def test_badges_name_ingredients_not_safety(self):
        c = fresh()
        start = engine.lines(c, US)
        self.assertEqual(start['hero.badges'], 'Vegan. No dairy ingredients. Gluten-free. Seriously good.')  # still approved
        engine.edit(c, US, {'remove': 'en:almond'})
        lines = engine.lines(c, US)
        for k in ('hero.badges', 'ad.diet', 'seo.title'):
            self.assertIn('No nut ingredients', lines[k])
            self.assertNotIn('Nut-free', lines[k])
            self.assertNotIn('Dairy-free', lines[k])


class ProductName(unittest.TestCase):
    def test_name_is_a_fact_with_a_cause_path(self):
        c = fresh()
        res = engine.edit(c, US, {'fact': 'name', 'value': '  Acme <Oat> Bar  '})
        self.assertEqual(res['changed_facts'], ['name'])
        self.assertEqual([l['claim'] for l in res['lines']], ['seo.title', 'aeo.answer', 'email.subject'])
        self.assertTrue(all(l['path'] == ['name', l['claim']] for l in res['lines']))
        self.assertTrue(engine.lines(c, US)['seo.title'].startswith('Acme <Oat> Bar | '))
        self.assertEqual(engine.q(c, 'MATCH (p:Product {id: $p}) RETURN p.name AS n', p=US)[0]['n'], 'Acme <Oat> Bar')

    def test_bad_names_change_nothing(self):
        c = fresh()
        before = engine.lines(c, US)
        for bad in ('', '   ', 'x' * 61, 'two\nlines', 42, None, '\U0001F36B' * 61, 'a\u2028b', 'a\u202eb', '\ufeffa', 'a\u0085', 'a\x9fb',
                    '\u200b', '\u200b\u200d\u2060', '\u00a0', ' \u00a0\u3000 ', '\u00ad', '\u180e'):  # no visible character (sweep 5)
            with self.assertRaisesRegex(ValueError, 'Nothing was changed'):
                engine.edit(c, US, {'fact': 'name', 'value': bad})
        self.assertEqual(engine.lines(c, US), before)

    def test_name_rule_counts_code_points_and_trims_ascii_only(self):
        c = fresh()
        engine.edit(c, US, {'fact': 'name', 'value': '\U0001F36B' * 40})
        engine.edit(c, US, {'fact': 'name', 'value': 'a\u200bb'})  # a format character beside a visible one is fine
        engine.edit(c, US, {'fact': 'name', 'value': ' \t\u00a0Nbsp bar\u00a0 '})
        self.assertEqual(engine.lines(c, US)['email.subject'], '20% off \u00a0Nbsp bar\u00a0 (vegan)')


class VeganAnswer(unittest.TestCase):
    def test_not_vegan_names_only_animal_reasons(self):
        c = fresh()
        engine.edit(c, US, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        self.assertEqual(engine.lines(c, US)['aeo.answer'], 'Is Daybreak Choco Almond Bar vegan? No. It contains milk.')


if __name__ == '__main__':
    unittest.main()
