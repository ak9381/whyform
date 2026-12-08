"""Every result number that README.md and docs/index.html quote must match the committed json in results/,
in context (the table row or the sentence it sits in). Timings are checked against the committed files.
The landing keeps three numbers (the real-bar miss rates); the tables and the rest live in the README."""
import json, os, re, unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
README, LANDING = 'README.md', os.path.join('docs', 'index.html')


def read(*p):
    with open(os.path.join(ROOT, *p)) as fh:
        return fh.read()


def res(name):
    return json.loads(read('results', name))


def n(v):
    return f'{v:,}'


def pct(x):
    return f'{100 * x:.1f}%'


def row_re(doc, label, cells):
    if doc == README:  # markdown row, cells may be bold
        return r'\|\s*\**' + re.escape(label) + r'\**\s*\|' + ''.join(r'\s*\**' + re.escape(c) + r'\**\s*\|' for c in cells)
    return re.escape(f'<td>{label}</td>' + ''.join(f'<td>{c}</td>' for c in cells))


HELD_LABELS = {
    README: {'find_replace': 'Find and replace', 'one_hop': 'One-hop lookup', 'regenerate_all': 'Regenerate everything',
             'recompute_flat': 'Recompute every fact, then diff (flat script)', 'graph': 'Whyform on Relate'},
}
PIRG = 'https://pirg.org/illinois/edfund/resources/food-for-thought-2025/'  # page read 8 Dec 2026 by the controller
SHARMA = 'https://doi.org/10.1016/j.jfp.2023.100069'  # abstract read 8 Dec 2026 (Europe PMC, PMID 36940660)
CAT_LABELS = {'a_trigger': '(a) Per-product trigger', 'b_one_hop': '(b) One-hop index',
              'c_flat': '(c) Full flat recompute', 'graph': 'Whyform on Relate'}


