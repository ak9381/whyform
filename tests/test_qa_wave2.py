"""QA wave 1, part 2 (Task 15): CLI and MCP robustness, honest why paths, reader warnings that match the badges.
Every CLI and MCP test checks that the committed whyform.rl is byte-identical afterwards."""
import glob, hashlib, json, os, subprocess, sys, tempfile, unittest
from whyform import engine
from tests.test_engine import fresh

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORE = os.path.join(ROOT, 'whyform.rl')
US = 'daybreak-bar-us'


def sha(path=STORE):
    h = hashlib.sha1()
    for f in sorted(glob.glob(os.path.join(path, '**'), recursive=True)) if os.path.isdir(path) else [path]:
        if os.path.isfile(f):
            with open(f, 'rb') as fh:
                h.update(fh.read())
    return h.hexdigest()


class StoreUntouched(unittest.TestCase):
    def setUp(self):
        self.before = sha()
        self.tmp = tempfile.mkdtemp(prefix='wf-test-tmp-')
        self.env = {k: v for k, v in os.environ.items() if k not in ('WHYFORM_RL', 'WHYFORM_WRITE')}
        self.env['TMPDIR'] = self.tmp

    def tearDown(self):
        self.assertEqual(sha(), self.before, 'whyform.rl changed')
        self.assertEqual(os.listdir(self.tmp), [], 'a temp copy was left behind')
        os.rmdir(self.tmp)


class Cli(StoreUntouched):
    def run_cli(self, *args, env=None):
        return subprocess.run([sys.executable, '-m', 'whyform', *args], cwd=ROOT, env=env or self.env, capture_output=True, text=True)

    def assertFails(self, code, args, words):
        r = self.run_cli(*args)
        self.assertEqual(r.returncode, code, (args, r.stdout, r.stderr))
        self.assertNotIn('Traceback', r.stderr, args)
        self.assertIn(words, r.stderr, args)
        return r

    def test_missing_arguments_print_usage_and_exit_2(self):
        for args in (['show'], ['plan', US], ['design', US], ['edit', US], ['show', US, 'extra'], ['foo'], ['foo', US]):
            self.assertFails(2, args, 'usage:')

    def test_build_with_extra_arguments_does_not_rebuild(self):
        dest = os.path.join(self.tmp, 'other.rl')
        r = self.run_cli('build', 'extra', env=dict(self.env, WHYFORM_RL=dest))
        self.assertEqual(r.returncode, 2, r.stderr)
        self.assertFalse(os.path.exists(dest))

    def test_bad_input_is_one_plain_line_and_exit_1(self):
        cases = [(['edit', US, 'en:pea-protein=>en:nope'], "unknown ingredient 'en:nope'"),
                 (['edit', US, 'en:milk=>en:honey'], "'en:milk' is not in daybreak-bar-us"),
                 (['edit', US, 'sale_price=5'], 'derived'),
                 (['edit', US, 'mrp=abc'], 'mrp needs a number'),
                 (['edit', US, 'mrp=0'], 'Nothing was changed'),
                 (['edit', US, '+en:milk@nopart'], "no part 'nopart' in daybreak-bar-us"),
                 (['edit', US, '=>'], 'cannot read change'),
                 (['edit', US, '+en:milk@'], 'cannot read change'),
                 (['edit', US, 'en:pea-protein=>en:almond'], "'en:almond' is already in daybreak-bar-us"),
                 (['design', US, 'student', 'notjson'], 'taste must be a JSON object'),
                 (['design', US, 'student', '[1]'], 'taste must be a JSON object'),
                 (['design', US, 'student', '{"density":"abc"}'], 'density'),
                 (['plan', US, 'nobody'], "unknown reader 'nobody'. Readers: allergy-parent, gift-buyer, gym-regular, student"),
                 (['plan', US, ''], 'unknown reader'),
                 (['design', US, 'nobody'], 'unknown reader')]
        for args, words in cases:
            self.assertFails(1, args, words)

    def test_spaces_around_a_change_are_ignored(self):
        r = self.run_cli('edit', US, ' en:pea-protein => en:whey-protein-isolate ')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn('Contains: milk, nuts.', r.stdout)

    def test_a_hidden_line_never_prints_none(self):
        r = self.run_cli('edit', US, 'review_count=19')
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertNotIn('None', r.stdout)
        self.assertIn('+ (hidden)', r.stdout)

    def test_temp_copy_is_removed_on_success_error_and_ctrl_c(self):
        self.run_cli('show', US)
        self.run_cli('edit', US, 'sale_price=5')
        code = ('import sys\nfrom whyform import __main__ as m, engine\n'
                'def boom(*a): raise KeyboardInterrupt\nengine.lines = boom\n'
                'try:\n    m.main(["show", "daybreak-bar-us"])\nexcept KeyboardInterrupt:\n    sys.exit(130)\n')
        r = subprocess.run([sys.executable, '-c', code], cwd=ROOT, env=self.env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 130, r.stderr)
        # tearDown asserts that TMPDIR is empty


