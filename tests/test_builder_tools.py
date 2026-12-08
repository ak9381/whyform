"""The builder's import tools wrap the committed sources (Task 29), for approved sources only (Task 31)."""
import json, pathlib, shutil, tempfile, unittest
from unittest import mock
from whyform import engine, sources
from whyform.builder import client, runs, tools

RECORDS = sources.DIR / sources.FDA_DERIVED  # the committed derived file: one row per record
LOOP = runs.ROOT / 'tests' / 'fixtures' / 'run-loop'  # approved by a script, hand-written responses


class BuilderTools(unittest.TestCase):
    def setUp(self):
        tmp = pathlib.Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, tmp)
        shutil.copytree(LOOP, tmp / 'run-loop')
        p = mock.patch.object(runs, 'RUNS', tmp)
        p.start()
        self.addCleanup(p.stop)

    def test_import_tools_write_cited_facts_offline(self):
        c = engine.connect(':memory:')
        a = tools.import_off_taxonomy(c, 'run-loop')
        b = tools.import_openfda_recalls(c, 'run-loop')
        self.assertEqual((a['nodes'], a['rels']), (5895, 6348 + 76))
        self.assertEqual(b['nodes'], len(json.loads(RECORDS.read_text(encoding='utf-8'))))
        self.assertEqual(b['sha256'], sources.read_lock()[1]['sha256'])
        n = engine.q(c, 'MATCH (r:Recall)-[:CITED_IN]->(:Source {id: "fda"}) RETURN count(r) AS n')[0]['n']
        self.assertEqual(n, b['nodes'])

    def test_fetch_tools_refuse_in_a_dry_run(self):
        client.DRY = True
        try:
            with self.assertRaises(ValueError):
                tools.fetch_openfda_recalls('run-loop')
        finally:
            client.reset()


if __name__ == '__main__':
    unittest.main()
