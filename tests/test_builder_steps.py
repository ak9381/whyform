"""import, check, replay, run evidence and the studio's approvals file. Offline: socket guard on, no key, no SDK.
The fixture tests/fixtures/run-loop is hand-written and approved by a script; it is never shown as owner-approved."""
import io, json, os, pathlib, shutil, subprocess, sys, tempfile, unittest
from contextlib import redirect_stdout
from unittest import mock

from tests.test_builder_core import Base, ROOT
from whyform import __main__ as cli, engine, sources
from whyform.builder import client, gate, plan, runs, steps, tools
from whyform.builder.__main__ import main

LOOP = ROOT / 'tests' / 'fixtures' / 'run-loop'


class Loop(Base):
    def loop_run(self, name='run-loop', approvals=True):
        shutil.copytree(LOOP, self.tmp / name)
        if not approvals:
            (self.tmp / name / 'approvals.jsonl').unlink()
        return name

    def decide(self, name, *lines):
        with (self.tmp / name / 'approvals.jsonl').open('a', encoding='utf-8', newline='\n') as fh:
            for item, kind, decision in lines:
                fh.write(json.dumps({'item': item, 'kind': kind, 'decision': decision, 'by': 'script', 'via': 'cli',
                                     'at': '2026-12-08T00:00:00Z', 'note': 'x'}) + '\n')


class Tools(Loop):
    def test_a_tool_refuses_an_unapproved_source_and_an_unapproved_mapping(self):
        name = self.loop_run(approvals=False)
        c = engine.connect(':memory:')
        with self.assertRaisesRegex(tools.Refused, 'not approved source off'):
            tools.import_off_taxonomy(c, name)
        self.decide(name, ('off', 'source', 'approve'))
        with self.assertRaisesRegex(tools.Refused, 'not approved the mapping'):
            tools.import_off_taxonomy(c, name)
        self.decide(name, ('off.mapping', 'mapping', 'reject'))
        with self.assertRaisesRegex(tools.Refused, 'not approved the mapping'):
            tools.import_off_taxonomy(c, name)
        self.assertEqual(engine.q(c, 'MATCH (n) RETURN count(n) AS n')[0]['n'], 0)
        self.decide(name, ('off.mapping', 'mapping', 'approve'))
        self.assertEqual(tools.import_off_taxonomy(c, name)['nodes'], 5895)

    def test_a_tool_refuses_a_source_the_plan_maps_elsewhere_or_at_another_url(self):
        name = self.loop_run()
        c = engine.connect(':memory:')
        with self.assertRaisesRegex(tools.Refused, 'not import_openfda_recalls'):
            tools.import_openfda_recalls(c, name, 'off')
        with self.assertRaisesRegex(tools.Refused, 'not a source in the plan'):
            tools.import_off_taxonomy(c, name, 'bars-blog-2')
        p = json.loads((self.tmp / name / 'plan.json').read_text(encoding='utf-8'))
        p['needs'][0]['sources'][0]['url'] = 'https://raw.githubusercontent.com/openfoodfacts/other/ingredients.txt'
        runs.write_json(self.tmp / name / 'plan.json', p)
        with self.assertRaisesRegex(tools.Refused, 'not the locked URL'):
            tools.import_off_taxonomy(c, name)

    def test_the_model_cannot_pass_another_argument_or_source(self):
        name = self.loop_run()
        sess = steps.Session(name)
        for tool, args in [('import_off_taxonomy', {'source_id': 'off', 'url': 'https://example.org/x'}),
                           ('import_off_taxonomy', {'path': 'data/private/x'}),
                           ('import_off_taxonomy', {'source_id': 'bars-blog'}),
                           ('fetch_off_taxonomy', {'source_id': 'off'})]:
            with self.assertRaises(tools.Refused):
                sess.call(tool, args)
        self.assertEqual(sess.added, {})

    def test_recalls_need_the_taxonomy_first(self):
        name = self.loop_run()
        with self.assertRaisesRegex(tools.Refused, 'import_off_taxonomy first'):
            tools.import_openfda_recalls(engine.connect(':memory:'), name)