class Docs(unittest.TestCase):
    def setUp(self):
        self.docs = {README: read(README), LANDING: read(LANDING)}
        self.held = res('eval-heldout.json')
        self.cat = res('catalogue.json')
        self.big = self.cat['sizes'][str(self.cat['n_products'])]
        self.wasm = res('catalogue-browser.json')

    def has(self, doc, pattern, what):
        self.assertTrue(re.search(pattern, self.docs[doc]), f'{doc} does not quote the {what} from results/: {pattern}')

    def test_heldout_table_rows(self):
        t = self.held['totals']
        for doc, labels in HELD_LABELS.items():
            for m, label in labels.items():
                self.has(doc, row_re(doc, label, [n(t[m]['M1']), n(t[m]['M2']), n(t[m]['M3'])]), f'held-out row {label}')
            self.has(doc, rf"n = {n(self.held['counts']['edits'])} edits.*{self.held['date']}", 'held-out n and date')

    def test_heldout_recompute_share(self):
        t = self.held['totals']
        share = pct(t['graph']['M3'] / t['recompute_flat']['M3'])
        for doc in (README,):
            self.has(doc, re.escape(f'about a quarter as much ({share})'), 'graph share of the flat recompute')

    def test_catalogue_table_rows(self):
        for doc in (README,):
            for m, label in CAT_LABELS.items():
                self.has(doc, row_re(doc, label, [n(self.big[m]['wrong_lines']), n(self.big[m]['recomputed'])]), f'catalogue row {label}')
            self.has(doc, rf"n = {self.wasm['n_changes']} changes.*{self.cat['date']}", 'catalogue n and date')

    def test_catalogue_sentences(self):
        b = self.big
        share = pct(b['graph']['recomputed'] / b['c_flat']['recomputed'])
        p95 = f"at p95 ({b['graph']['p95_ms']} ms against {b['c_flat']['p95_ms']} ms per change)"
        wasm = f"p50 is {self.wasm['p50_ms']} ms per change (n = {self.wasm['n_changes']} changes, {n(self.wasm['n_products'])} products"
        for doc in (README,):
            self.has(doc, re.escape(f'recomputes {share} of the products'), 'recompute share')
            self.has(doc, re.escape(p95), 'Python p95')
            if self.cat.get('timing_note'):
                self.has(doc, re.escape(p95 + '. ' + self.cat['timing_note']), 'timing provenance')
            self.has(doc, re.escape(wasm), 'WASM p50')
        lead = (f"On {self.wasm['n_changes']} changes to {n(self.cat['n_products'])} real bars, ")
        self.has(README, re.escape(lead + f"Whyform recomputes {share} of the products a full flat recompute does "
                                   f"({n(b['graph']['recomputed'])} of {n(b['c_flat']['recomputed'])}, run {self.cat['date']})"), 'README lead share')
        m = self.cat['miss_rate']
        self.has(README, re.escape(f"misses {n(m['missed_one_hop'])} of {n(m['declared'])} declared allergens "
                                   f"({pct(m['one_hop'])}, n = {m['products']} products); the taxonomy walk misses "
                                   f"{n(m['missed_walk'])} ({pct(m['walk'])})"), 'miss rate')
        self.has(README, re.escape(f"{self.cat['ties']['n']} ingredient and property pairs have equal-depth ancestors"), 'ties')
        self.has(README, re.escape(f"`results/catalogue-browser.json`, {self.wasm['date']}"), 'WASM date')

    def test_why_this_matters(self):
        m = self.cat['miss_rate']
        quote = (f"On {m['products']} real Open Food Facts bars, an ingredient-only lookup misses {n(m['missed_one_hop'])} of "
                 f"{n(m['declared'])} allergens the bars declare ({pct(m['one_hop'])}); walking the taxonomy misses "
                 f"{n(m['missed_walk'])} ({pct(m['walk'])})")
        for doc in (README,):
            self.has(doc, re.escape(quote), 'why-this-matters miss rate')
            self.has(doc, r'71\.1% of the recalls with a known root cause \(914 of 1,286\)[^\n]{0,200}37\.5%[^\n]{0,200}' + re.escape(SHARMA),
                     'Sharma et al. figures next to their source')
            self.has(doc, re.escape("In U.S. PIRG Education Fund's count of 2024 US food recall announcements, undeclared allergens "
                                    'or ingredients were the top cause: 101 of 296 (34%)') + r'[^\n]{0,80}' + re.escape(PIRG), 'PIRG count, scoped, next to its source')
            self.assertNotIn('single biggest', self.docs[doc])
            self.has(doc, re.escape('a draft for a person, never a label or a safety check'), 'draft disclaimer')

    def test_miss_causes(self):
        mc, m = res('miss-causes.json'), self.cat['miss_rate']
        self.assertEqual(sum(mc['counts'].values()), mc['missed_walk'])
        self.assertEqual((mc['missed_walk'], mc['declared']), (m['missed_walk'], m['declared']))
        k = mc['counts']
        self.has(README, re.escape(f"{n(k['dropped_ids'])} come from listed ids that are not in the taxonomy, "
                                   f"{n(k['taxonomy_gap'])} from taxonomy gaps, and {n(k['no_carrier'])} from declared tags "
                                   'with no source in the taxonomy'), 'miss causes')
        self.has(README, re.escape(f"Why the walk misses those {n(mc['missed_walk'])}"), 'miss causes total')

    def test_c3_cause_naming(self):
        c3 = self.cat['c3']
        total, sc, sh = c3['changed_lines'], c3['scored'], c3['share']
        self.has(README, re.escape(f"{c3['batches']} batches of 5 consecutive changes"), 'C3 batches')
        self.has(README, re.escape(f"n = {n(total)} lines are rewritten across the {n(self.cat['n_products'])} products"), 'C3 n')
        head = (f"the graph names the correct cause for {pct(sh['graph'])} of rewritten lines ({n(sc['graph'])} of {n(total)}, "
                f"n = {c3['batches']} batches, {self.cat['date']}); the one-hop index {pct(sh['b_one_hop'])}; "
                f"the full flat recompute {pct(sh['c_flat'])}.")
        cost = c3['recomputed_per_batch']
        fpc = (f"names the correct cause for {pct(sh['flat_per_change'])} ({n(sc['flat_per_change'])} of {n(total)}), more than "
               f"the graph, at {n(cost['flat_per_change']).removesuffix('.0')} "
               f"products recomputed per batch against the graph's {cost['graph']}.")
        self.assertGreater(sh['flat_per_change'], sh['graph'])  # if this flips, the wording "more than the graph" must change
        for doc in (README,):
            self.has(doc, re.escape(head), 'C3 headline')
            self.has(doc, re.escape(fpc), 'C3 flat per change')

    def test_barley_malt_syrup_limit(self):
        bars = json.loads(read('data', 'catalogue', 'bars.json'))['products']
        flat = lambda r: [x for i in r for x in ([i] if isinstance(i, str) else i.get('contains', []))]
        k = sum('en:barley-malt-syrup' in flat(b['recipe']) for b in bars)
        self.has(README, re.escape(f"{k} of the {n(len(bars))} bars list it."), 'barley malt syrup count')

    def test_drag_timing(self):
        d = res('design-browser.json')
        self.has(README, re.escape(f"{d['p50_ms']} ms at p50 and {d['p95_ms']} ms at p95 in Relate WebAssembly "
                                   f"(Node 22, n = {d['n']} positions"), 'drag p50 and p95')
        self.has(README, re.escape(f"`results/design-browser.json`, {d['date']}"), 'drag date')

    def test_landing_numbers(self):
        m = self.cat['miss_rate']
        self.has(LANDING, re.escape(f'<p class="n red">{pct(m["one_hop"])}</p><p>of declared allergens missed by a one-hop lookup</p>'
                                    f'<p class="nn">{n(m["missed_one_hop"])} of {n(m["declared"])}, {m["products"]} real bars</p>'), 'one-hop miss rate')
        self.has(LANDING, re.escape(f'<p class="n teal">{pct(m["walk"])}</p><p>missed by the graph walk</p>'
                                    f'<p class="nn">{n(m["missed_walk"])} of {n(m["declared"])}</p>'), 'walk miss rate')
        # the PIRG tile carries the same count as the README sentence that cites it
        pirg = re.search(r'top cause: (\d+) of (\d+) \((\d+)%\)', self.docs[README]).groups()
        self.has(LANDING, re.escape(f'<p class="n plum">{pirg[2]}%</p><p>of US recall announcements in 2024 were undeclared allergens or ingredients</p>'
                                    f'<p class="nn">{pirg[0]} of {pirg[1]}, <a href="{PIRG}">U.S. PIRG Education Fund</a></p>'), 'PIRG tile')
        self.assertEqual(pirg, ('101', '296', '34'))
        self.has(LANDING, re.escape('Drafts for a person, not a label or a safety check.'), 'draft label')
        self.has(LANDING, re.escape('Sample numbers, fictional brand'), 'sample label')

    def test_node_and_relationship_count(self):
        g = json.loads(read('docs', 'data', 'graph.json'))
        self.has(README, re.escape(f"{n(len(g['nodes']))} nodes, {n(len(g['rels']))} relationships"), 'node and relationship count')

    def test_recall_and_store_numbers(self):
        import shutil, tempfile
        from whyform import engine
        g = json.loads(read('docs', 'data', 'graph.json'))
        records = json.loads(read('data', 'sources', 'openfda-food-enforcement', 'records.json'))
        with tempfile.TemporaryDirectory() as d:  # Relate rewrites a store file on open: query a copy
            shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(d, 'w.rl'))
            store = engine.q(engine.connect(os.path.join(d, 'w.rl')), 'MATCH (x) RETURN count(x) AS n')[0]['n']
        self.has(README, re.escape(f"1,574 `Recall` in `whyform.rl` ({n(store)} nodes in all)"), 'store recall and node count')
        self.assertEqual(len(records), 1574)
        self.has(README, re.escape(f"keeps the {sum(l == ['Recall'] for l, _ in g['nodes'])} with a printed list"), 'exported recalls')
        self.has(README, re.escape(f"`docs/data/graph.json` is {n(os.path.getsize(os.path.join(ROOT, 'docs', 'data', 'graph.json')))} bytes"),
                 'export size')

    def test_readme_order_and_two_result_tables(self):
        doc = self.docs[README]
        self.assertTrue(doc.splitlines()[4].startswith('**The problem, in 10 seconds.**'))
        heads = ['## Review in 60 seconds', '## How the domain graph was built', '## Why this is more than a lookup',
                 '## Results', '## Try it on your own product', '## Limits', '## Prior work, tools and AI use']
        self.assertEqual([doc.index(h) for h in heads], sorted(doc.index(h) for h in heads))
        self.assertLess(doc.index('Bar 00102469 declares milk'), doc.index('## Results'))
        self.assertNotIn('Second feature', doc)
        results = doc[doc.index('## Results'):doc.index('## Where the data lives')]
        self.assertEqual(sum(1 for line in results.splitlines() if re.match(r'\|[-|]+\|$', line)), 2)

    def test_schema_counts_table(self):
        import collections
        g = json.loads(read('docs', 'data', 'graph.json'))
        labels = collections.Counter(l for ls, _ in g['nodes'] for l in ls)
        types = collections.Counter(r[0] for r in g['rels'])
        doc = self.docs[README]
        table = doc[doc.index('| Node label | Count |'):doc.index('**What the graph models:**')]
        got_l, got_t = {}, {}
        for line in table.splitlines()[2:]:
            cells = [c.strip().strip('`') for c in line.strip().strip('|').split('|')]
            if cells[0]:
                got_l[cells[0]] = int(cells[1].replace(',', ''))
            if len(cells) > 2 and cells[2]:
                got_t[cells[2]] = int(cells[3].replace(',', ''))
        self.assertEqual(got_l, dict(labels))
        self.assertEqual(got_t, dict(types))

    def test_taxonomy_depth(self):
        d = res('taxonomy-depth.json')
        a, v = d['allergens'], d['vegan']
        quote = (f"{n(a['ancestor_only'])} of {n(a['total'])} allergen facts ({pct(a['share'])}) and "
                 f"{n(v['ancestor_only'])} of {n(v['total'])} not-vegan facts ({pct(v['share'])})")
        for doc in (README,):
            self.has(doc, re.escape(quote), 'taxonomy depth')

    @unittest.skipUnless(os.path.exists(os.path.join(ROOT, 'data', 'sources', 'off-ingredients', 'ingredients.txt')),
                         'needs data/sources/off-ingredients/ingredients.txt to recompute the taxonomy depth')
    def test_taxonomy_depth_json_matches_the_taxonomy(self):
        import sys
        sys.path.insert(0, os.path.join(ROOT, 'scripts'))
        import taxonomy_depth
        from whyform.off import parse
        nodes = parse(os.path.join(ROOT, 'data', 'sources', 'off-ingredients', 'ingredients.txt'))
        d = res('taxonomy-depth.json')
        for key, want in (('allergens', None), ('vegan', 'no')):
            hits = [taxonomy_depth.nearest(nodes, i, key) for i in nodes]
            hits = [h for h in hits if h[0] and (want is None or h[0] == want)]
            self.assertEqual((sum(h[1] == 'ancestor' for h in hits), len(hits)), (d[key]['ancestor_only'], d[key]['total']), key)