class Mcp(StoreUntouched):
    def setUp(self):
        super().setUp()
        self.p = subprocess.Popen([sys.executable, '-m', 'whyform.mcp'], cwd=ROOT, env=self.env, text=True,
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE)

    def tearDown(self):
        self.p.stdin.close()
        self.p.wait(timeout=10)
        self.p.stdout.close()
        super().tearDown()

    def raw(self, line):
        self.p.stdin.write(line + '\n')
        self.p.stdin.flush()
        return json.loads(self.p.stdout.readline())

    def send(self, mid, method, params):
        return self.raw(json.dumps({'jsonrpc': '2.0', 'id': mid, 'method': method, 'params': params}))

    def call(self, name, **args):
        return self.send(1, 'tools/call', {'name': name, 'arguments': args})

    def alive(self):
        self.assertEqual(self.send(99, 'ping', {})['result'], {})

    def test_malformed_messages_get_errors_and_the_server_keeps_serving(self):
        for params, code in (('x', -32602), ([1], -32602), ({'name': 'grow', 'arguments': 'x'}, -32602),
                             ({'name': 'nope', 'arguments': {}}, -32602), ({'name': 'grow', 'arguments': {}}, -32602),
                             ({'name': 'grow', 'arguments': {'product': US, 'extra': 1}}, -32602),
                             ({'name': 'why', 'arguments': {'product': US, 'claim': 'nope'}}, -32602),
                             ({'name': 'change_recipe', 'arguments': {'product': US, 'action': 'bogus', 'ingredient': 'en:almond'}}, -32602)):
            out = self.send(5, 'tools/call', params)
            self.assertEqual(out['error']['code'], code, params)
            self.assertEqual(out['id'], 5)
            self.alive()
        self.assertEqual(self.raw('[1, 2]')['error']['code'], -32600)
        self.assertEqual(self.raw('{"jsonrpc": "2.0", "id": 7, "method": 3}')['error']['code'], -32601)
        self.alive()

    def test_cypher_cannot_write(self):
        for q in ('INSERT (:Hack {id: 1})', 'insert (:Hack)', 'MATCH (n:Fact) SET n.value = "1"', 'MERGE (:Hack)',
                  'MATCH (n:Viewer) DETACH DELETE n', 'CREATE INDEX hack IF NOT EXISTS FOR (n:Fact) ON (n.key)',
                  'FOREACH (x IN [1] | CREATE (:Hack))', "RETURN 1 AS a // ' \nINSERT (:Hack)"):
            res = self.call('cypher', query=q)['result']
            self.assertTrue(res['isError'], q)
        rows = json.loads(self.call('cypher', query='MATCH (h:Hack) RETURN count(h) AS n')['result']['content'][0]['text'])
        self.assertEqual(rows, [{'n': 0}])
        n = json.loads(self.call('cypher', query='MATCH (v:Viewer) RETURN count(v) AS n')['result']['content'][0]['text'])
        self.assertEqual(n, [{'n': 4}])
        ok = self.call('cypher', query="MATCH (p:Product) WHERE p.name <> 'Daybreak Set' RETURN count(p) AS n")['result']
        self.assertFalse(ok['isError'], ok)  # a write word inside a string is only text

    def test_a_write_that_slips_past_the_word_check_is_rolled_back(self):
        import re, shutil
        from whyform import mcp
        dst = os.path.join(self.tmp, 'copy.rl')
        (shutil.copytree if os.path.isdir(STORE) else shutil.copy)(STORE, dst)
        server, words = mcp.Server(dst), mcp.WRITES
        try:
            mcp.WRITES = re.compile('(?!)')  # a check that never matches
            server.cypher('INSERT (:Hack {id: 1})')
            server.cypher("MATCH (v:Viewer {id: 'student'}) DETACH DELETE v")
        finally:
            mcp.WRITES = words
        self.assertEqual(server.cypher('MATCH (h:Hack) RETURN count(h) AS n'), [{'n': 0}])
        self.assertEqual(server.cypher('MATCH (v:Viewer) RETURN count(v) AS n'), [{'n': 4}])
        server.conn.close()
        shutil.rmtree(dst) if os.path.isdir(dst) else os.remove(dst)

    def test_change_recipe_with_an_unknown_action_is_an_error(self):
        from whyform.mcp import Server
        with self.assertRaises(ValueError):
            Server.change_recipe(None, US, 'bogus', 'en:almond')

    def test_tool_failures_are_readable_and_the_session_keeps_working(self):
        for name, args in (('set_taste', {'product': 'nope', 'values': {'density': 0.5}}),
                           ('set_taste', {'product': US, 'values': {'bogus': 0.5}}),
                           ('set_taste', {'product': US, 'values': {'density': 5}}),
                           ('grow', {'product': US + '~rival'}),
                           ('plan_page', {'product': US, 'viewer': 'nobody'})):
            res = self.call(name, **args)['result']
            self.assertTrue(res['isError'], (name, args))
        res = self.call('approve_line', product=US, claim='faq.returns', wording='')['result']
        self.assertEqual(json.loads(res['content'][0]['text'])['shown'], '30-day easy returns.')
        self.alive()