class Import(Loop):
    def test_recorded_tool_loop_replays(self):
        name = self.loop_run()
        client.DRY = True
        steps.import_(name)
        for f in ('graph-delta.json', 'tool-log.jsonl', 'sources.lock.json'):
            self.assertEqual((self.tmp / name / f).read_bytes(), (LOOP / f).read_bytes(), f)
        self.assertNotIn('anthropic', sys.modules)

    def test_direct_gives_the_same_graph_delta_as_the_recorded_loop(self):
        name = self.loop_run()
        steps.import_(name, direct=True)
        self.assertEqual((self.tmp / name / 'graph-delta.json').read_bytes(), (LOOP / 'graph-delta.json').read_bytes())
        log = [json.loads(x) for x in (self.tmp / name / 'tool-log.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual({x['via'] for x in log}, {'direct'})
        self.assertEqual(runs.read(name)['model_calls'], json.loads((LOOP / 'run.json').read_text(encoding='utf-8'))['model_calls'])

    def test_lock_maps_the_plan_id_to_the_lock_id(self):
        lock = json.loads((LOOP / 'sources.lock.json').read_text(encoding='utf-8'))['sources']
        self.assertEqual([(e['plan_source'], e['id']) for e in lock], [('off', 'off'), ('openfda-food-enforcement', 'fda')])

    def test_lock_id_follows_the_locked_url_not_the_planners_id(self):
        from whyform import sources
        from whyform.builder import tools
        off = next(e for e in sources.read_lock() if e['id'] == 'off')
        self.assertEqual(tools.lock_id('off-ingredients-taxonomy', off['url']), 'off')
        self.assertEqual(tools.lock_id('off-ingredients-taxonomy', 'https://example.org/other.txt'), 'off-ingredients-taxonomy')
        self.assertEqual(tools.lock_id('openfda-food-enforcement'), 'fda')
        self.assertEqual(tools.lock_id('x', 'https://api.fda.gov/food/enforcement.json?limit=1'), 'fda')
        self.assertFalse(tools.same_endpoint('https://api.fda.gov/food/enforcement.json', 'https://api.fda.gov/drug/enforcement.json'))
        self.assertFalse(tools.same_endpoint('https://api.fda.gov/food/enforcement.json', 'http://api.fda.gov/food/enforcement.json'))

    def test_a_refused_call_is_logged_and_returned_to_the_model(self):
        name = self.loop_run()
        turns = iter([
            [{'type': 'tool_use', 'id': 't1', 'name': 'import_openfda_recalls', 'input': {'source_id': 'openfda-food-enforcement'}}],
            [{'type': 'tool_use', 'id': 't2', 'name': 'import_off_taxonomy', 'input': {'source_id': 'off', 'url': 'https://e.org'}}],
            [{'type': 'tool_use', 'id': 't3', 'name': 'import_off_taxonomy', 'input': {'source_id': 'off'}}],
            [{'type': 'tool_use', 'id': 't4', 'name': 'import_openfda_recalls', 'input': {'source_id': 'openfda-food-enforcement'}}],
            [{'type': 'text', 'text': 'done'}]])
        sent = []

        def fake_call(run, step, model, system, messages, **kw):
            sent.append(messages)
            return {'content': next(turns), 'model': model}
        with mock.patch.object(client, 'call', fake_call):
            steps.import_(name)
        log = [json.loads(x) for x in (self.tmp / name / 'tool-log.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual([x['ok'] for x in log], [False, False, True, True])
        self.assertTrue(sent[1][-1]['content'][0]['is_error'])
        # the same import, whatever the order, gives the same delta
        self.assertEqual((self.tmp / name / 'graph-delta.json').read_bytes(), (LOOP / 'graph-delta.json').read_bytes())

    def test_at_most_12_turns(self):
        name = self.loop_run()
        loop = {'content': [{'type': 'tool_use', 'id': 't', 'name': 'import_off_taxonomy', 'input': {'source_id': 'off'}}]}
        with mock.patch.object(client, 'call', return_value=loop) as call, self.assertRaises(steps.ImportFailed):
            steps.import_(name)
        self.assertEqual(call.call_count, steps.MAX_TURNS)
        self.assertEqual(runs.read(name)['status'], 'import_failed')

    def test_nothing_approved_imports_nothing(self):
        name = self.loop_run(approvals=False)
        with self.assertRaisesRegex(ValueError, 'nothing'):
            steps.import_(name, direct=True)
        self.assertEqual((self.tmp / name / 'graph-delta.json').read_bytes(), (LOOP / 'graph-delta.json').read_bytes())


class Check(Loop):
    def test_check_passes_on_the_fixture_and_fails_on_a_changed_delta(self):
        name = self.loop_run()
        out = steps.check(name)
        self.assertTrue(out['passed'], out['failures'])
        self.assertEqual((self.tmp / name / 'check.json').read_bytes(), (LOOP / 'check.json').read_bytes())
        self.assertEqual(runs.read(name)['status'], 'complete')
        d = json.loads((self.tmp / name / 'graph-delta.json').read_text(encoding='utf-8'))
        d['sources']['off']['rels']['IS_A'] += 1
        runs.write_json(self.tmp / name / 'graph-delta.json', d)
        out = steps.check(name)
        self.assertFalse(out['passed'])
        self.assertTrue(any('graph delta' in f for f in out['failures']))
        self.assertEqual(runs.read(name)['status'], 'check_failed')

    def test_a_citation_that_does_not_resolve_fails(self):
        c = engine.connect(':memory:')
        sources.write_sources(c, sources.read_lock())
        engine.q(c, 'CREATE (:Ingredient {id: "en:a", src: "off", line: 1}), (:Ingredient {id: "en:b", src: "nowhere", line: 1}), '
                    '(:Ingredient {id: "en:c", src: "off", line: 99999999}), (:Recall {id: "F-0000-2099"})')
        checked, fails = steps._citations(c)
        self.assertEqual(checked, 4)
        self.assertEqual(len(fails), 3, fails)


class Replay(Loop):
    def test_replay_matches_and_detects_a_one_byte_change(self):
        name = self.loop_run()
        client.DRY = True
        self.assertEqual(steps.replay(name), [])
        f = self.tmp / name / 'graph-delta.json'
        data = bytearray(f.read_bytes())
        data[data.index(b'5895')] = ord('6')
        f.write_bytes(bytes(data))
        self.assertEqual(steps.replay(name), ['graph-delta.json'])

    def test_replay_cli_needs_dry_run(self):
        with self.assertRaises(SystemExit), redirect_stdout(io.StringIO()), mock.patch('sys.stderr', io.StringIO()):
            main(['replay', 'run-loop', '--runs', str(LOOP.parent)])


class Revised(Loop):
    REVISE = ROOT / 'tests' / 'fixtures' / 'run-revise'

    def revise_run(self):
        shutil.copytree(self.REVISE, self.tmp / 'run-revise')
        return 'run-revise'

    def test_each_revise_pass_is_recorded(self):
        r = json.loads((self.REVISE / 'run.json').read_text(encoding='utf-8'))
        self.assertEqual(r['revisions'], [{'pass': 1, 'approvals_lines': 2, 'calls': ['calls/003.json', 'calls/004.json']}])
        lines = [json.loads(x) for x in (self.REVISE / 'approvals.jsonl').read_text(encoding='utf-8').splitlines()]
        self.assertEqual([x['decision'] for x in lines[:2]], ['ask', 'use'])
        sent = json.loads((self.REVISE / 'calls' / '003.json').read_text(encoding='utf-8'))['request']['messages'][0]['content']
        self.assertIn('why this commit', sent)
        self.assertNotIn('"decision": "approve"', sent)  # the approvals made after the pass were not sent

    def test_replay_reruns_every_pass_and_compares_each_plan_version(self):
        name = self.revise_run()
        client.DRY = True
        self.assertEqual(steps.replay(name), [])
        # lines added after the pass must not reach its replay
        with (self.tmp / name / 'approvals.jsonl').open('a', encoding='utf-8', newline='\n') as fh:
            fh.write(json.dumps({'item': 'bars-blog', 'kind': 'source', 'decision': 'ask', 'by': 'script', 'via': 'cli',
                                 'at': '2026-12-09T00:00:00Z', 'note': 'a later question?'}) + '\n')
        self.assertEqual(steps.replay(name), [])
        f = self.tmp / name / 'plan.v1.json'
        f.write_bytes(f.read_bytes().replace(b'need-2', b'need-3', 1))
        self.assertEqual(steps.replay(name), ['plan.v1.json'])

    def test_a_revised_run_with_no_recorded_passes_is_refused(self):
        name = self.revise_run()
        run = json.loads((self.tmp / name / 'run.json').read_text(encoding='utf-8'))
        del run['revisions']
        runs.write_json(self.tmp / name / 'run.json', run)
        with self.assertRaisesRegex(ValueError, 'revise passes'):
            steps.replay(name)


class Evidence(unittest.TestCase):
    def test_scripted_and_unfinished_runs_stay_out_unless_a_test_asks(self):
        self.assertEqual(cli.read_runs(LOOP.parent), [])
        rows = cli.read_runs(LOOP.parent, include_scripted=True)
        self.assertEqual([r['run']['id'] for r in rows], ['run-loop', 'run-revise'])  # run-min is only planned
        self.assertTrue(all(r['run']['scripted'] for r in rows))
        self.assertEqual({a['by'] for a in rows[0]['approvals']}, {'script'})
        self.assertEqual([(i['source'], i['nodes']) for i in rows[0]['imported']], [('off', 5909), ('fda', 1575)])

    def test_run_evidence_in_the_graph(self):
        c = engine.connect(':memory:')
        sources.write_sources(c, sources.read_lock())
        engine.add_runs(c, cli.read_runs(LOOP.parent, include_scripted=True))
        n = lambda x: engine.q(c, x)[0]['n']
        self.assertEqual(n('MATCH (:Run {id: "run-loop"})-[:PLANNED]->(:Need) RETURN count(*) AS n'), 2)
        self.assertEqual(n('MATCH (:Run {id: "run-loop"})-[:PLANNED]->(:Need)-[m:MET_BY {proposed_by: "claude"}]->(:Source) RETURN count(m) AS n'), 3)
        self.assertEqual(n('MATCH (:Run {id: "run-loop"})-[:DECIDED]->(a:Approval)-[:OF]->(:Source {id: "fda"}) RETURN count(a) AS n'), 2)
        self.assertEqual(n('MATCH (:Run {id: "run-loop"})-[i:IMPORTED]->(:Source) RETURN sum(i.rels) AS n'), 6424 + 4139)
        self.assertEqual(n('MATCH (s:Source {candidate: true}) RETURN count(s) AS n'), 1)

    def test_the_committed_runs_folder_adds_nothing_yet(self):
        self.assertEqual(cli.read_runs(), [])


class Studio(Loop):
    def test_the_studio_file_is_accepted_by_approve_from(self):
        if not shutil.which('node'):
            self.skipTest('node not installed')
        name = self.loop_run(approvals=False)
        js = ("import { planItems, approvalsJsonl } from './docs/js/sources.js'; import fs from 'node:fs';"
              "const plan = JSON.parse(fs.readFileSync(process.argv[1]));"
              "const ds = planItems(plan).map((x, i) => ({ item: x.item, kind: x.kind, at: '2026-12-09T10:00:00Z',"
              "  decision: ['approve', 'reject', 'use', 'ask', 'reject'][i % 5], note: ['', 'too old', 'https://www.fda.gov/food', 'why?', 'blocked'][i % 5] }));"
              "process.stdout.write(approvalsJsonl(ds));")
        out = subprocess.run(['node', '--input-type=module', '-e', js, str(self.tmp / name / 'plan.json')], cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout
        f = self.tmp / 'approvals.jsonl'
        f.write_text(out)
        with redirect_stdout(io.StringIO()):
            lines = gate.approve(name, from_file=f)
        self.assertEqual([x['decision'] for x in lines], ['approve', 'reject', 'use', 'ask', 'reject'])  # the fifth was not fetched: no approve
        self.assertEqual({(x['via'], x['by']) for x in lines}, {('studio', 'owner')})

    def test_a_source_that_was_not_fetched_cannot_be_approved(self):
        name = self.loop_run(approvals=False)
        p = runs.read_json(self.tmp / name / 'plan.json')
        dead = sorted(gate.unfetched(p))
        self.assertTrue(dead)
        f = self.tmp / 'a.jsonl'
        f.write_text(json.dumps({'item': 'off', 'kind': 'source', 'decision': 'approve', 'note': ''}) + '\n'
                     + json.dumps({'item': dead[0], 'kind': 'source', 'decision': 'approve', 'note': ''}) + '\n')
        with self.assertRaisesRegex(ValueError, f'{dead[0]}: Not fetched. Nothing to approve.'):
            gate.approve(name, from_file=f)
        self.assertFalse((self.tmp / name / 'approvals.jsonl').exists())  # all or none: the good line is not written either
        f.write_text(json.dumps({'item': dead[0], 'kind': 'source', 'decision': 'reject', 'note': 'not fetched'}) + '\n')
        out = io.StringIO()
        with redirect_stdout(out):
            self.assertEqual(gate.approve(name, from_file=f)[0]['decision'], 'reject')
        answers = iter(['approve', 'reject not there'] + [''] * 20)  # typed at the prompt: refused, asked again
        with mock.patch('builtins.input', lambda prompt='': next(answers) if prompt == f'{dead[0]} > ' else ''), redirect_stdout(out):
            lines = gate.approve(name)
        self.assertEqual([(x['item'], x['decision']) for x in lines], [(dead[0], 'reject')])
        self.assertIn(gate.NOT_FETCHED, out.getvalue())
        ok = {'fetch': {'status': 200, 'sha256': 'x'}, 'source_id': 'a'}
        self.assertEqual(gate.unfetched({'needs': [{'sources': [ok, dict(ok, fetch=None), dict(ok, source_id='b', fetch={'status': 200, 'sha256': gate.EMPTY})]}]}), {'b'})

    def test_a_file_without_the_studio_marker_is_recorded_as_a_file(self):
        name = self.loop_run(approvals=False)
        f = self.tmp / 'hand.jsonl'
        f.write_text(json.dumps({'item': 'off', 'kind': 'source', 'decision': 'approve', 'note': ''}) + '\n')
        with redirect_stdout(io.StringIO()):
            self.assertEqual(gate.approve(name, from_file=f)[0]['via'], 'file')

    def test_labels_name_a_scripted_run(self):
        self.assertEqual(gate.label({'model_calls': 2, 'scripted': True}, {'proposed_by': 'claude'}, dry=False),
                         'proposed by Claude; approvals by a test script, not the owner')
        self.assertEqual(gate.label({'model_calls': 2}, {'proposed_by': 'claude'}, dry=False), 'proposed by Claude')

    def test_a_plan_from_the_users_own_ai_client_says_so_and_validates(self):
        from whyform.builder import schemas
        self.assertEqual(gate.label({'model_calls': 0}, {'proposed_by': 'client'}, dry=False), 'Planned by your own AI client')
        p = json.loads((ROOT / 'tests' / 'fixtures' / 'food-001' / 'plan.json').read_text(encoding='utf-8'))
        mcp = json.loads(json.dumps(p).replace('"proposed_by": "claude"', '"proposed_by": "client"'))
        self.assertEqual(schemas.validate_plan(mcp), [])
        mcp['proposed_by'] = 'someone'
        self.assertIn('proposed_by must be claude, builder or client', schemas.validate_plan(mcp))


class Errors(Base):
    def test_errors_print_without_terminal_escapes(self):
        out = io.StringIO()
        with mock.patch.object(plan, 'template', side_effect=plan.PlanFailed('bad \x1b[2Jplan ‮')), redirect_stdout(out):
            self.assertEqual(main(['plan', 'x', '--template']), 1)
        self.assertEqual(out.getvalue(), 'bad plan \n')


if __name__ == '__main__':
    unittest.main()