class Builder(unittest.TestCase):
    """results/BUILDER.md is made from results/builder.json, and the README quotes it."""

    def setUp(self):
        import sys
        sys.path.insert(0, os.path.join(ROOT, 'eval'))
        import run_builder
        self.rb, self.o, self.md = run_builder, res('builder.json'), read('results', 'BUILDER.md')

    def test_the_md_is_the_json(self):
        self.assertEqual(self.md, self.rb.report(self.o))

    def test_plain_words_and_an_honest_first_line(self):
        self.assertNotRegex(self.md, '[\u2013\u2014]')
        self.assertNotIn('learn', self.md.lower())
        real = self.o['runs']['real_run']
        owner = real['kind'] == 'real' and real['status'] == 'complete'
        self.assertEqual(self.md.startswith('Built by the Whyform builder. Planned by Claude. Approved by the owner.'), owner)
        if not owner:  # never claim a real run, an approval or a model call that did not happen
            self.assertFalse(os.path.exists(os.path.join(ROOT, 'runs', 'food-001', 'check.json')))
            self.assertIn("food-001, is not committed yet", self.md.splitlines()[0])
            self.assertTrue(all(r['kind'] == 'fixture' for r in self.o['runs']['scored']))

    def test_n_and_date_in_every_result(self):
        o = self.o
        self.assertEqual(o['date'], self.rb.DATE)
        self.assertIn(f"n = {n(o['h1']['preregistered']['checked'])} facts, {o['date']}", self.md)
        self.assertIn(f"n = 12 faults, {o['date']}", self.md)
        for part in ('same_faults_after_rewrite', 'blind_retest'):
            self.assertEqual(len(o['h3'][part]['faults']), 12)
            self.assertEqual(o['h3'][part]['caught'], sum(f['caught'] for f in o['h3'][part]['faults']))
        self.assertTrue(o['h3']['control']['check_passed'])

    def test_readme_quotes_the_builder_numbers(self):
        o, doc = self.o, read(README)
        p, s, h3 = o['h1']['preregistered'], o['h1']['synonym_reading'], o['h3']
        self.assertIn(f"### 4. Builder harness (fixture runs, run {o['date']})", doc)
        self.assertIn(f"Citation precision as preregistered: **{'pass' if p['passed'] else 'fail'}**, {n(p['confirmed'])} of "
                      f"{n(p['checked'])} imported facts in `whyform.rl` confirmed ({100 * p['precision']:.2f}%), because "
                      f"{len(p['misses'])} `IS_A` edges", doc)
        self.assertIn(f"(dated note), {n(s['confirmed'])} of {n(s['checked'])};", doc)
        self.assertIn(f"the check as first built caught {h3['first_build']['caught']} of 12. A revised check caught "
                      f"{h3['blind_retest']['caught']} of 12 in a blind retest", doc)
        self.assertIn(f"(and {h3['same_faults_after_rewrite']['caught']} of 12 on the first faults after the rewrite", doc)
        self.assertTrue(self.md.splitlines()[2].startswith(
            f"H1 citation precision, as preregistered: {'PASS' if p['passed'] else 'FAIL'}, {n(p['confirmed'])} of"))
        self.assertEqual(self.md.splitlines()[4], f"H3 seeded faults: {h3['first_build']['caught']} of 12 caught by the "
                         'check as first built.')
        self.assertTrue(o['h4']['passed'])
        self.assertIn(f"Spent on model calls so far: {o['c1']['total_usd']:.2f} dollars.", doc)

    def test_no_owner_wording_before_the_real_run(self):
        real = self.o['runs']['real_run']
        owner = real['kind'] == 'real' and real['status'] == 'complete'
        doc = read(README)
        self.assertIn('<!-- FOOD-001 START', doc)
        self.assertIn('<!-- FOOD-001 END -->', doc)
        landing, agent = read(LANDING), 'An agent plans the data. You approve. Every fact keeps its source.'
        self.assertIn('<!-- FOOD-001:', landing)
        run = os.path.join(ROOT, 'runs', 'food-001')
        claude_run = False
        if os.path.exists(os.path.join(run, 'run.json')):
            r, p = json.loads(read(run, 'run.json')), json.loads(read(run, 'plan.json'))
            claude_run = (r.get('status') == 'complete' and not r.get('scripted') and not r.get('fixture')
                          and p.get('proposed_by') == 'claude')
        if not claude_run:  # the landing's agent wording waits for a real, owner-approved Claude run
            self.assertNotIn(f'<span>{agent}</span>', landing)
            self.assertIn('<span>The builder loads only the sources you approve. Every fact keeps its source.</span>', landing)
        if not owner:  # the marked paragraph is switched only once food-001 is committed
            for name in (README, 'DEVPOST.md'):
                text = read(name)
                self.assertNotIn('Planned by Claude. Approved by the owner.', text.replace('"Built by the Whyform builder. '
                                 'Planned by Claude. Approved by the owner.', ''), name)
                self.assertIn('not committed yet', text, name)


