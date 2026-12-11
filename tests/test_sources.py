"""Committed sources, citations and the offline, deterministic rebuild."""
import hashlib, json, os, re, subprocess, sys, tempfile, unittest
from whyform import engine, off, sources

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GRAPH = os.path.join(ROOT, 'docs', 'data', 'graph.json')
RECORDS = sources.DIR / sources.SOURCES['fda']['file']  # verbatim, gitignored: only after scripts/fetch_sources.py --fda
DERIVED = sources.DIR / sources.FDA_DERIVED
NO_NET = ('import socket\n'
          'def _no(*a, **k): raise OSError("network blocked by the test")\n'
          'socket.socket.connect = socket.socket.connect_ex = socket.create_connection = socket.getaddrinfo = _no\n')


def sha(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()


class Lock(unittest.TestCase):
    def test_lock_verifies_offline(self):
        lock = sources.verify()
        self.assertEqual([e['id'] for e in lock], ['off', 'fda', 'vt'])
        for e in lock:
            self.assertEqual({k: e[k] for k in sources.SOURCES[e['id']]}, sources.SOURCES[e['id']])
            self.assertTrue(e['fetched_at'] and e['bytes'] > 0 and len(e['sha256']) == 64)
        out = subprocess.run([sys.executable, '-c', NO_NET + 'import runpy, sys; sys.argv = ["x", "--verify"]; '
                              'runpy.run_path("scripts/fetch_sources.py", run_name="__main__")'],
                             cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(out.stdout.count('\nok ') + out.stdout.startswith('ok '), 3)

    def test_taxonomy_snapshot_is_the_pinned_file(self):
        self.assertEqual(sha(sources.OFF_TXT), '89402aa615dc7647b370f64d9199941302a74e557fa2ed11af7e5f93cd64313b')

    def test_a_changed_byte_fails_the_build(self):
        with tempfile.TemporaryDirectory() as d:
            lock = json.loads(sources.LOCK.read_text(encoding='utf-8'))
            lock['sources'][0]['sha256'] = '0' * 64
            fake = os.path.join(d, 'lock.json')
            json.dump(lock, open(fake, 'w', encoding='utf-8', newline='\n'))
            out = subprocess.run([sys.executable, '-c', 'import pathlib, sys; from whyform import sources, __main__ as m; '
                                  f'sources.LOCK = pathlib.Path({fake!r}); m.STORE = {os.path.join(d, "x.rl")!r}; m.build()'],
                                 cwd=ROOT, capture_output=True, text=True)
            self.assertNotEqual(out.returncode, 0)
            self.assertIn('source off', out.stderr)
            self.assertFalse(os.path.exists(os.path.join(d, 'x.rl')))


class Parse(unittest.TestCase):
    def test_parse_is_unchanged_on_the_full_file(self):
        got = hashlib.sha256(json.dumps(off.parse(sources.OFF_TXT)).encode()).hexdigest()
        self.assertEqual(got, '8633e8ac4b4fb8455576cf4b11730cc340cdc5ec467b880a37afe0d02bf6bcac')  # recorded earlier: parse() must not change

    def test_cited_lines_point_at_the_stating_lines(self):
        lines = sources.OFF_TXT.read_text(encoding='utf-8').split('\n')
        nodes, names = off.parse_cited(sources.OFF_TXT)
        n = nodes['en:almond']
        self.assertTrue(lines[n['line'] - 1].startswith('en: '))
        self.assertEqual(n['parent_lines'], [70099])  # < en:tree nut, checked by hand
        self.assertEqual(nodes['en:tree-nut']['prop_lines']['allergens'], 70066)
        self.assertEqual(names['en:almonds'], 'en:almond')


class Rebuild(unittest.TestCase):
    def test_two_offline_builds_give_the_committed_export(self):
        with tempfile.TemporaryDirectory() as d:
            shas, stores = [], []
            for k in (1, 2):
                rl, out = os.path.join(d, f'{k}.rl'), os.path.join(d, f'{k}.json')
                # the full store, every recall included, as rows: Relate's .rl bytes differ between two identical
                # builds (file layout), so the store is compared by content and the export by bytes
                code = NO_NET + ('import json; from whyform import __main__ as m, export; m.STORE = sys.argv[1]; m.build(); '
                                 'c = m.engine.connect(sys.argv[1]); export.write(c, sys.argv[2]); '
                                 'q = lambda x: [r for r in m.engine.q(c, x)]; '
                                 'open(sys.argv[2] + ".store", "w", encoding="utf-8", newline="\\n").write(json.dumps([q("MATCH (n) RETURN id(n) AS i, labels(n) AS l, '
                                 'properties(n) AS p ORDER BY i"), q("MATCH (a)-[r]->(b) RETURN id(r) AS i, type(r) AS t, a.id AS a, '
                                 'b.id AS b, properties(r) AS p ORDER BY i")], default=str))')
                r = subprocess.run([sys.executable, '-c', 'import sys\n' + code, rl, out], cwd=ROOT, capture_output=True,
                                   text=True, env={k: v for k, v in os.environ.items() if k != 'ANTHROPIC_API_KEY'})
                self.assertEqual(r.returncode, 0, r.stderr)
                shas.append(sha(out))
                stores.append(sha(out + '.store'))
        self.assertEqual(shas, [sha(GRAPH)] * 2)
        self.assertEqual(stores[0], stores[1])


class Citations(unittest.TestCase):
    """Every imported fact cites a source and a line, checked on the committed export with a reader written from
    eval/PREREG-builder.md H1 (the block starts at the cited line and ends before the next blank line)."""

    @classmethod
    def setUpClass(cls):
        g = json.loads(open(GRAPH, encoding='utf-8').read())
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
        listed = [r for r in json.loads(DERIVED.read_text(encoding='utf-8')) if r['has_list']]
        self.assertEqual(sorted(p['id'] for p in recalls), sorted(r['recall_number'] for r in listed))  # size guard: export only these
        self.assertLess(os.path.getsize(GRAPH), 2_900_000)  # raised from 2.6 MB for the section breakdown (about 0.5 MB)
        for p in recalls:
            self.assertEqual(set(p), set(sources.RECALL_PROPS))
            self.assertEqual(cited[f'Recall|{p["id"]}'], p['id'])
        self.assertEqual({b for t, a, b, p in self.rels if t == 'CITED_IN'}, {'Source|fda'})

    def test_provenance_nodes(self):
        src = {p['id']: p for l, p in self.nodes if l == ['Source']}
        self.assertEqual(set(src), {'off', 'fda', 'vt'})
        for e in sources.read_lock():
            self.assertEqual({k: src[e['id']][k] for k in sources.SOURCE_PROPS}, {k: e[k] for k in sources.SOURCE_PROPS})
        types = [t for t, *_ in self.rels]
        self.assertEqual((types.count('DECIDED'), types.count('OF'), types.count('IMPORTED')), (3, 3, 3))

    def test_new_types_come_after_the_old_ones(self):
        new, pack = {'Source', 'Recall', 'Genre', 'Palette', 'Component', 'Tell', 'Run', 'Approval'}, {'Pack', 'Fact', 'Claim'}  # then the claim pack step
        labels = [l[0] for l, _ in self.nodes]
        first, last = min(i for i, l in enumerate(labels) if l in new), labels.index('Pack')
        self.assertTrue(all(l in new for l in labels[first:last]) and all(l in pack | {'Component', 'ImageRole', 'Run'} for l in labels[last:]))  # last: the section breakdown, then runs with reference picks
        rtypes = [t for t, *_ in self.rels]
        first, last = rtypes.index('CITED_IN'), len(rtypes) - rtypes[::-1].index('IMPORTED')
        self.assertEqual(rtypes[first:last], sorted(rtypes[first:last], key=['CITED_IN', 'LISTS', 'UNDECLARED', 'FOR_GENRE', 'USES_COMPONENT',
                                                                             'SUGGESTS', 'DECIDED', 'OF', 'IMPORTED'].index))
        self.assertEqual(set(rtypes[last:]), {'DERIVES_FROM', 'FROM_SOURCE', 'USES', 'IN_PACK', 'HAS_ELEMENT', 'SHOWS', 'PICKED'})


class DerivedRecalls(unittest.TestCase):
    def test_derived_file_holds_no_free_text_fields(self):
        """Only the derived keys; a token kept as text maps to a taxonomy ingredient; any other is a list of WORDS."""
        rows = json.loads(DERIVED.read_text(encoding='utf-8'))
        nodes, names = off.parse_cited(sources.OFF_TXT)
        self.assertEqual(len(rows), 1574)
        for r in rows:
            self.assertEqual(list(r), list(sources.DERIVED_KEYS))
            self.assertEqual(r['has_list'] or not r['tokens'], True)
            for t in r['tokens']:
                if isinstance(t, str):
                    self.assertIn(names.get(off.norm('en', t)), nodes, t)
                else:
                    self.assertTrue(set(t) <= set(sources.WORDS), t)
            self.assertTrue({w for _, w in r['undeclared']} | set(r['nut_words']) <= set(sources.WORDS))

    @unittest.skipUnless(RECORDS.exists(), 'the verbatim openFDA records are not committed')
    def test_derived_file_is_derive_of_the_locked_verbatim_file(self):
        e = next(x for x in sources.read_lock() if x['id'] == 'fda')
        data = RECORDS.read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), e['sha256'])
        nodes, names = off.parse_cited(sources.OFF_TXT)
        self.assertEqual(sources.derive(json.loads(data), names, nodes), json.loads(DERIVED.read_text(encoding='utf-8')))


