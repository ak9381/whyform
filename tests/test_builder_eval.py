"""The builder harness (eval/PREREG-builder.md): the second citation reader, the seeded faults and the results files.
Offline. The reader is tested on a hand-made store and snapshot, so it does not lean on the importer."""
import json, os, pathlib, re, unittest

from whyform import engine
from whyform.builder import reader as R

ROOT = pathlib.Path(__file__).resolve().parent.parent
SNAP = '''en: fruit, fruits
vegan:en: yes

< en: fruit
en: apple, pomme
allergens:en: en:apple-allergy

< en: fruits
< en: nothing
en: Banana  Split

en: other'''


def store():
    c = engine.connect(':memory:')
    for i, line, extra in (('en:fruit', 1, ', vegan: "yes"'), ('en:apple', 5, ''), ('en:banana-split', 10, ''),
                           ('en:other', 12, '')):
        engine.q(c, f'CREATE (:Ingredient {{id: "{i}", src: "off", line: {line}{extra}}})')
    engine.q(c, 'CREATE (:Allergen {id: "en:apple-allergy"})')
    engine.q(c, 'CREATE (:Source {id: "fda"})')
    for a, b, line in (('en:apple', 'en:fruit', 4), ('en:banana-split', 'en:fruit', 8)):
        engine.q(c, f'MATCH (a:Ingredient {{id: "{a}"}}), (b:Ingredient {{id: "{b}"}}) '
                    f'CREATE (a)-[:IS_A {{src: "off", line: {line}}}]->(b)')
    engine.q(c, 'MATCH (a:Ingredient {id: "en:apple"}), (b:Allergen) CREATE (a)-[:CARRIES {src: "off", line: 6}]->(b)')
    engine.q(c, 'MATCH (s:Source) CREATE (:Recall {id: "F-1", classification: "Class I", event_id: "9", '
                'report_date: "20240101", has_list: false})-[:CITED_IN {record: "F-1"}]->(s)')
    return c


def snaps():
    rec = {'recall_number': 'F-1', 'classification': 'Class I', 'event_id': '9', 'report_date': '20240101',
           'recalling_firm': 'A firm'}
    return {'off': {'parser': 'off_taxonomy', 'lines': SNAP.split('\n'), 'sha_ok': True},
            'fda': {'parser': 'openfda_enforcement', 'records': {'F-1': [rec]}, 'sha_ok': True}}


class Reader(unittest.TestCase):
    def test_rules_from_the_prereg_text(self):
        self.assertEqual(R.name_id('en', '  Banana \t Split '), 'en:banana-split')
        self.assertEqual(R.block(SNAP.split('\n'), 4), ['< en: fruit', 'en: apple, pomme', 'allergens:en: en:apple-allergy'])
        self.assertIsNone(R.block(SNAP.split('\n'), 99))

    def test_the_preregistered_rule_misses_a_parent_named_by_a_synonym(self):
        o = R.read(store(), snaps())
        self.assertEqual((o['checked'], o['confirmed']), (12, 11))  # 4 nodes, 1 diet, 2 IS_A, 1 CARRIES, 4 recall fields
        self.assertEqual([(m['kind'], m['fact'], m['line']) for m in o['misses']],
                         [('IS_A', 'en:banana-split -> en:fruit', 8)])
        cc = o['completeness']
        self.assertEqual((cc['expected'], cc['found']), (4, 2))

    def test_the_synonym_reading_confirms_it_and_skips_a_parent_with_no_entry(self):
        o = R.read(store(), snaps(), synonyms_ok=True)
        self.assertEqual((o['checked'], o['confirmed'], o['misses']), (12, 12, []))
        cc = o['completeness']
        self.assertEqual((cc['expected'], cc['found'], cc['parent_names_with_no_entry']), (3, 3, 1))

    def faulted(self, *cypher):
        c = store()
        for x in cypher:
            engine.q(c, x)
        return R.read(c, snaps(), synonyms_ok=True)

    def test_each_kind_of_fault_is_a_miss_or_a_gap(self):
        shifted = self.faulted('MATCH ()-[x:IS_A {line: 4}]->() SET x.line = 1')
        self.assertEqual([m['fact'] for m in shifted['misses']], ['en:apple -> en:fruit'])
        wrong = self.faulted('MATCH (a:Ingredient {id: "en:apple"})-[x:IS_A]->() DELETE x',
                             'MATCH (a:Ingredient {id: "en:apple"}), (b:Ingredient {id: "en:other"}) '
                             'CREATE (a)-[:IS_A {src: "off", line: 4}]->(b)')
        self.assertEqual([m['fact'] for m in wrong['misses']], ['en:apple -> en:other'])
        self.assertEqual([m['fact'] for m in wrong['completeness']['missing']], ['en:apple -> en:fruit'])
        gone = self.faulted('MATCH ()-[x:CARRIES]->() DELETE x')
        self.assertEqual(gone['misses'], [])
        self.assertEqual([m['fact'] for m in gone['completeness']['missing']], ['en:apple -> en:apple-allergy'])
        renamed = self.faulted('MATCH (i:Ingredient {id: "en:other"}) SET i.id = "en:other X"')
        self.assertEqual([m['fact'] for m in renamed['misses']], ['en:other X'])
        firm = self.faulted('MATCH (r:Recall) SET r.firm = "A firm"')
        self.assertEqual([m['fact'] for m in firm['misses']], ['Recall F-1 firm'])
        cls = self.faulted('MATCH (r:Recall) SET r.classification = "Class II"')
        self.assertEqual([m['fact'] for m in cls['misses']], ['Recall F-1 classification'])
        invented = self.faulted('MATCH (i:Ingredient {id: "en:apple"}) SET i.src = "invented"')
        self.assertIn('not a locked taxonomy snapshot', invented['misses'][0]['why'])

    def test_the_reader_does_not_use_the_importer(self):
        text = (ROOT / 'whyform' / 'builder' / 'reader.py').read_text()
        self.assertNotRegex(text, r'(?m)^(from|import) [^\n]*\b(off|sources)\b')
        self.assertNotIn('parse_cited', text)


if __name__ == '__main__':
    unittest.main()
