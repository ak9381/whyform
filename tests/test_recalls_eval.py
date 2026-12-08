"""The FDA recall replay (eval/run_recalls.py, eval/PREREG-recalls.md): its published numbers, and no firm name anywhere."""
import json, os, re, sys, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sys.path.insert(0, os.path.join(ROOT, 'eval'))
import run_recalls  # noqa: E402

ORDER = ['1_imported', '2_named', '3_with_list', '5_list_bearing', '6_mapped', '7_walk']
# Plain phrases in our own text that also occur, whole, in some FDA record. Not a record's wording, so allowed.
COMMON = {'peanuts and sesame', 'product name', 'undeclared allergens', 'undeclared milk', 'and tree nuts', 'on the label',
          'not on the label', 'contains nuts'}
VERBATIM = os.path.join(ROOT, 'data', 'sources', 'openfda-food-enforcement', 'records.json')  # gitignored
NEEDS_VERBATIM = unittest.skipUnless(os.path.exists(VERBATIM), 'the verbatim openFDA records are not committed; '
                                     'python scripts/fetch_sources.py --fda fetches them')
SUFFIX = re.compile(r'[\s,.]+(inc|llc|ltd|corp|corporation|co|company|nv|l\.l\.c)\.?$', re.I)


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as fh:
        return fh.read()


