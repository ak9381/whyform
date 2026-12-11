"""The section breakdown in the graph, and the references step: the domain agent picks reference sections (dry, no key)."""
import json, pathlib, shutil, tempfile, unittest

from whyform import __main__ as cli, engine
from whyform.builder import __main__ as builder_cli, client, ledger, references, runs

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIX = ROOT / 'tests' / 'fixtures' / 'run-refs'
SLICE = json.loads((ROOT / 'data' / 'sections' / 'slice.json').read_text(encoding='utf-8'))
GRAPH = json.loads((ROOT / 'docs' / 'data' / 'graph.json').read_text(encoding='utf-8'))


class Breakdown(unittest.TestCase):
    def test_slice_carries_structure_and_no_copy(self):
        with_parts = [x for x in SLICE['sections'] if 'components' in x]
        self.assertEqual((len(SLICE['sites']), len(SLICE['sections']), len(with_parts)), (179, 1876, 1776))
        keys = set().union(*(set(x) for x in SLICE['sections']))
        self.assertEqual(keys, {'id', 'site', 'ord', 'pattern', 'techniques', 'bbox', 'density', 'role', 'layout',
                                'confidence', 'components', 'images'})
        self.assertEqual(set().union(*(set(c) for x in with_parts for c in x['components'])), {'type', 'count', 'variant'})
        self.assertEqual(set().union(*(set(i) for x in with_parts for i in x['images'])), {'role', 'count'})
        self.assertFalse(any(c['type'].startswith('prov-') for x in with_parts for c in x['components']))

    def test_graph_has_the_breakdown(self):
        n = lambda lab: [p for l, p in GRAPH['nodes'] if l[0] == lab]
        rels = lambda t: [r for r in GRAPH['rels'] if r[0] == t]
        want = sum(len(x.get('components', [])) for x in SLICE['sections'])
        self.assertEqual((len(rels('HAS_ELEMENT')), len(rels('SHOWS'))), (want, 1328))
        self.assertEqual(want, 3323)
        self.assertEqual(sorted(p['id'] for p in n('ImageRole')), ['decor', 'people', 'product', 'proof'])
        prov = {p['id']: p['candidate'] for p in n('Component') if p.get('provisional')}
        self.assertEqual(prov, SLICE['component_candidates'])
        self.assertEqual(len(n('Component')), 37 + 16)
        self.assertTrue(all('definition' in p for p in n('Component') if not p.get('provisional')))  # taxonomy nodes untouched
        self.assertEqual(sum(1 for p in n('Section') if 'bbox' in p), 1776)
        first = next(r for r in rels('HAS_ELEMENT') if r[3].get('variant'))
        self.assertEqual(set(first[3]), {'count', 'variant'})