STORY = ('README.md', 'DEVPOST.md', 'VIDEO.md')
BANNED = r'\bprevent(s|ed)?\b|keeps learning|\branks\b|autonomous|single biggest|conversion|revenue|more traffic|guarantee'


class Story(unittest.TestCase):
    """README, DEVPOST and the video script tell one story with the same numbers and the same honesty rules."""

    def test_banned_words_and_dashes(self):
        for name in STORY:
            text = read(name)
            self.assertNotRegex(text, '[\u2013\u2014]', name)
            self.assertNotRegex(text.lower(), BANNED, name)
            for line in text.splitlines():  # Neo4j only on the hackathon entry line and the third-party line
                if 'Neo4j' in line:
                    self.assertTrue('Relate by Neo4j Hackathon entry' in line or 'Apache-2.0, Neo4j)' in line, line)
            # "safe" only inside "safety check"
            self.assertEqual(re.findall(r'\bsafe\w*', text.lower()), ['safety'] * len(re.findall(r'\bsafe\w*', text.lower())), name)
            if name != 'VIDEO.md':
                self.assertIn('not affiliated with neo4j', text.lower(), name)

    def test_every_number_comes_from_the_readme_or_results(self):
        """Each number in DEVPOST.md and VIDEO.md appears in README.md or a results file."""
        pool = read(README) + ''.join(read('results', f) for f in os.listdir(os.path.join(ROOT, 'results')))
        own = {'110', '1440', '900', '260', '1.5', '2', '1', '4', '3', '5'}  # video length, screen size, word cap, seconds, list and step numbers
        for name in ('DEVPOST.md', 'VIDEO.md'):
            text = re.sub(r'\b\d:\d\d\b|Spoken words: .*', '', read(name))  # time codes; the word count is checked below
            text = re.sub(r'https?://\S+|github\.com/\S+|`[^`]*`', '', text)
            missing = sorted({num.rstrip('.,') for num in re.findall(r'(?<![\w.])\d[\d,.]*\d%?|(?<![\w.])\d%?', text)}
                             - own - {'2024', '2026', '9'})
            self.assertEqual([x for x in missing if x not in pool], [], name)

    def test_video_numbers_and_length(self):
        v, rec, d = read('VIDEO.md'), res('recalls.json')['pass_rule'], res('design-browser.json')
        self.assertIn(f"Walk {rec['walk']} of {rec['n']} records, one hop {rec['one_hop']}.", v)
        words = {20: 'twenty', 40: 'forty', 0: 'none'}
        self.assertIn(f"On {words[rec['n']]} FDA recall records that print their ingredients, the walk derives the "
                      f"undeclared milk in {words[rec['walk']]}. One hop, in {words[rec['one_hop']]}.", v)
        self.assertIn(f"{d['p50_ms']} ms at p50, Relate WebAssembly, n = {d['n']} positions.", v)
        self.assertIn('pea protein to whey', v)
        rows = [l.split('|')[3] for l in v.splitlines() if re.match(r'\| [01]:\d\d to', l)]
        count = {}
        for ver in ('A', 'B'):
            total = 0
            for sp in rows:
                if 'Version A' in sp:
                    sp = sp.split('Version B:')[0] if ver == 'A' else sp.split('Version B:')[1]
                total += sum(len(q.split()) for q in re.findall(r'"([^"]+)"', sp))
            count[ver] = total
        self.assertIn(f"Spoken words: {count['A']} with version A, {count['B']} with version B", v)
        self.assertLess(max(count.values()), 260)
        self.assertTrue(v.rstrip().count('whyform.pages.dev') >= 2)
        last = rows[-1]
        self.assertIn('Vibe marketing, with receipts.', last)


