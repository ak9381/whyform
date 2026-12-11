"""whyform/cyguard.py answers every case as the JS guards do (tests/fixtures/cyguard-cases.json, written from JS), and
`python -m whyform cypher` runs a read-only query on a copy of the store."""
import hashlib
import json
import os
import pathlib
import subprocess
import sys
import unittest

from whyform import cyguard

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def cli(*args):
    env = {k: v for k, v in os.environ.items() if k != 'WHYFORM_RL'}  # the default: a temporary copy
    return subprocess.run([sys.executable, '-m', 'whyform', *args], cwd=ROOT, env=env, capture_output=True, text=True)


class GuardParity(unittest.TestCase):
    def test_every_case_as_js(self):
        with open(os.path.join(ROOT, 'tests', 'fixtures', 'cyguard-cases.json'), encoding='utf-8') as f:
            cases = json.load(f)
        self.assertGreaterEqual(len(cases), 20)
        for case in cases:
            try:
                got = {'ok': cyguard.guard(case['q'])}
            except ValueError as e:
                got = {'error': str(e)}
            self.assertEqual(got, {k: v for k, v in case.items() if k != 'q'}, case['q'][:80])

    def test_limits_and_after_run_messages(self):
        self.assertEqual((cyguard.MAX_ROWS, cyguard.CYPHER_MS, cyguard.MAX_QUERY, cyguard.MAX_HOPS), (200, 2000, 2048, 8))
        with self.assertRaisesRegex(ValueError, r'^201 rows; at most 200\. Add a LIMIT\.$'):
            cyguard.settle([0] * 201, 0)
        with self.assertRaisesRegex(ValueError, r'^the query took over 2 s; add a LIMIT or a narrower MATCH$'):
            cyguard.settle([0], 2001)
        self.assertEqual(len(cyguard.settle([0] * 200, 2000)), 200)


class CypherCommand(unittest.TestCase):
    def test_runs_refuses_and_leaves_the_store_alone(self):
        store = os.path.join(ROOT, 'whyform.rl')
        sha = lambda: hashlib.sha256(pathlib.Path(store).read_bytes()).hexdigest()
        before = sha()
        with open(os.path.join(ROOT, 'docs', 'data', 'store.json'), encoding='utf-8') as f:
            want = json.load(f)
        ok = cli('cypher', 'MATCH (n) RETURN count(n) AS nodes')
        self.assertEqual(ok.returncode, 0, ok.stderr)
        lines = ok.stdout.splitlines()
        self.assertEqual(lines[0].strip(), 'nodes')
        self.assertEqual(lines[2].strip(), str(want['nodes']))
        self.assertRegex(lines[-1], r'^1 row, \d+ ms$')
        bad = cli('cypher', 'CREATE (n:Judge) RETURN n')
        self.assertEqual(bad.returncode, 1)
        self.assertEqual(bad.stderr.strip(), 'read-only: CREATE is not allowed')
        big = cli('cypher', 'MATCH (n:Ingredient) RETURN n.id AS id')
        self.assertEqual(big.stderr.strip(), '201 rows; at most 200. Add a LIMIT.')
        self.assertEqual(sha(), before)
        # a store named by WHYFORM_RL is copied too: cypher never opens it
        import shutil, tempfile
        with tempfile.TemporaryDirectory() as d:
            mine = os.path.join(d, 'mine.rl')
            shutil.copy(store, mine)
            was = hashlib.sha256(pathlib.Path(mine).read_bytes()).hexdigest()
            env = dict(os.environ, WHYFORM_RL=mine)
            for q in ('MATCH (n) RETURN count(n) AS nodes', 'MATCH (n) DETACH DELETE n'):
                subprocess.run([sys.executable, '-m', 'whyform', 'cypher', q], cwd=ROOT, env=env, capture_output=True, text=True)
            self.assertEqual(hashlib.sha256(pathlib.Path(mine).read_bytes()).hexdigest(), was)
        self.assertIn('python -m whyform cypher', cli('--help').stdout)


if __name__ == '__main__':
    unittest.main()
