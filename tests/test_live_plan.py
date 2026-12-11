"""scripts/live_plan.py: the local endpoint over the Python planner. No test here makes a network call or a model call."""
import json, os, pathlib, shutil, sys, tempfile, threading, unittest
from unittest import mock

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import live_plan  # noqa: E402
from whyform.builder import client, ledger, runs  # noqa: E402

FIXTURE = ROOT / 'tests' / 'fixtures' / 'food-001'


def read(*parts):
    return ROOT.joinpath(*parts).read_text(encoding='utf-8')


class LivePlan(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        for patch in (mock.patch.object(runs, 'RUNS', pathlib.Path(tmp.name)), mock.patch.object(client, 'DRY', False)):
            patch.start()
            self.addCleanup(patch.stop)

    def test_health_never_carries_the_key(self):
        h = live_plan.health({'ANTHROPIC_API_KEY': 'sk-test-not-a-key'})
        self.assertEqual((h['ok'], h['key'], h['cap']), (True, True, 60.0))
        self.assertNotIn('sk-test', json.dumps(h))
        self.assertFalse(live_plan.health({})['key'])

    def test_brief_takes_three_fields_only(self):
        b = live_plan.brief_from({'note': ' We sell oat bars. ', 'domain': 'cars', 'example_product': 'x'})
        self.assertEqual((b['note'], b['domain'], b['example_product'], b['market']),
                         ('We sell oat bars.', 'food', 'daybreak-bar-us', 'US'))
        for bad in ({'note': ''}, {'note': 'x' * 601}, {'market': 'EU'}, {'sells': 'x' * 81}, {'note': 5}, []):
            with self.assertRaises(ValueError):
                live_plan.brief_from(bad)

    def test_one_run_at_a_time_then_done(self):
        gate = threading.Event()

        def fake(run_id):  # stands in for plan.plan: no network, no ledger line
            gate.wait(5)
            shutil.copy(FIXTURE / 'plan.json', runs.folder(run_id) / 'plan.json')
        p = live_plan.Planner(plan_fn=fake)
        with mock.patch.dict(os.environ, {'ANTHROPIC_API_KEY': 'x'}):
            os.environ.pop('WHYFORM_BUILDER_DRY', None)
            rid = p.start({})['id']
            self.assertRegex(rid, r'^live-\d{8}-\d{6}$')
            self.assertEqual(p.state(rid)['status'], 'planning')
            with self.assertRaises(live_plan.Refused):
                p.start({})
            gate.set()
            p.join()
        s = p.state(rid)
        self.assertEqual(s['status'], 'done')
        self.assertEqual(len(s['run']['plan']['needs']), 6)
        self.assertNotIn('ANTHROPIC', json.dumps(s))

    def test_refuses_without_a_key_at_the_cap_and_after_five(self):
        p = live_plan.Planner(plan_fn=lambda r: None)
        with mock.patch.dict(os.environ, {}, clear=True), self.assertRaises(live_plan.Refused):
            p.start({})
        with mock.patch.dict(os.environ, {'ANTHROPIC_API_KEY': 'x'}):
            os.environ.pop('WHYFORM_BUILDER_DRY', None)
            with mock.patch.object(ledger, 'spent', return_value=59.5), self.assertRaises(live_plan.Refused):
                p.start({})
            for _ in range(live_plan.MAX_RUNS):
                p.start({})
                p.join()
            with self.assertRaises(live_plan.Refused):
                p.start({})

    def test_a_failed_plan_says_why(self):
        def boom(run_id):
            raise ledger.BudgetExceeded('refused: this call could cost 1.20 dollars and the total cap is 60')
        p = live_plan.Planner(plan_fn=boom)
        with mock.patch.dict(os.environ, {'ANTHROPIC_API_KEY': 'x'}):
            os.environ.pop('WHYFORM_BUILDER_DRY', None)
            rid = p.start({})['id']
            p.join()
        self.assertEqual(p.state(rid)['status'], 'failed')
        self.assertIn('total cap is 60', p.state(rid)['error'])

    def test_dry_mode_hands_back_the_recorded_run_and_calls_no_planner(self):
        called = []
        p = live_plan.Planner(plan_fn=lambda r: called.append(r))
        with mock.patch.dict(os.environ, {'WHYFORM_BUILDER_DRY': '1'}, clear=True), \
                mock.patch.object(live_plan, 'DRY_STEP_S', 0):
            self.assertTrue(live_plan.health()['dry'])
            rid = p.start({})['id']
            p.join()
            s = p.state(rid)
        self.assertEqual((called, s['status'], len(s['run']['plan']['needs'])), ([], 'done', 6))
        self.assertGreaterEqual(s['fetches'], 1)
        self.assertGreaterEqual(s['calls'], 1)

    def test_once_allows_one_run_and_lowers_the_run_cap(self):
        with mock.patch.object(ledger, 'CAP_RUN_USD', ledger.CAP_RUN_USD), \
                mock.patch.dict(os.environ, {'ANTHROPIC_API_KEY': 'x'}):
            os.environ.pop('WHYFORM_BUILDER_DRY', None)
            p = live_plan.Planner(plan_fn=lambda r: None, once=True)
            self.assertEqual(ledger.CAP_RUN_USD, 1.25)
            p.start({})
            p.join()
            with self.assertRaisesRegex(live_plan.Refused, 'One live run was allowed'):
                p.start({})

    def test_a_page_on_another_site_cannot_start_a_run(self):
        self.assertTrue(live_plan.origin_ok(None))  # curl sends no Origin
        self.assertTrue(live_plan.origin_ok('http://localhost:8080'))
        for bad in ('https://example.com', 'http://localhost:8080.example.com', 'null'):
            self.assertFalse(live_plan.origin_ok(bad), bad)

    def test_the_launcher_prints_nothing_from_env(self):
        sh = read('scripts', 'live_once.sh')
        for bad in ('echo $', 'echo "$', 'printenv', 'set -x', 'cat .env', 'cat ./.env', 'env |', 'ANTHROPIC'):
            self.assertNotIn(bad, sh, bad)
        self.assertIn('live_plan.py --once', sh)

    def test_live_runs_are_never_committed(self):
        self.assertIn('runs/live-*/', read('.gitignore').split())


if __name__ == '__main__':
    unittest.main()
