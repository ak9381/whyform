"""The builder's import tools wrap the committed sources (Task 29)."""
import json, unittest
from whyform import engine, sources
from whyform.builder import client, tools

RECORDS = sources.DIR / sources.SOURCES['openfda-food-enforcement']['file']


class BuilderTools(unittest.TestCase):
    def test_import_tools_write_cited_facts_offline(self):
        c = engine.connect(':memory:')
        a = tools.import_off_taxonomy(c)
        b = tools.import_openfda_recalls(c)
        self.assertEqual((a['nodes'], a['rels']), (5895, 6348 + 76))
        self.assertEqual(b['nodes'], len(json.load(open(RECORDS))))
        self.assertEqual(b['sha256'], sources.read_lock()[1]['sha256'])
        n = engine.q(c, 'MATCH (r:Recall)-[:CITED_IN]->(:Source {id: "openfda-food-enforcement"}) RETURN count(r) AS n')[0]['n']
        self.assertEqual(n, b['nodes'])

    def test_fetch_tools_refuse_in_a_dry_run(self):
        client.DRY = True
        try:
            with self.assertRaises(ValueError):
                tools.fetch_openfda_recalls()
        finally:
            client.reset()


if __name__ == '__main__':
    unittest.main()
