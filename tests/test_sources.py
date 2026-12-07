"""Committed sources, citations and the offline, deterministic rebuild (Task 29)."""
import hashlib, json, os, re, subprocess, sys, tempfile, unittest
from whyform import engine, off, sources

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRAPH = os.path.join(ROOT, 'docs', 'data', 'graph.json')
RECORDS = sources.DIR / sources.SOURCES['fda']['file']
NO_NET = ('import socket\n'
          'def _no(*a, **k): raise OSError("network blocked by the test")\n'
          'socket.socket.connect = socket.socket.connect_ex = socket.create_connection = socket.getaddrinfo = _no\n')


def sha(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


class Lock(unittest.TestCase):
    def test_lock_verifies_offline(self):
        lock = sources.verify()
        self.assertEqual([e['id'] for e in lock], ['off', 'fda'])
        for e in lock:
            self.assertEqual({k: e[k] for k in sources.SOURCES[e['id']]}, sources.SOURCES[e['id']])
            self.assertTrue(e['fetched_at'] and e['bytes'] > 0 and len(e['sha256']) == 64)
        out = subprocess.run([sys.executable, '-c', NO_NET + 'import runpy, sys; sys.argv = ["x", "--verify"]; '
                              'runpy.run_path("scripts/fetch_sources.py", run_name="__main__")'],
                             cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(out.stdout.count('\nok ') + out.stdout.startswith('ok '), 2)

    def test_taxonomy_snapshot_is_the_pinned_file(self):
        self.assertEqual(sha(sources.OFF_TXT), '89402aa615dc7647b370f64d9199941302a74e557fa2ed11af7e5f93cd64313b')

    def test_a_changed_byte_fails_the_build(self):
        with tempfile.TemporaryDirectory() as d:
            lock = json.loads(sources.LOCK.read_text())
            lock['sources'][0]['sha256'] = '0' * 64
            fake = os.path.join(d, 'lock.json')
            json.dump(lock, open(fake, 'w'))
            out = subprocess.run([sys.executable, '-c', 'import pathlib, sys; from whyform import sources, __main__ as m; '
                                  f'sources.LOCK = pathlib.Path({fake!r}); m.STORE = {os.path.join(d, "x.rl")!r}; m.build()'],
                                 cwd=ROOT, capture_output=True, text=True)
            self.assertNotEqual(out.returncode, 0)
            self.assertIn('source off', out.stderr)
            self.assertFalse(os.path.exists(os.path.join(d, 'x.rl')))


class Parse(unittest.TestCase):
    def test_parse_is_unchanged_on_the_full_file(self):
        got = hashlib.sha256(json.dumps(off.parse(sources.OFF_TXT)).encode()).hexdigest()
        self.assertEqual(got, '8633e8ac4b4fb8455576cf4b11730cc340cdc5ec467b880a37afe0d02bf6bcac')  # before Task 29

    def test_cited_lines_point_at_the_stating_lines(self):
        lines = sources.OFF_TXT.read_text(encoding='utf-8').split('\n')
        nodes, names = off.parse_cited(sources.OFF_TXT)
        n = nodes['en:almond']
        self.assertTrue(lines[n['line'] - 1].startswith('en: '))
        self.assertEqual(n['parent_lines'], [70099])  # < en:tree nut, checked by hand in the Task 24 spike
        self.assertEqual(nodes['en:tree-nut']['prop_lines']['allergens'], 70066)
        self.assertEqual(names['en:almonds'], 'en:almond')


class Rebuild(unittest.TestCase):
    def test_two_offline_builds_give_the_committed_export(self):
        with tempfile.TemporaryDirectory() as d:
            shas = []
            for k in (1, 2):
                rl, out = os.path.join(d, f'{k}.rl'), os.path.join(d, f'{k}.json')
                code = NO_NET + ('from whyform import __main__ as m, export; m.STORE = sys.argv[1]; m.build(); '
                                 'export.write(m.engine.connect(sys.argv[1]), sys.argv[2])')
                r = subprocess.run([sys.executable, '-c', 'import sys\n' + code, rl, out], cwd=ROOT, capture_output=True,
                                   text=True, env={k: v for k, v in os.environ.items() if k != 'ANTHROPIC_API_KEY'})
                self.assertEqual(r.returncode, 0, r.stderr)
                shas.append(sha(out))
        self.assertEqual(shas, [sha(GRAPH)] * 2)


class Citations(unittest.TestCase):
    """Every imported fact cites a source and a line, checked on the committed export with a reader written from
    eval/PREREG-builder.md H1 (the block starts at the cited line and ends before the next blank line)."""

    @classmethod
    def setUpClass(cls):
        g = json.load(open(GRAPH, encoding='utf-8'))
        cls.nodes, cls.rels = g['nodes'], g['rels']
        cls.lines = sources.OFF_TXT.read_text(encoding='utf-8').split('\n')
        cls.names = off.parse_cited(sources.OFF_TXT)[1]

    def block(self, line):
        out = []
        for x in self.lines[line - 1:]:
            if not x.strip():
                break
            out.append(x.strip())
        return out

    def test_every_ingredient_cites_its_name_line(self):
        ing = [p for l, p in self.nodes if l == ['Ingredient']]
        self.assertEqual(len(ing), 5895)
        for p in ing:
            self.assertEqual(p['src'], 'off')
            first = next(x for x in self.block(p['line']) if off.NAME.match(x) and not off.PROP.match(x))
            m = off.NAME.match(first)
            self.assertEqual(off.norm(m.group(1), m.group(2).split(',')[0]), p['id'])
            for k in ('vegan', 'vegetarian'):
                if p.get(k) is not None:
                    self.assertIn(f'{k}:en:{p[k]}', [x.replace(' ', '') for x in self.block(p['line'])], p['id'])

    def test_every_is_a_and_carries_cites_its_line(self):
        n = {'IS_A': 0, 'CARRIES': 0}
        for t, a, b, p in self.rels:
            if t not in n:
                continue
            n[t] += 1
            self.assertEqual(p['src'], 'off')
            first = self.lines[p['line'] - 1].strip()
            if t == 'IS_A':
                m = off.NAME.match(first[1:].strip())
                self.assertTrue(first.startswith('<') and m, (a, b))
                pid = off.norm(m.group(1), m.group(2).split(',')[0])
                self.assertEqual(self.names.get(pid, pid), b.split('|', 1)[1])
            else:
                self.assertTrue(first.startswith('allergens:en:'), (a, b))
                self.assertIn(b.split('|', 1)[1], [x.strip() for x in first.split(':', 2)[2].split(',')])
        self.assertEqual(n, {'IS_A': 6348, 'CARRIES': 76})

    def test_every_recall_cites_its_record_and_keeps_only_allowed_fields(self):
        recalls = [p for l, p in self.nodes if l == ['Recall']]
        cited = {a: p['record'] for t, a, b, p in self.rels if t == 'CITED_IN'}
        listed = [r for r in json.load(open(RECORDS)) if sources.printed_list(r.get('product_description')) is not None]
        self.assertEqual(sorted(p['id'] for p in recalls), sorted(r['recall_number'] for r in listed))  # size guard: export only these
        self.assertLess(os.path.getsize(GRAPH), 2_600_000)
        for p in recalls:
            self.assertEqual(set(p), set(sources.RECALL_PROPS))
            self.assertEqual(cited[f'Recall|{p["id"]}'], p['id'])
        self.assertEqual({b for t, a, b, p in self.rels if t == 'CITED_IN'}, {'Source|fda'})

    def test_no_firm_or_address_text_reaches_the_graph(self):
        records = {r['recall_number']: r for r in json.load(open(RECORDS))}
        text = json.dumps([p for l, p in self.nodes if l == ['Recall']] + [r for r in self.rels if r[0] in ('LISTS', 'UNDECLARED')])
        for n in sources.NAMES + sources.ADDRESSES:
            self.assertNotIn(n.lower(), text.lower())
        for p in (p for l, p in self.nodes if l == ['Recall']):
            r = records[p['id']]
            for field in ('recalling_firm', 'address_1', 'product_description'):
                core = re.sub(r'[,.]?\s*\b(inc|llc|corp|co|ltd|company|corporation)\b\.?', '', r[field], flags=re.I).strip()
                if len(core) > 6:
                    self.assertNotIn(core.lower(), p['reason'].lower(), p['id'])

    def test_provenance_nodes(self):
        src = {p['id']: p for l, p in self.nodes if l == ['Source']}
        self.assertEqual(set(src), {'off', 'fda'})
        for e in sources.read_lock():
            self.assertEqual({k: src[e['id']][k] for k in sources.SOURCE_PROPS}, {k: e[k] for k in sources.SOURCE_PROPS})
        types = [t for t, *_ in self.rels]
        self.assertEqual((types.count('DECIDED'), types.count('OF'), types.count('IMPORTED')), (2, 2, 2))

    def test_new_types_come_after_the_old_ones(self):
        new = {'Source', 'Recall', 'Run', 'Approval'}
        labels = [l[0] for l, _ in self.nodes]
        first = min(i for i, l in enumerate(labels) if l in new)
        self.assertTrue(all(l in new for l in labels[first:]))
        rtypes = [t for t, *_ in self.rels]
        first = rtypes.index('CITED_IN')
        self.assertEqual(rtypes[first:], sorted(rtypes[first:], key=['CITED_IN', 'LISTS', 'UNDECLARED', 'DECIDED', 'OF', 'IMPORTED'].index))


class RecallRules(unittest.TestCase):
    """eval/PREREG-recalls.md sections 3 and 4 and clarifications (a) and (f)."""

    def test_printed_list(self):
        self.assertIsNone(sources.printed_list('Cookies, 12 oz. UPC 123'))
        self.assertEqual(sources.printed_list('Bar. INGREDIENTS: oats, honey. Contains: milk'), ' oats, honey. ')
        self.assertEqual(sources.printed_list('Ingredients oats (contains: wheat), salt NET WT 2oz'),
                         ' oats (contains: wheat), salt ')

    def test_tokens(self):
        self.assertEqual(sources.tokens('Sugar, Chocolate Chips (cocoa butter; milk*), 2% salt.'),
                         ['sugar', 'chocolate chips', 'cocoa butter', 'milk', 'salt'])
        self.assertEqual(sources.tokens('a (b (c, d), e), f (g'), ['a', 'b', 'c', 'd', 'e', 'f', 'g'])

    def test_undeclared_words(self):
        self.assertEqual(sources.undeclared('Undeclared milk and wheat'), [('en:milk', 'milk'), ('en:gluten', 'wheat')])
        self.assertEqual(sources.undeclared('undeclared peanut butter'), [])  # clarification (a)
        self.assertEqual(sources.undeclared('Undeclared EGGS; buttermilk'), [('en:eggs', 'eggs')])  # whole words only

    def test_redaction_changes_no_allergen_match(self):
        for r in json.load(open(RECORDS)):
            raw, red = r['reason_for_recall'], sources.redact(r['reason_for_recall'])
            self.assertEqual(sources.undeclared(raw), sources.undeclared(red), r['recall_number'])
            self.assertEqual(bool(re.search('sulfit|sulphit', raw, re.I)), bool(re.search('sulfit|sulphit', red, re.I)))
            self.assertEqual(re.findall(r'\b(?:nuts?|almonds?|walnuts?|pecans?|cashews?|hazelnuts?|pistachios?)\b', raw.lower()),
                             re.findall(r'\b(?:nuts?|almonds?|walnuts?|pecans?|cashews?|hazelnuts?|pistachios?)\b', red.lower()))

    def test_tokens_map_by_exact_name_only(self):
        nodes, names = off.parse_cited(os.path.join(ROOT, 'tests', 'fixtures', 'ingredients-min.txt'))
        rec = [{'recall_number': 'F-1', 'event_id': '1', 'classification': 'Class II', 'report_date': '20240101',
                'reason_for_recall': 'Undeclared milk', 'recalling_firm': 'X', 'product_description': 'Ingredients: Ghee, gheee'}]
        recalls, lists, undecl = sources.recall_rows(rec, names, nodes)
        self.assertEqual(lists, [{'r': 'F-1', 'i': 'en:ghee', 'token': 'ghee', 'pos': 1}])
        self.assertEqual(undecl, [{'r': 'F-1', 'a': 'en:milk', 'text': 'milk'}])
        self.assertEqual(set(recalls[0]), set(sources.RECALL_PROPS))


if __name__ == '__main__':
    unittest.main()