@unittest.skipUnless(RECORDS.exists(), 'the verbatim openFDA records are not committed')
class NoFreeText(unittest.TestCase):
    """No free text from FDA reaches either store or any MCP tool output: only allowed keys, and no string value that
    equals a reason, product description, firm, address or code text from the snapshot."""

    @classmethod
    def setUpClass(cls):
        from whyform import mcp
        cls.tmp = tempfile.mkdtemp()
        copy = os.path.join(cls.tmp, 'whyform.rl')
        __import__('shutil').copy(os.path.join(ROOT, 'whyform.rl'), copy)
        cls.server = mcp.Server(copy)
        cls.free = {str(r.get(k)).strip() for r in json.loads(RECORDS.read_text(encoding='utf-8'))
                    for k in ('reason_for_recall', 'product_description', 'recalling_firm', 'address_1', 'address_2',
                              'code_info', 'more_code_info', 'distribution_pattern', 'product_quantity')}
        cls.free = {x for x in cls.free if len(x) >= 8 and x != 'None'}  # short values such as '35' are not text
        cls.names = off.parse_cited(sources.OFF_TXT)[1]

    @classmethod
    def tearDownClass(cls):
        cls.server.conn.close()
        __import__('shutil').rmtree(cls.tmp, ignore_errors=True)

    def strings(self, x):
        if isinstance(x, str):
            yield x
        elif isinstance(x, dict):
            for v in x.values():
                yield from self.strings(v)
        elif isinstance(x, list):
            for v in x:
                yield from self.strings(v)

    def check(self, recalls, lists, undecl):
        self.assertTrue(recalls)
        for p in recalls:
            self.assertEqual(set(p), set(sources.RECALL_PROPS))
        words = {w for ws in sources.UNDECLARED.values() for w in ws}
        for p in lists:
            self.assertEqual(set(p), {'token', 'pos'})
            self.assertIn(off.norm('en', p['token']), self.names)  # an exact taxonomy name
        for p in undecl:
            self.assertEqual(set(p), {'text'})
            self.assertIn(p['text'], words)

    def test_the_store_through_the_mcp_cypher_tool(self):
        q = self.server.cypher
        self.check([r['p'] for r in q('MATCH (r:Recall) RETURN properties(r) AS p')],
                   [r['p'] for r in q('MATCH ()-[x:LISTS]->() RETURN properties(x) AS p')],
                   [r['p'] for r in q('MATCH ()-[x:UNDECLARED]->() RETURN properties(x) AS p')])
        everything = q('MATCH (n) RETURN properties(n) AS p') + q('MATCH ()-[x]->() RETURN properties(x) AS p')
        self.assertFalse(set(self.strings(everything)) & self.free)

    def test_every_other_mcp_tool_output(self):
        out = [self.server.grow('daybreak-bar-us'), self.server.plan_page('daybreak-bar-us', 'allergy-parent'),
               self.server.why('daybreak-bar-us', 'hero.badges')]
        self.assertFalse(set(self.strings(out)) & self.free)

    def test_the_browser_export(self):
        g = json.loads(open(GRAPH, encoding='utf-8').read())
        self.check([p for l, p in g['nodes'] if l == ['Recall']], [p for t, _, _, p in g['rels'] if t == 'LISTS'],
                   [p for t, _, _, p in g['rels'] if t == 'UNDECLARED'])
        self.assertFalse(set(self.strings(g)) & self.free)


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

    def test_tokens_map_by_exact_name_only(self):
        nodes, names = off.parse_cited(os.path.join(ROOT, 'tests', 'fixtures', 'ingredients-min.txt'))
        rec = [{'recall_number': 'F-1', 'event_id': '1', 'classification': 'Class II', 'report_date': '20240101',
                'reason_for_recall': 'Undeclared milk', 'recalling_firm': 'X', 'product_description': 'Ingredients: Ghee, gheee'}]
        derived = sources.derive(rec, names, nodes)
        self.assertEqual(derived[0]['tokens'], ['ghee', []])  # the unmapped token keeps no text
        recalls, lists, undecl = sources.recall_rows(derived, names, nodes)
        self.assertEqual(lists, [{'r': 'F-1', 'i': 'en:ghee', 'token': 'ghee', 'pos': 1}])
        self.assertEqual(undecl, [{'r': 'F-1', 'a': 'en:milk', 'text': 'milk'}])
        self.assertEqual(set(recalls[0]), set(sources.RECALL_PROPS))


if __name__ == '__main__':
    unittest.main()