if __name__ == '__main__':
    unittest.main()


class Sweep5(unittest.TestCase):
    """QA sweep 5: the docs say what the page shows. The whey switch drops the diet answer to the bottom (the allergy
    answer was already first), and the Graph step shows the committed build's sources under the fallback chip."""

    def test_diet_answer_drops_to_the_bottom(self):
        from whyform import engine
        from tests.test_engine import fresh
        c, us = fresh(), 'daybreak-bar-us'
        order = lambda: [s['concern'] for s in engine.page_plan(c, us, 'allergy-parent')]
        before = order()
        engine.edit(c, us, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        after = order()
        self.assertEqual((before[0], before[1], after[0], after[-1]), ('allergy', 'diet', 'allergy', 'diet'))
        for f in (README, 'DEVPOST.md', 'VIDEO.md'):
            t = read(f)
            self.assertNotIn('moves to the top', t, f)
            self.assertIn('the diet answer drops to the bottom', t, f)
        self.assertEqual(read(README).lower().count('the diet answer drops to the bottom'), 2)  # story step 4, 60-second step 2
        self.assertEqual(read('VIDEO.md').count('the diet answer drops to the bottom'), 2)  # scene 6 shot and spoken

    def test_graph_step_words_match_the_page(self):
        js = read('docs', 'js', 'sources.js')
        title = re.search(r"BUILT_TITLE = '([^']+)'", js).group(1)
        chip = re.search(r"FALLBACK = '([^']+)'", js).group(1)
        self.assertEqual(read('data', 'sources.lock.json').count('"id"'), 3)
        step5 = next(l for l in read(README).splitlines() if l.startswith('5. Press **Graph**'))
        for s in (f'"{title}"', f'"{chip}"', 'the 3 sources', '"Pinned in the committed lock file"'):
            self.assertIn(s, step5)
        self.assertIn('Pinned in the committed lock file', js)
        scene = next(l for l in read('VIDEO.md').splitlines() if l.startswith('| 0:22 to 0:38'))
        b = scene.split('Version B:')[1]
        for s in (f'"{title}"', f'"{chip}', '"Pinned in the committed lock file"'):
            self.assertIn(s, b)
        self.assertNotIn('test script', b)

    def test_step_3_names_a_real_control(self):
        doc = read(README)
        step3 = next(l for l in doc[doc.index('## Review in 60 seconds'):].splitlines() if l.startswith('3. '))
        self.assertIn('**Why**', step3)  # the list of rewritten lines is open behind Why
        self.assertIn('<div class="why-list" id="whyList" role="group" aria-label="Lines that changed">', read('docs', 'js', 'views.js'))
        step4 = next(l for l in doc[doc.index('## Review in 60 seconds'):].splitlines() if l.startswith('4. '))
        self.assertIn('**More**', step4)
        self.assertIn('>More</button>', read('docs', 'studio.html'))