class EvalHelp(unittest.TestCase):
    def test_help_prints_usage_and_writes_nothing(self):
        before = {f: sha(os.path.join(ROOT, 'results', f)) for f in os.listdir(os.path.join(ROOT, 'results'))}
        for script in ('run_eval.py', 'run_catalogue.py'):
            for flag, code in (('--help', 0), ('-h', 0), ('--bogus', 2)):
                r = subprocess.run([sys.executable, os.path.join('eval', script), flag], cwd=ROOT, capture_output=True,
                                   text=True, timeout=20)
                self.assertEqual(r.returncode, code, (script, flag, r.stderr))
                self.assertIn('python eval/' + script, r.stdout + r.stderr)
        self.assertEqual({f: sha(os.path.join(ROOT, 'results', f)) for f in os.listdir(os.path.join(ROOT, 'results'))}, before)


class WhyNamesTheCause(unittest.TestCase):
    def test_undoing_whey_names_the_whey_that_left(self):
        c = fresh()
        engine.edit(c, US, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        res = engine.edit(c, US, {'swap': 'en:whey-protein-isolate', 'with': 'en:pea-protein'})
        paths = {l['claim']: l['path'] for l in res['lines']}
        self.assertEqual(paths['faq.allergens'], ['recipe', 'en:whey-protein-isolate', 'en:whey-protein', 'en:milk-proteins', 'faq.allergens'])
        self.assertEqual(paths['faq.vegan'][1], 'en:whey-protein-isolate')

    def test_adding_whey_still_names_the_whey_that_came_in(self):
        c = fresh()
        res = engine.edit(c, US, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        paths = {l['claim']: l['path'] for l in res['lines']}
        self.assertEqual(paths['faq.allergens'][1], 'en:whey-protein-isolate')

    def test_a_price_path_runs_only_through_facts_that_changed(self):
        c = fresh()
        res = engine.edit(c, US, {'fact': 'mrp', 'value': 50})
        changed = set(res['changed_facts'])
        self.assertIn('savings_pct', engine.stored_facts(c, US))
        self.assertNotIn('savings_pct', changed)
        paths = {l['claim']: l['path'] for l in res['lines']}
        self.assertEqual(paths['ad.price'], ['mrp', 'sale_price', 'code_price', 'ships_free', 'ad.price'])
        for claim, path in paths.items():
            self.assertTrue(set(path[:-1]) <= changed, (claim, path))


class ReaderWarningsMatchTheBadges(unittest.TestCase):
    def test_the_gift_buyer_is_warned_about_peanuts(self):
        c = fresh()
        engine.edit(c, US, {'swap': 'en:almond', 'with': 'en:peanut'})
        self.assertNotIn('No nut ingredients', engine.lines(c, US)['hero.badges'])
        self.assertEqual([w['allergen'] for w in engine.conflicts(c, US, 'gift-buyer')], ['en:peanuts'])
        self.assertIn('warning', engine.page_plan(c, US, 'gift-buyer')[0])

    def test_a_reader_who_avoids_any_nut_avoids_the_whole_nut_free_set(self):
        from whyform.claims import NUTS
        c = fresh()
        for v in engine.q(c, 'MATCH (v:Viewer) RETURN v.id AS id'):
            avoids = {r['a'] for r in engine.q(c, 'MATCH (:Viewer {id: $v})-[:AVOIDS]->(a:Allergen) RETURN a.id AS a', v=v['id'])}
            if avoids & set(NUTS):
                self.assertLessEqual(set(NUTS), avoids, v['id'])

    def test_the_nut_free_badge_and_the_warning_agree_on_every_nut(self):
        for nut in ('en:almond', 'en:peanut'):
            c = fresh()
            if nut != 'en:almond':
                engine.edit(c, US, {'swap': 'en:almond', 'with': nut})
            badge = 'No nut ingredients' in (engine.lines(c, US)['hero.badges'] or '')
            warned = bool(engine.conflicts(c, US, 'gift-buyer'))
            self.assertNotEqual(badge, warned, nut)


class SavingsLine(unittest.TestCase):
    def test_no_savings_line_when_the_rounded_percent_is_zero(self):
        c = fresh()
        engine.edit(c, US, {'fact': 'sale_pct', 'value': 0})
        engine.edit(c, US, {'fact': 'mrp', 'value': 20.1})
        engine.edit(c, US, {'fact': 'code_pct', 'value': 0.4})  # saves $0.08, 0% after rounding
        facts = engine.stored_facts(c, US)
        self.assertGreater(facts['savings'], 0)
        self.assertEqual(facts['savings_pct'], 0)
        self.assertIsNone(engine.lines(c, US)['offer.savings'])


if __name__ == '__main__':
    unittest.main()