class RecallReplay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.res = json.loads(read('results', 'recalls.json'))

    def test_rerun_is_identical(self):
        self.assertEqual(json.loads(json.dumps(run_recalls.replay(), sort_keys=True)), self.res)

    def test_funnel_rows_never_grow(self):
        for key, f in self.res['funnels'].items():
            for unit in ('records', 'events'):
                for a, b in zip(ORDER, ORDER[1:]):
                    self.assertLessEqual(f[b][unit], f[a][unit], f'{key} {b} {unit}')
                self.assertLessEqual(f['8_one_hop'][unit], f['5_list_bearing'][unit])
                self.assertLessEqual(f['4_guard'][unit], f['3_with_list'][unit])
            n = f['5_list_bearing']['records']
            self.assertEqual(f['3_with_list']['records'], n + f['4_guard']['records'])
            if '9a_source_unmapped' in f:
                self.assertEqual(f['9a_source_unmapped']['records'] + f['9b_no_source_mapped']['records'] + f['7_walk']['records'], n)

    def test_pass_rule(self):
        p, f = self.res['pass_rule'], self.res['funnels']['milk']
        self.assertEqual((p['n'], p['walk'], p['one_hop']),
                         (f['5_list_bearing']['records'], f['7_walk']['records'], f['8_one_hop']['records']))
        want = ('inconclusive, n too small' if p['n'] < 20 else
                'pass' if p['walk'] >= 0.4 * p['n'] and p['one_hop'] < 0.1 * p['n'] else 'fail')
        self.assertEqual(p['result'], want)

    def test_every_derived_milk_record_has_a_hand_read_and_every_miss_is_listed(self):
        milk = self.res['records']['milk']
        derived = {r['recall_number'] for r in milk if r['walk'] and not r['guard']}
        self.assertEqual(derived, set(run_recalls.HAND_READ))
        md = read('results', 'RECALLS.md')
        miss = [r['recall_number'] for r in milk if not r['walk'] and not r['guard']]
        self.assertEqual(len(miss), self.res['funnels']['milk']['5_list_bearing']['records'] - len(derived))
        for n in miss:
            self.assertIn(f'| {n} |', md.split('## Miss list')[1].split('##')[0])

    def test_readme_quotes_the_result(self):
        p, f, ex = self.res['pass_rule'], self.res['funnels']['milk'], self.res['example']
        doc = read('results', 'EVALS.md')  # the README keeps the headline; the funnel lives in results/EVALS.md
        sec = doc[doc.index('### 3. FDA recall replay'):doc.index('### 4. Builder harness')]
        for row in ('1_imported', '2_named', '3_with_list', '5_list_bearing', '7_walk', '8_one_hop'):
            self.assertIn(f"{f[row]['records']:,} records ({f[row]['events']:,} events)", sec, row)
        self.assertIn(f"Pass rule: **{p['result']}**", sec)
        self.assertIn(f"{len([r for r in self.res['records']['milk'] if not r['walk'] and not r['guard']])} misses", sec)
        self.assertIn(ex['recall_number'], sec)
        butter = sum(r.get('token') == 'butter' for r in self.res['records']['milk'] if r['walk'] and not r['guard'])
        self.assertIn(f"{butter} of the {p['walk']} walk paths go through butter", sec)
        self.assertEqual([self.res['funnels'][k]['7_walk']['records'] for k in ('wheat', 'egg', 'tree_nuts')], [0, 0, 0])
        self.assertIn('the walk derives none of them in the records that count', sec)
        self.assertIn(' -> '.join(ex['path']) + ' -> carries en:milk', doc)

    def test_studio_panel_holds_only_the_example(self):
        panel, ex = json.loads(read('docs', 'data', 'recall.json')), self.res['example']
        self.assertEqual(panel, {k: ex[k] for k in panel})
        self.assertEqual(set(panel), {'recall_number', 'classification', 'report_date', 'mapped_tokens', 'one_hop_found', 'path'})

    def published(self):
        """Every public text file this task touches: the README, the replay's outputs and everything under docs/."""
        texts = {'README.md': read('README.md'), 'results/RECALLS.md': read('results', 'RECALLS.md'),
                 'results/recalls.json': read('results', 'recalls.json'),
                 'derived.json': read('data', 'sources', 'openfda-food-enforcement', 'derived.json')}
        for d, _, files in os.walk(os.path.join(ROOT, 'docs')):
            for name in files:
                if name.endswith(('.html', '.js', '.json', '.css', '.txt', '.md')) and 'vendor' not in d:
                    rel = os.path.relpath(os.path.join(d, name), ROOT)
                    texts[rel] = read(rel)
        return {k: ' '.join(v.lower().split()) for k, v in texts.items()}

    @NEEDS_VERBATIM
    def test_no_firm_name_is_published(self):
        records = json.loads(read('data', 'sources', 'openfda-food-enforcement', 'records.json'))
        firms = set()
        for r in records:
            f = ' '.join(r['recalling_firm'].split())
            core = SUFFIX.sub('', f).lower()
            firms |= {f.lower()} | ({core} if ' ' in core else set())  # a one-word core ('target') is a common word
        firms = {f for f in firms if len(f) >= 6}
        # The one known overlap: an Open Food Facts product name in catalogue.json (shown by code, not from any recall
        # record) carries a brand that is also an FDA recalling firm. Only that exact name in that file is allowed.
        allowed = {('docs/data/catalogue.json', "bobo's")}
        for path, low in self.published().items():
            hits = sorted(f for f in firms if f in low and re.search(rf'(?<!\w){re.escape(f)}(?!\w)', low)
                          and (path, f) not in allowed)
            self.assertEqual(hits, [], path)

    @NEEDS_VERBATIM
    def test_no_fda_free_text_is_published(self):
        """No piece of any reason_for_recall or product_description of 12 or more characters appears in public text.

        A sliding 12-character window matches plain English everywhere ("the product "), so each FDA text is cut at
        punctuation into pieces, case and spacing ignored. A piece is allowed only when it is not FDA's own wording:
        an exact taxonomy name or text of the Open Food Facts taxonomy or bars, or one of COMMON, our own plain phrases."""
        from whyform import off, sources
        _, names = off.parse_cited(sources.OFF_TXT)
        flat = lambda t: ' '.join(t.lower().split())
        off_text = flat(sources.OFF_TXT.read_text(encoding='utf-8')) + ' ' + flat(read('data', 'catalogue', 'bars.json'))
        records = json.loads(read('data', 'sources', 'openfda-food-enforcement', 'records.json'))
        pieces = set()
        for r in records:
            for k in ('reason_for_recall', 'product_description'):
                for f in re.split(r'[.,;:()\[\]"*]', flat(r.get(k) or '')):
                    f = f.strip()
                    if len(f) >= 12 and f not in COMMON and off.norm('en', f) not in names and f not in off_text:
                        pieces.add(f)
        for path, low in self.published().items():
            hits = sorted(f for f in pieces if f in low and re.search(rf'(?<!\w){re.escape(f)}(?!\w)', low))
            self.assertEqual(hits, [], path)

    def test_no_prevent_word(self):
        for t in (read('results', 'RECALLS.md'), read('README.md'), read('docs', 'js', 'views.js')):
            self.assertNotRegex(t.lower(), r'\bprevent(s|ed)?\b|caught the recall')
        for t in (read('results', 'RECALLS.md'), read('docs', 'js', 'views.js')):  # the README quotes a reader's worry
            self.assertNotRegex(t.lower(), r'\bsafe\b')


if __name__ == '__main__':
    unittest.main()