class References(unittest.TestCase):
    def setUp(self):
        self.tmp = pathlib.Path(tempfile.mkdtemp())
        self.saved, runs.RUNS = runs.RUNS, self.tmp
        shutil.copytree(FIX, self.tmp / 'run-refs')
        self.addCleanup(self.done)

    def done(self):
        runs.RUNS = self.saved
        client.reset()
        shutil.rmtree(self.tmp)

    def test_dry_run_rewrites_the_same_references_with_no_key_and_no_ledger_line(self):
        (self.tmp / 'run-refs' / 'references.json').unlink()
        r = references.references('run-refs', dry=True)
        self.assertEqual((self.tmp / 'run-refs' / 'references.json').read_bytes(), (FIX / 'references.json').read_bytes())
        self.assertEqual((r['step'], r['proposed_by'], r['model']), ('plan.references', 'claude', 'claude-sonnet-5-5'))
        self.assertTrue(all(p['why'] and p['proposed_by'] == 'claude' for p in r['picked']))
        self.assertFalse(ledger.path().exists())
        client.reset()
        client.DRY = True
        self.assertEqual(builder_cli.main(['references', 'run-refs', '--runs', str(self.tmp), '--dry-run']), 0)

    def test_a_changed_brief_does_not_replay(self):
        brief = runs.read_json(self.tmp / 'run-refs' / 'brief.json')
        runs.write_json(self.tmp / 'run-refs' / 'brief.json', dict(brief, sells='protein powder'))
        with self.assertRaises(client.ReplayMismatch):
            references.references('run-refs', dry=True)

    def test_an_answer_with_an_unknown_section_is_refused(self):
        f = self.tmp / 'run-refs' / 'calls' / '001.json'
        rec = runs.read_json(f)
        bad = json.loads(rec['response']['content'][0]['text'])
        bad['picked'][0]['section'] = 'no-such-page:0'
        rec['response']['content'][0]['text'] = json.dumps(bad)
        runs.write_json(f, rec)
        with self.assertRaisesRegex(client.ReplayMismatch, 'no recorded calls 002'):  # it asks again; nothing is written
            references.references('run-refs', dry=True)
        self.assertEqual(references.check(bad, *references.catalogue(SLICE)[1:]), ["'no-such-page:0' is not a section id in the catalogue"])

    def test_check(self):
        _, ids, industries = references.catalogue(SLICE)
        ok = {'picked': [{'section': '1mg:0', 'why': 'x'}], 'rejected': [{'industry': 'crypto', 'why': 'y'}]}
        self.assertEqual(references.check(ok, ids, industries), [])
        errs = references.check({'picked': [{'section': '1mg:0', 'why': 'x'}, {'section': '1mg:0', 'why': ''},
                                            {'section': 'zameen:0', 'why': 'z' * 201}],
                                 'rejected': [{'industry': 'pets', 'why': 'y'}]}, ids, industries)
        self.assertEqual(len(errs), 5)  # twice, empty why, no breakdown so not in the catalogue, long why, unknown industry
        self.assertTrue(references.check({'picked': [], 'rejected': []}, ids, industries))
        self.assertTrue(references.check({'picked': [{'section': x, 'why': 'x'} for x in list(ids)[:13]], 'rejected': []}, ids, industries))

    def test_catalogue_is_compact_structure_only_and_one_call_stays_cheap(self):
        text, ids, _ = references.catalogue(SLICE)
        self.assertEqual(len(ids), 1776)
        self.assertIn('1mg | healthcare | in | homepage\n0 split-hero (offer): button14 card22', text)
        self.assertLess(len(text), 80_000)
        # shortcut: tokens are estimated at 3 characters each (ids and digits); the live call counts them before it reserves
        tokens = (len(text) + len(references.SYSTEM) + 300) / 3
        usd = (tokens * ledger.PRICES[references.MAPPING_MODEL][0] + references.MAX_TOKENS * ledger.PRICES[references.MAPPING_MODEL][1]) / 1e6
        self.assertLess(usd, 0.08)

    def test_picks_go_into_the_graph_as_run_picked_section(self):
        rows = cli.read_picks(self.tmp)
        c = engine.connect(':memory:')
        engine.q(c, 'UNWIND $s AS s CREATE (:Section {id: s})', s=[p['section'] for p in rows[0]['picked']])
        engine.add_picks(c, rows)
        got = engine.q(c, 'MATCH (r:Run {id: "run-refs"})-[p:PICKED]->(s:Section) RETURN s.id AS s, p.why AS why, p.proposed_by AS by, '
                          'r.kind AS kind, r.fixture AS fixture ORDER BY p.pos')
        want = runs.read_json(FIX / 'references.json')['picked']
        self.assertEqual([(g['s'], g['why'], g['by']) for g in got], [(p['section'], p['why'], 'claude') for p in want])
        self.assertEqual((got[0]['kind'], got[0]['fixture']), ('references', 'hand-written responses; not a real Claude run'))
        self.assertEqual(engine.q(c, engine.RUN_Q), [])  # a run with picks only is not a builder run in the studio's list
        with self.assertRaisesRegex(ValueError, 'not in the graph'):
            engine.add_picks(engine.connect(':memory:'), rows)


if __name__ == '__main__':
    unittest.main()
