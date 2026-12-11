"""docs/data/store.json (read by the hood's system block) holds the committed store's real counts."""
import json
import os
import shutil
import tempfile
import unittest

from whyform import engine

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class StoreCounts(unittest.TestCase):
    def test_store_json_matches_whyform_rl(self):
        with open(os.path.join(ROOT, 'docs', 'data', 'store.json'), encoding='utf-8') as f:
            want = json.load(f)
        with tempfile.TemporaryDirectory() as d:  # Relate rewrites a store file on open: query a copy
            shutil.copy(os.path.join(ROOT, want['file']), os.path.join(d, 'w.rl'))
            db = engine.connect(os.path.join(d, 'w.rl'))
            got = {k: engine.q(db, q)[0]['n'] for k, q in {
                'nodes': 'MATCH (x) RETURN count(x) AS n',
                'rels': 'MATCH ()-[r]->() RETURN count(r) AS n',
                'recalls': 'MATCH (x:Recall) RETURN count(x) AS n'}.items()}
        self.assertEqual(got, {k: want[k] for k in got})


if __name__ == '__main__':
    unittest.main()
