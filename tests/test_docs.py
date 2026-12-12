"""Every result number that README.md and docs/index.html quote must match the committed json in results/,
in context (the table row or the sentence it sits in). Timings are checked against the committed files.
The landing keeps three numbers (the real-bar miss rates); the tables and the rest live in the README."""
import datetime
import json, os, re, unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
README, LANDING = 'README.md', os.path.join('docs', 'index.html')
# the README keeps the headlines; the full tables, dated notes and reference parts live here, pinned the same way
EVALS, DETAILS = os.path.join('results', 'EVALS.md'), os.path.join('results', 'DETAILS.md')


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as fh:
        return fh.read()


def res(name):
    return json.loads(read('results', name))


def n(v):
    return f'{v:,}'


def pct(x):
    return f'{100 * x:.1f}%'


def row_re(doc, label, cells):
    if doc != LANDING:  # markdown row, cells may be bold
        return r'\|\s*\**' + re.escape(label) + r'\**\s*\|' + ''.join(r'\s*\**' + re.escape(c) + r'\**\s*\|' for c in cells)
    return re.escape(f'<td>{label}</td>' + ''.join(f'<td>{c}</td>' for c in cells))


HELD_LABELS = {
    README: {'find_replace': 'Find and replace', 'one_hop': 'One-hop lookup', 'regenerate_all': 'Regenerate everything',
             'recompute_flat': 'Recompute every fact, then diff (flat script)', 'graph': 'Whyform on Relate'},
}
PIRG = 'https://www.statista.com/chart/36281/fda-and-usda-food-recalls-in-the-united-states/'  # chart read in a browser by the controller (U.S. PIRG data, 2025 FDA and USDA recalls)
SHARMA = 'https://doi.org/10.1016/j.jfp.2023.100069'  # abstract read 8 Dec 2026 (Europe PMC, PMID 36940660)
CAT_LABELS = {'a_trigger': '(a) Per-product trigger', 'b_one_hop': '(b) One-hop index',
              'c_flat': '(c) Full flat recompute', 'graph': 'Whyform on Relate'}


class Docs(unittest.TestCase):
    def setUp(self):
        self.docs = {README: read(README), LANDING: read(LANDING), EVALS: read(EVALS), DETAILS: read(DETAILS)}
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
        self.has(EVALS, re.escape(f"misses {n(m['missed_one_hop'])} of {n(m['declared'])} declared allergens "
                                   f"({pct(m['one_hop'])}, n = {m['products']} products); the taxonomy walk misses "
                                   f"{n(m['missed_walk'])} ({pct(m['walk'])})"), 'miss rate')
        self.has(EVALS, re.escape(f"{self.cat['ties']['n']} ingredient and property pairs have equal-depth ancestors"), 'ties')
        self.has(README, re.escape(f"`results/catalogue-browser.json`, {self.wasm['date']}"), 'WASM date')

    def test_why_this_matters(self):
        m = self.cat['miss_rate']
        quote = (f"On {m['products']} real Open Food Facts bars, a one-hop lookup misses {n(m['missed_one_hop'])} of "
                 f"{n(m['declared'])} allergens the bars declare ({pct(m['one_hop'])}); walking the taxonomy misses "
                 f"{n(m['missed_walk'])} ({pct(m['walk'])})")
        for doc in (README,):
            self.has(doc, re.escape(quote), 'why-this-matters miss rate')
            self.has(doc, r'71\.1% of the recalls with a known root cause \(914 of 1,286\)[^\n]{0,40}' + re.escape(SHARMA),
                     'Sharma et al. figure next to its source')
            self.assertNotIn('37.5%', self.docs[doc])  # the abstract gives no n for its milk share, so it is not quoted
            self.has(doc, re.escape('Of the 320 FDA and USDA food recalls in 2025, undeclared allergens were the top cause at 38.8%')
                     + r'[^\n]{0,120}' + re.escape(PIRG), 'PIRG share, scoped, next to its source')
            self.assertNotIn('single biggest', self.docs[doc])
            self.has(doc, re.escape('a draft for a person, never a label or a safety check'), 'draft disclaimer')

    def test_round7_readme_numbers(self):
        """Claim count, the printed depth query's output, the impact walk and the cause-naming lead are all quoted from data."""
        import shutil, tempfile
        from whyform import engine
        doc, g, imp, c3 = self.docs[README], json.loads(read('docs', 'data', 'graph.json')), res('impact.json'), self.cat['c3']
        claims = [nd for ls, nd in g['nodes'] if 'Claim' in ls]
        per = {p: sum(1 for x in claims if x['product'] == p) for p in {x['product'] for x in claims}}
        self.assertEqual(sorted(per.values()), [20, 20])
        self.has(README, re.escape(f"20 lines each on {len(per)} demo products") + r'[^\n]*' + re.escape(f"is {len(claims)} `Claim` nodes"), 'claim count')
        d = tempfile.mkdtemp()
        shutil.copy('whyform.rl', os.path.join(d, 'w.rl'))
        c = engine.connect(os.path.join(d, 'w.rl'))
        up = "MATCH up=(i:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*0..%s]->(x:Ingredient) MATCH (x)-[:CARRIES]->(a:Allergen {id: 'en:milk'}) RETURN a.id AS a, length(up) AS h"
        self.assertEqual(engine.q(c, up % 1), [])
        rows = engine.q(c, up % 8)
        self.assertEqual([(r['a'], r['h']) for r in rows], [('en:milk', 2)])
        self.has(README, re.escape(f"returns {len(rows)} row: `en:milk`, {rows[0]['h']} hops"), 'printed query output')
        self.assertIn('RETURN a.id AS allergen, length(up) AS hops', doc)
        self.assertNotIn('eight find milk', doc)
        self.assertEqual((imp['node_id'], imp['n_products']), ('en:milk', 1000))
        # the bars reach milk whatever the demo bar holds: the count never sits in the sentence about the swap
        self.has(README, re.escape(f"After the whey swap, milk reaches {imp['demo_lines']} lines on the demo bar. The same walk finds milk in "
                                   f"{imp['bars_reached']} of {n(imp['n_products'])} real bars, whatever the demo bar holds, "
                                   f"in {imp['p50_ms']} ms at p50 (n = {imp['n_walks']} walks") + r'[^\n]*' + re.escape(f"`results/impact.json`, {imp['date']}"), 'impact walk')
        self.has(README, re.escape(f"names the correct cause for {c3['share']['graph'] * 100:.1f}% of rewritten lines "
                                   f"({n(c3['scored']['graph'])} of {n(c3['changed_lines'])}, n = {c3['batches']} batches"), 'cause naming lead')
        self.has(README, re.escape(f"names the cause for {c3['share']['flat_per_change'] * 100:.1f}% ({n(c3['scored']['flat_per_change'])} of {n(c3['changed_lines'])})"), 'flat per-change cause')
        self.assertLess(doc.index('From one run it does not give you three things'), doc.index('What a graph does not win'))

    def test_miss_causes(self):
        mc, m = res('miss-causes.json'), self.cat['miss_rate']
        self.assertEqual(sum(mc['counts'].values()), mc['missed_walk'])
        self.assertEqual((mc['missed_walk'], mc['declared']), (m['missed_walk'], m['declared']))
        k = mc['counts']
        self.has(EVALS, re.escape(f"{n(k['dropped_ids'])} come from listed ids that are not in the taxonomy, "
                                   f"{n(k['taxonomy_gap'])} from taxonomy gaps, and {n(k['no_carrier'])} from declared tags "
                                   'with no source in the taxonomy'), 'miss causes')
        self.has(EVALS, re.escape(f"Why the walk misses those {n(mc['missed_walk'])}"), 'miss causes total')

    def test_c3_cause_naming(self):
        c3 = self.cat['c3']
        total, sc, sh = c3['changed_lines'], c3['scored'], c3['share']
        self.has(EVALS, re.escape(f"{c3['batches']} batches of 5 consecutive changes"), 'C3 batches')
        self.has(EVALS, re.escape(f"n = {n(total)} lines are rewritten across the {n(self.cat['n_products'])} products"), 'C3 n')
        head = (f"the graph names the correct cause for {pct(sh['graph'])} of rewritten lines ({n(sc['graph'])} of {n(total)}, "
                f"n = {c3['batches']} batches, {self.cat['date']}); the one-hop index {pct(sh['b_one_hop'])}; "
                f"the full flat recompute {pct(sh['c_flat'])}.")
        cost = c3['recomputed_per_batch']
        fpc = (f"names the correct cause for {pct(sh['flat_per_change'])} ({n(sc['flat_per_change'])} of {n(total)}), more than "
               f"the graph, at {n(cost['flat_per_change']).removesuffix('.0')} "
               f"products recomputed per batch against the graph's {cost['graph']}.")
        self.assertGreater(sh['flat_per_change'], sh['graph'])  # if this flips, the wording "more than the graph" must change
        for doc in (EVALS,):
            self.has(doc, re.escape(head), 'C3 headline')
            self.has(doc, re.escape(fpc), 'C3 flat per change')

    def test_barley_malt_syrup_limit(self):
        bars = json.loads(read('data', 'catalogue', 'bars.json'))['products']
        flat = lambda r: [x for i in r for x in ([i] if isinstance(i, str) else i.get('contains', []))]
        k = sum('en:barley-malt-syrup' in flat(b['recipe']) for b in bars)
        self.has(DETAILS, re.escape(f"{k} of the {n(len(bars))} bars list it."), 'barley malt syrup count')

    def test_drag_timing(self):
        d = res('design-browser.json')
        self.has(DETAILS, re.escape(f"{d['p50_ms']} ms at p50 and {d['p95_ms']} ms at p95 in Relate WebAssembly "
                                   f"(Node 22, n = {d['n']} positions"), 'drag p50 and p95')
        self.has(DETAILS, re.escape(f"`results/design-browser.json`, {d['date']}"), 'drag date')

    def test_landing_numbers(self):
        m = self.cat['miss_rate']
        self.has(LANDING, re.escape(f'<p class="n red">{pct(m["one_hop"])}</p><p>of declared allergens missed by a one-hop lookup</p>'
                                    f'<p class="nn">{n(m["missed_one_hop"])} of {n(m["declared"])}, {m["products"]} real bars</p>'), 'one-hop miss rate')
        self.has(LANDING, re.escape(f'<p class="n teal">{pct(m["walk"])}</p><p>missed by the graph walk</p>'
                                    f'<p class="nn">{n(m["missed_walk"])} of {n(m["declared"])}</p>'), 'walk miss rate')
        # the PIRG tile carries the same share and count as the README sentence that cites it
        pirg = re.search(r'Of the (\d+) FDA and USDA food recalls in 2025, undeclared allergens were the top cause at ([\d.]+)%', self.docs[README]).groups()
        self.has(LANDING, re.escape(f'<p class="n plum">{pirg[1]}%</p><p>of US food recalls in 2025 were undeclared allergens, and milk was the top one</p>'
                                    f'<p class="nn">{pirg[0]} FDA and USDA recalls, U.S. PIRG data via <a href="{PIRG}">Statista</a></p>'), 'PIRG tile')
        self.assertEqual(pirg, ('320', '38.8'))
        # the hero repeats the two graph numbers, from the same result file as the tiles
        self.has(LANDING, re.escape(f'<p class="lp-m">One hop misses {pct(m["one_hop"])} of declared allergens. The walk misses {pct(m["walk"])}. '
                                    f'{m["products"]} real bars.</p>'), 'the measured line in the hero')
        self.has(LANDING, re.escape('Drafts for a person, not a label or a safety check.'), 'draft label')
        self.has(LANDING, re.escape('Sample numbers, fictional brand'), 'sample label')

    def test_node_and_relationship_count(self):
        g = json.loads(read('docs', 'data', 'graph.json'))
        self.has(README, re.escape(f"{n(len(g['nodes']))} nodes, {n(len(g['rels']))} relationships"), 'node and relationship count')

    def test_recall_and_store_numbers(self):
        import shutil, tempfile
        from whyform import engine
        g = json.loads(read('docs', 'data', 'graph.json'))
        records = json.loads(read('data', 'sources', 'openfda-food-enforcement', 'derived.json'))
        with tempfile.TemporaryDirectory() as d:  # Relate rewrites a store file on open: query a copy
            shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(d, 'w.rl'))
            store = engine.q(engine.connect(os.path.join(d, 'w.rl')), 'MATCH (x) RETURN count(x) AS n')[0]['n']
        self.has(README, re.escape(f"1,574 `Recall` in `whyform.rl` ({n(store)} nodes in all)"), 'store recall and node count')
        self.assertEqual(len(records), 1574)
        self.has(README, re.escape(f"keeps the {sum(l == ['Recall'] for l, _ in g['nodes'])} with a printed list"), 'exported recalls')
        self.has(DETAILS, re.escape(f"`docs/data/graph.json` is {n(os.path.getsize(os.path.join(ROOT, 'docs', 'data', 'graph.json')))} bytes"),
                 'export size')

    def test_readme_order_and_two_result_tables(self):
        doc = self.docs[README]
        self.assertEqual(doc.splitlines()[2], '**One shared memory for AI agents, built on Neo4j Relate.**')
        # contents and setup at the top, the judge path, then the rest of the hackathon's README template, results, limits, prior work and AI use
        heads = ['\n## Contents\n', '\n## Setup and run\n', '\n## Links\n', '\n## For judges\n', '\n## Why it matters\n', '\n## How it works\n', '\n## Use case\n', '\n## How it uses Relate\n',
                 '\n## Where the data lives\n', '\n## Results', '\n## Limits\n',
                 '\n## Built during the hackathon, and prior work\n', '\n## AI use\n', '\n## Licence\n']
        self.assertEqual([doc.index(h) for h in heads], sorted(doc.index(h) for h in heads))
        self.assertLess(doc.index('Bar 00102469 declares milk'), doc.index('## Results'))
        self.assertNotIn('Second feature', doc)
        results = doc[doc.index('## Results'):doc.index('## Limits')]
        self.assertEqual(sum(1 for line in results.splitlines() if re.match(r'\|[-|]+\|$', line)), 2)

    def test_schema_counts_table(self):
        import collections
        g = json.loads(read('docs', 'data', 'graph.json'))
        labels = collections.Counter(l for ls, _ in g['nodes'] for l in ls)
        types = collections.Counter(r[0] for r in g['rels'])
        doc = self.docs[DETAILS]
        table = doc[doc.index('| Node label | Count |'):]
        table = table[:table.index('\n\n')]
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
        for doc in (EVALS,):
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


class Placement(unittest.TestCase):
    """The README is the short story; the moved parts stay linked; no results file points at a path git ignores."""

    def test_short_readme_links_the_rest(self):
        doc = read(README)
        self.assertLess(len(doc.encode("utf-8")), 34500)  # raised from 20,000 for the judge path, its screenshots and the agent's own-key steps; 26,000 -> 28,000 for the links table, MCP setup and local setup; 34,500 once JUDGES.md moved in
        for f in ('results/EVALS.md', 'results/DETAILS.md', 'docs/data/sample-product.json'):
            self.assertIn(f, doc)
            self.assertTrue(os.path.exists(os.path.join(ROOT, f)), f)
        self.assertNotRegex(doc, r'Relume|Framer|Figma')  # no named-tool comparison

    def test_readme_keeps_the_honesty_lines(self):
        """The short README still reads the recall replay narrowly and still names the check's first-built score."""
        doc, rec, h3 = read(README), res('recalls.json'), res('builder.json')['h3']
        butter = sum(r.get('token') == 'butter' for r in rec['records']['milk'] if r['walk'] and not r['guard'])
        self.assertIn(f"Read it narrowly: {butter} of the {rec['pass_rule']['walk']} walk paths go through butter, which the taxonomy "
                      'files under dairy. The 7 Dec pilot was seen before preregistration (`results/RECALLS.md`).', doc)
        self.assertIn(f"the check as first built caught {h3['first_build']['caught']} of 12; a revised check caught "
                      f"{h3['blind_retest']['caught']} of 12 seeded faults in a blind retest", doc)

    def test_results_cite_no_ignored_path(self):
        import glob, subprocess
        for md in glob.glob(os.path.join(ROOT, 'results', '*.md')):
            for path in set(re.findall(r'`([\w.-]+(?:/[\w.-]+)+)`', read(md))):
                ignored = subprocess.run(['git', 'check-ignore', '-q', path], cwd=ROOT).returncode == 0
                self.assertFalse(ignored, f'{os.path.basename(md)} cites {path}, which git ignores')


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
        o, doc = self.o, read(EVALS)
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
        # The switch rule for food-001 lives only here, not as notes in the public files. Once runs/food-001/run.json is
        # complete, not scripted and not a fixture, with plan.json proposed_by "claude", the landing's step 2 span may say
        # the agent wording below. Once the owner's real run is complete, the README paragraph under "How the domain graph
        # was built" may say: "Built by the Whyform builder. Planned by Claude. Approved by the owner. The run is committed
        # as evidence.", then the run folder, the real cost from runs/ledger.jsonl and the numbers from results/BUILDER.md.
        landing, agent = read(LANDING), 'An agent plans the data. You approve.'
        run = os.path.join(ROOT, 'runs', 'food-001')
        claude_run = False
        if os.path.exists(os.path.join(run, 'run.json')):
            r, p = json.loads(read(run, 'run.json')), json.loads(read(run, 'plan.json'))
            claude_run = (r.get('status') == 'complete' and not r.get('scripted') and not r.get('fixture')
                          and p.get('proposed_by') == 'claude')
        if not claude_run:  # the landing's agent wording waits for a real, owner-approved Claude run
            # Task 77: no present-tense "Claude plans. You approve." headline while the planner is a replay and no owner
            # approval is committed. One line points at the replay, dated from the recorded run itself.
            self.assertNotIn('Claude plans. You approve.', landing)
            self.assertNotIn('domain agent plans. You approve.', landing)
            self.assertNotRegex(landing, r'<h2[^>]*>[^<]*(Claude|domain agent|approve)')
            day = datetime.date.fromisoformat(json.loads(read('docs', 'data', 'sample-run.json'))['recorded_at'][:10])
            self.assertIn(f'<p class="doors-line"><a href="app.html?mock=1">Watch a real plan the domain agent made on {day.day} {day:%b %Y}.</a> '
                          "The owner's approval comes next.</p>", landing)
            self.assertNotIn(f'<span>{agent}', landing)
            self.assertIn('<span>The builder loads only the sources you approve.</span><em class="beat-n" id="traceCount">12 of 20 lines of '
                          'the demo bar\'s copy trace to a source</em>', landing)  # the count is held to the graph in tests/js/t71.test.mjs
        for page in (landing, read('docs', 'studio.html'), read('docs', 'js', 'studio.js'), read(DETAILS)):
            self.assertNotIn('fact keeps its source', page)  # 4 of a bar's 29 facts name a source: never "every"
            self.assertNotIn('a source on every fact', page)
        if not owner:  # the marked paragraph is switched only once food-001 is committed
            for name in (README,):
                text = read(name)
                self.assertNotIn('Planned by Claude. Approved by the owner.', text.replace('"Built by the Whyform builder. '
                                 'Planned by Claude. Approved by the owner.', ''), name)
                self.assertIn('not committed yet', text, name)


STORY = ('README.md',)  # the Devpost text and the video script are drafted outside the public repo
BANNED = r'\bprevent(s|ed)?\b|keeps learning|\branks\b|autonomous|single biggest|conversion|revenue|more traffic|guarantee'


class Story(unittest.TestCase):
    """The README keeps the honesty rules: no banned words, no long dashes, Neo4j only where allowed."""

    def test_banned_words_and_dashes(self):
        for name in STORY:
            text = read(name)
            self.assertNotRegex(text, '[\u2013\u2014]', name)
            self.assertNotRegex(text.lower(), BANNED, name)
            for line in text.splitlines():  # Neo4j only on the hackathon entry line and the third-party line
                if 'Neo4j' in line:  # plus the README's pitch line and the demo's own tab name
                    self.assertTrue('Relate by Neo4j Hackathon entry' in line or 'Apache-2.0, Neo4j)' in line
                                    or 'built on Neo4j Relate.**' in line or '**Neo4j Relate live**' in line, line)
            # "safe" only inside "safety check"
            self.assertEqual(re.findall(r'\bsafe\w*', text.lower()), ['safety'] * len(re.findall(r'\bsafe\w*', text.lower())), name)
            self.assertIn('not affiliated with neo4j', text.lower(), name)


class LiveGate(unittest.TestCase):
    """The hosted planner is not claimed live before deploy. index.html and studio.html carry one data-live value, flipped
    together at deploy; while it is "false" every door says so and every gated link opens the sample run."""

    def test_pages_agree_and_wait_until_deploy(self):
        landing, studio, js = read('docs', 'index.html'), read('docs', 'studio.html'), read('docs', 'js', 'studio.js')
        live = [re.search(r'<html lang="en" data-live="(true|false)">', t).group(1) for t in (landing, studio)]
        self.assertEqual(live[0], live[1], 'index.html and studio.html must carry the same data-live value')
        self.assertIn("LIVE ? 'app.html' : 'app.html?mock=1'", js)  # the Grow card follows the same switch
        gated = re.findall(r'<a [^>]*data-live-href="([^"]+)"[^>]*>', landing)
        self.assertGreaterEqual(len(gated), 2)
        if live[0] == 'false':
            self.assertEqual(landing.count('<span class="wait-only">Goes live on deploy</span>'), 2)
            self.assertEqual(landing.count('<a class="door-sample wait-only" href="app.html?mock=1">See a sample run</a>'), 2)
            for tag in re.findall(r'<a [^>]*data-live-href="[^"]+"[^>]*>', landing):
                self.assertIn('href="app.html?mock=1"', tag)

    def test_planner_page_says_it_is_not_live(self):
        """Task 77 (judge J, honesty hard rule): app.html and its "Use your own Claude" panel say on the page that they
        are not live, the code form and the MCP line are off, and no Cloudflare test widget is ever drawn."""
        app, js = read('docs', 'app.html'), read('docs', 'js', 'app.js')
        live = re.search(r'<html lang="en" data-live="(true|false)">', app).group(1)
        self.assertEqual(live, re.search(r'data-live="(true|false)"', read('docs', 'index.html')).group(1))
        gate, connect = app[app.index('id="sGate"'):app.index('id="sBrief"')], app[app.index('id="connect"'):]
        if live == 'false':
            for part in (gate, connect):
                self.assertIn('<p class="notlive wait-only"><b>Not live yet.</b> Goes live when the owner deploys it.', part)
            self.assertIn('The line below does not connect today.', connect)
            self.assertRegex(gate, r'<input id="code"[^>]* disabled ')
            self.assertIn('id="gateGo" disabled>', gate)
            self.assertEqual(connect.count('" disabled>Copy</button>'), 2)
            self.assertIn('href="app.html?mock=1">Watch the replay</a>', gate)
        self.assertIn("if (LIVE) document.querySelectorAll('#code, #gateGo, [data-copy]').forEach(x => { x.disabled = false; });", js)
        self.assertIn("$('#connect').classList.toggle('off', !LIVE);", js)
        self.assertIn('html[data-live="true"] .wait-only { display: none; }', read('docs', 'css', 'app.css'))
        # one constant; while it is one of Cloudflare's test keys nothing is rendered ("For testing only")
        keys = re.findall(r"TURNSTILE_SITE_KEY = '([^']+)'", js)
        self.assertEqual(len(keys), 1)
        self.assertIn('const TEST_KEY = /^[123]x0{20}[A-F]{2}$/.test(TURNSTILE_SITE_KEY);', js)
        self.assertIn('if ((TEST_KEY && !LOCAL) || !(await turnstileReady())', js)
        self.assertEqual(js.count('turnstile.render('), 1)  # the one guarded call
        if live == 'true':  # a deploy needs the real site key
            self.assertNotRegex(keys[0], r'^[123]x0{20}[A-F]{2}$')
        self.assertIn("const MOCK = new URLSearchParams(location.search).get('mock') === '1'", js)  # the replay needs none of it

    def test_watch_it_build_always_opens_the_replay(self):
        landing = read('docs', 'index.html')
        self.assertIn('<a class="pill small ghost" href="app.html?mock=1">Watch it build</a>', landing)  # no data-live-href: also after deploy
        self.assertIn('<a class="rc-live live-only" href="app.html?mock=1" data-live-href="app.html">Have an invite code? Run it live.</a>', landing)


class JudgeFirstLanding(unittest.TestCase):
    """Task 67: the landing's copy as the spec fixes it (4.1, 5, 12), and what the hero must never say."""

    def test_copy(self):
        t = read('docs', 'index.html')
        for s in ('Build your website and ads<br><span class="red">from what you know about your product.</span></h1>', '>Food pack today<',
                  'For a small food brand with no designer and a recipe that changes.', 'Your claims drift when the recipe changes.',
                  'A flat recompute ties on correctness.', 'Demand signals, not users.',
                  '15 of 100 products listed allergens online that did not match the pack.',
                  'Whyform does not check your pack. It keeps your page and ads in step with the recipe you give it.',
                  'On design we found complaints about look-alike AI pages, not requests. The canvas is our answer.',
                  'Nobody outside the team has used Whyform yet.',
                  '<h2 id="doorsTitle">First, your domain graph.</h2>', "Today's graph came from the fixed pipeline.",
                  'A small linear model, PCA, our autoencoder.', 'A small linear model, PCA, on ', 'One more hop changes the page.',
                  'inspired by MIT Media Lab, Realtime LLM vector steering.'):
            self.assertIn(s, t, s)
        self.assertEqual(t.count('verified 9 Dec 2026'), 1)
        self.assertNotIn('13 of 210', t)  # the FDA dairy-free sampling is cross-contact, which Whyform cannot catch
        self.assertNotRegex(t + read('docs', 'js', 'landing.js') + read('docs', 'css', 'landing.css'), '[\u2013\u2014]')

    def test_hero_never_says(self):
        t, js = read('docs', 'index.html'), read('docs', 'js', 'landing.js')
        hero = t[t.index('<section class="hero"'):t.index('<section class="who band"')]
        setup = js[js.index('function setupHero'):js.index('// ---------- reads')]
        for bad in ('rewrites itself', 'every line', 'steering', 'autoencoder', 'the swap reaches'):
            self.assertNotIn(bad, hero.lower(), bad)
            self.assertNotIn(bad, setup.lower(), bad)
        self.assertNotIn('steering', t[:t.index('<footer')])  # the credit names the MIT demo; nothing of Whyform is called that


class Template(unittest.TestCase):
    """Task 73: the README answers the hackathon's template, and its new sentences are held to the files they quote."""

    def setUp(self):
        self.doc = read(README)
        self.sentences = re.split(r'(?<=[.!?])\s+|\n', self.doc)

    def test_never_says(self):
        doc, low = self.doc, self.doc.lower()
        self.assertEqual(low.count('autoencoder'), low.count('a small linear model, pca, our autoencoder'))
        for bad in ('the same graph', 'every line', 'hugging face', 'relate --mode'):
            self.assertNotIn(bad, low, bad)
        for s in self.sentences:
            self.assertFalse('256' in s and re.search(r'swap|switch', s, re.I), s)  # the bars reach milk whatever the demo bar holds
            self.assertFalse('41%' in s and 'average section' not in s, s)
            self.assertFalse('built the graph' in s.lower() and 'food' not in s.lower(), s)
        # the credit names the MIT demo; nothing of Whyform is called that
        self.assertEqual([l for l in doc.splitlines() if 'steering' in l.lower()],
                         [l for l in doc.splitlines() if "MIT Media Lab's Realtime LLM vector steering demo" in l])
        self.assertEqual(low.count('steering'), 1)

    def test_path_copy_and_status(self):
        for s in ('press **Swap pea for whey**', 'run **The walk** at 1 hop (0 rows) and at 8 (milk, 2 hops up), then **Across every layer**',
                  'A drag changes layout, not words.', 'Status: live with an invite code; the replay needs none.',
                  'Whyform does not check your pack. It keeps your page and ads in step with the recipe you give it.',
                  'Nobody outside the team has used Whyform yet.', '3 import data, 5 reference only, 2 not found',
                  'Whyform hands you files: a product page as HTML, ads as CSV and text, schema, a brand kit. It does not host, and it has no visual editor.',
                  'Claude Code (Opus and Fable models)', 'Runway: the video\'s narration voice and labelled AI intro footage; no music.',
                  'No model runs in the site, the CLI (`python -m whyform`) or any MCP server.', '`.env.example`', 'ANTHROPIC_API_KEY', 'REPRO OK'):
            self.assertIn(s, self.doc, s)
        self.assertNotIn('no export', self.doc)
        self.assertIn('>Swap pea for whey</button>', read(LANDING))
        hood = read('docs', 'js', 'hood.js')
        for name in ("name: 'The walk'", "name: 'Across every layer'"):
            self.assertIn(name, hood)

    def test_numbers_come_from_files(self):
        from whyform import cyguard, engine
        from whyform.builder import plan
        doc = self.doc
        self.assertIn(read('docs', 'js', 'engine.js').split('export const CROSS_LAYER = `')[1].split('`;')[0].strip(), doc)  # printed in full
        for m in (plan.PLAN_MODEL, plan.MAPPING_MODEL):
            self.assertIn(f'`{m}`', doc)
        self.assertEqual((cyguard.MAX_QUERY, cyguard.MAX_HOPS, cyguard.MAX_ROWS, cyguard.CYPHER_MS), (2048, 8, 200, 2000))
        self.assertIn('at most 2,048 characters, a variable-length path at most 8 hops, a result at most 200 rows and 2 s', doc)
        g, store = json.loads(read('docs', 'data', 'graph.json')), json.loads(read('docs', 'data', 'store.json'))
        kept = sum(l == ['Recall'] for l, _ in g['nodes'])
        self.assertEqual(store['nodes'] - len(g['nodes']), store['recalls'] - kept)  # the one reason the node counts differ
        self.assertIn(f"the browser copy keeps {kept} of {n(store['recalls'])} recalls", doc)
        run = json.loads(read('docs', 'data', 'sample-run.json'))
        kinds = [s['kind'] for s in run['sources']]
        self.assertEqual((len(kinds), kinds.count('imports'), kinds.count('reference'), kinds.count('not_found'), run['recorded_at'][:10]),
                         (10, 3, 5, 2, '2026-12-08'))
        m = json.loads(read('data', 'sections', 'latent.json'))['models']['us']
        h, ev = m['heldout'], m['explained_variance']
        self.assertIn(f"{h['error_reduction']:.0%} lower than predicting the average section, on {h['sections']} held-out sections; "
                      f"its two axes explain {ev[0]:.0%} and {ev[1]:.0%} of the variation", doc)
        c = res('canvas.json')
        u = c['uncached_frame']
        self.assertIn(f"{u['p50_ms']} ms at p50 and {u['p95_ms']} ms at p95 (n = {u['n']} frames, Node 22, no browser, `results/canvas.json`, {c['date']})", doc)
        self.assertRegex(doc, r'of the 1,000 bars, (\d+) list it and the walk reaches no soybeans on (\d+) of those \1')
        self.assertIn(re.search(r'on (\d+ of the \d+) bars that list it', read(DETAILS)).group(1).replace(' the ', ' those '),
                      doc)  # the same counts DETAILS publishes, which realbar.test.mjs holds to selection.json

    def test_the_approval_join_output_is_the_store(self):
        import shutil, tempfile
        from whyform import cyguard, engine
        doc = read(DETAILS)  # moved out of the README: it explains the store's approvals, not how to try it
        query = re.search(r'python -m whyform cypher "([^"]+)"', doc).group(1)
        with tempfile.TemporaryDirectory() as d:  # Relate rewrites a store file on open: query a copy
            shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(d, 'w.rl'))
            rows = [dict(r) for r in engine.q(engine.connect(os.path.join(d, 'w.rl')), cyguard.guard(query))]
        self.assertEqual(len(rows), 3)
        for r in rows:  # each printed row is a row of the committed store
            self.assertRegex(doc, rf"{r['source']} +{r['kind']} +{r['decision']} +{r['decided_by']} +{r['run']} +{str(r['scripted']).lower()} +null")
        owner = sum(r['decided_by'] == 'owner' and r['scripted'] is False and not r['fixture'] for r in rows)
        self.assertIn(f'True count today: {owner} of {len(rows)}.', doc)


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
        t = read(DETAILS)  # the studio's story and its longer path moved out of the README in Task 73
        self.assertNotIn('moves to the top', t + read(README))
        self.assertEqual(t.lower().count('the diet answer drops to the bottom'), 2)  # story step 4, longer path step 2

    def test_graph_step_words_match_the_page(self):
        js = read('docs', 'js', 'sources.js')
        title = re.search(r"BUILT_TITLE = '([^']+)'", js).group(1)
        chip = re.search(r"FALLBACK = '([^']+)'", js).group(1)
        self.assertEqual(read('data', 'sources.lock.json').count('"id"'), 3)
        step5 = next(l for l in read(DETAILS).splitlines() if l.startswith('5. Press **Domain graph**'))
        for s in (f'"{title}"', f'"{chip}"', 'the 3 sources', '"Pinned in the committed lock file"'):
            self.assertIn(s, step5)
        self.assertIn('Pinned in the committed lock file', js)

    def test_step_3_names_a_real_control(self):
        doc = read(DETAILS)
        step3 = next(l for l in doc[doc.index('## The longer path through the studio'):].splitlines() if l.startswith('3. '))
        self.assertIn('**Why**', step3)  # the list of rewritten lines is open behind Why
        self.assertIn('<div class="why-list" id="whyList" role="group" aria-label="Lines that changed">', read('docs', 'js', 'views.js'))
        step4 = next(l for l in doc[doc.index('## The longer path through the studio'):].splitlines() if l.startswith('4. '))
        self.assertIn('**More**', step4)
        self.assertIn('>More</button>', read('docs', 'studio.html'))


class NightShow(unittest.TestCase):
    NEW = [('docs', 'show.html'), ('docs', 'css', 'show.css'), ('docs', 'js', 'show.js'), ('docs', 'js', 'grow.js'), ('docs', 'js', 'build.js'),
           ('docs', 'js', 'pulse.js'), ('docs', 'js', 'relatescreen.js'), ('docs', 'js', 'resultgraph.js'), ('docs', 'js', 'modelscreen.js'), ('docs', 'css', 'fonts.css'),
           ('docs', 'js', 'refgraph.js'), ('docs', 'js', 'relatecanvas.js'), ('docs', 'js', 'wireframe.js')]

    def test_fonts_are_ours_to_serve(self):
        for page in ('index.html', 'studio.html', 'app.html', 'show.html'):
            t = read('docs', page)
            self.assertNotIn('fonts.googleapis.com', t, page)
            self.assertNotIn('fonts.gstatic.com', t, page)
            self.assertIn('<link rel="stylesheet" href="css/fonts.css">', t, page)
        css = read('docs', 'css', 'fonts.css')
        for fam in ('Bricolage Grotesque', 'Public Sans', 'Instrument Serif', 'IBM Plex Mono'):
            self.assertIn(f"font-family: '{fam}'", css, fam)
        for url in re.findall(r'url\((?:"|\')?([^)"\']+)', css):
            self.assertTrue(os.path.exists(os.path.join(ROOT, 'docs', 'css', url)), url)
        self.assertEqual(css.count('font-display: swap'), css.count('@font-face'))
        self.assertIn("--sans: 'Bricolage Grotesque'", read('docs', 'css', 'whyform.css'))
        self.assertIn('Bricolage Grotesque', read('NOTICE'))

    def test_shell(self):
        t = read('docs', 'show.html')
        for s in ('<a href="#build">1 Build</a>', '<a href="#hood">2 Neo4j Relate live</a>', '<a href="#drag">3 Design</a>', '<a href="#model">4 Model</a>',
                  'The domain agent planned it. Relate grows it.', 'A small linear model, PCA, our autoencoder.'):
            self.assertIn(s, t, s)
        self.assertEqual(len(re.findall(r'<section data-screen="(build|drag|hood|model)"', t)), 4)

    def test_landing_links_to_the_show(self):
        t, js = read('docs', 'index.html'), read('docs', 'js', 'landing.js')
        self.assertIn('<a class="pill small ghost" href="show.html#hood">Under the hood</a>', t)
        self.assertIn('<a class="pill small ghost" href="show.html">Demo</a>', t)
        self.assertIn('<a class="pill small ghost" href="app.html?mock=1">Watch it build</a>', t)
        for gone in ('id="hoodHost"', 'class="lp-tabs"', 'id="tabHood"'):
            self.assertNotIn(gone, t, gone)
        self.assertNotIn('mountHood', js)
        self.assertIn('hoodCore', js)
        self.assertEqual(t.count('href="show.html#hood"'), 3)  # header, the swap row, and the footer (the header pair hides on a phone)

    def test_studio_links_to_the_show(self):
        t, js = read('docs', 'studio.html'), read('docs', 'js', 'studio.js')
        self.assertIn('<a class="pill small ghost" href="show.html#hood">Under the hood</a>', t)
        for gone in ('id="hoodHost"', 'id="hoodStatus"', 'id="hoodSlot"'):
            self.assertNotIn(gone, t, gone)
        self.assertNotIn('mountHood', js)
        for gone in ('hood.toggle', 'hood.status', 'setSources'):
            self.assertNotIn(gone, js, gone)

    def test_never_says(self):
        for path in self.NEW:
            t = read(*path)
            if path[-1] == 'show.html':  # the owner's names for the Relate screen (tab and title) and for the Design screen's Relate pane, as plain text; no logo, no other mention
                self.assertEqual(t.count('Neo4j'), 3)
                self.assertNotRegex(t, r'(?i)neo4j[^"<]*\.(svg|png|jpg|webp|ico)|(?i:endorsed|partner|official|certified|powered by)')
                t = t.replace('<h1 tabindex="-1">Neo4j Relate · live graph</h1>', '', 1).replace('<a href="#hood">2 Neo4j Relate live</a>', '', 1).replace('<p class="rp-name">Neo4j Relate · live</p>', '', 1)
            self.assertNotIn('Neo4j', t, path)
            self.assertNotRegex(t, '[–—]', path)
            if path[-1] == 'build.js':  # the three live chips live in LIVE_TEXT and nowhere else
                t = re.sub(r'export const LIVE_TEXT = \{.*?\};', '', t, flags=re.S)
            for bad in ('Claude is planning', 'Claude plans', 'live Claude', 'Live · Claude', 'domain agent is planning', 'domain agent plans', 'live domain agent', 'Live · domain agent', 'approved by the owner'):
                self.assertNotIn(bad.lower(), t.lower(), (path, bad))
            self.assertEqual(t.lower().count('autoencoder'), t.count('A small linear model, PCA, our autoencoder.'), path)

    def test_honesty_labels(self):
        html, js = read('docs', 'show.html'), read('docs', 'js', 'build.js')
        for s in ('Live · Relate, in this tab', 'Graph file from the fixed pipeline', 'Owner approval: not yet', 'Fictional brand, real ingredient data'):
            self.assertIn(s, html + js, s)
        self.assertIn("`Replay · domain agent plan, recorded ${day(d.recorded_at)}`", js)

    def test_picks_are_honest(self):
        js_dir = os.path.join(ROOT, 'docs', 'js')
        said = []
        for d, _, files in os.walk(os.path.join(ROOT, 'docs')):
            for f in files:
                if f.endswith(('.js', '.html', '.css', '.json')) and 'Picked by the domain agent' in read(os.path.relpath(os.path.join(d, f), ROOT)):
                    said.append(os.path.relpath(os.path.join(d, f), js_dir))
        self.assertEqual(said, ['refgraph.js'])  # one place builds the chip, and only from a real run
        html = read('docs', 'show.html')
        self.assertNotIn('Picked by', html)  # nothing static: no PICKED edge, no chip
        self.assertNotRegex(html, r'(?i)\blive\b[^<]*\bpick')
        for f in ('relatecanvas.js', 'relatescreen.js', 'build.js', 'smart.js', 'map.js'):
            code = re.sub(r'//.*', '', read('docs', 'js', f))
            self.assertNotRegex(code, r"""['"][a-z0-9-]+:\d+['"]""", f)  # no section id typed in: they come from the graph
            self.assertNotRegex(code, r'\d(\.\d+)?\s?ms\b', f)  # no typed ms figure: timings are measured
        # the picks chip and the Build plan chip are separate elements, and the picks chip carries run id and model in its title
        build = read('docs', 'js', 'build.js')
        self.assertIn('chip(pickedChip(run), pickedTitle(run))', build)
        self.assertIn("$('#relBy').textContent = pickedChip(page.run); $('#relBy').title = pickedTitle(page.run);", read('docs', 'js', 'relatescreen.js'))
        self.assertIn('refs: true', read('docs', 'js', 'show.js'))

    def test_relate_screen_is_a_graph_and_a_log(self):
        html = re.search(r'<section data-screen="hood".*?</section>', read('docs', 'show.html'), re.S).group(0)
        for s in ('id="relGraph"', 'id="relLog"', 'id="relKey"', 'id="relStrip"', 'id="relVer"', 'Swap pea for whey', 'id="rcGraph"', 'id="rcKey"', 'id="rcFind"', 'id="rcRels"', 'id="rcShots"', 'id="rcShot"'):  # rcShot: what the pictures are, set from the screenshot manifest (owner decision 10 Dec: real screenshots, not structure only)
            self.assertIn(s, html, s)
        self.assertNotIn('relHood', html)
        self.assertLessEqual(len(re.sub(r'<[^>]+>', ' ', html).split()), 17)  # the title, two lenses, four units, the Reference and Ours switch, the button: no sentence
        self.assertLess(html.index('id="relStage"'), html.index('<details id="relLogBox">'))  # the log is folded under the graph
        self.assertNotIn('<details id="relLogBox" open', html)
        self.assertNotRegex(read('docs', 'show.html'), r'<script[^>]+src="https?:')  # the canvas library is ours to serve
        self.assertIn('licensed MIT', read('docs', 'vendor', 'force-graph', 'LICENSE-NOTE.md'))
        self.assertNotIn('mountHood', read('docs', 'js', 'relatescreen.js'))

    def test_live_claims_are_gated(self):
        js, html = read('docs', 'js', 'build.js'), read('docs', 'show.html')
        self.assertEqual(js.count('Live · domain agent'), 3)  # the three chips, all inside LIVE_TEXT
        self.assertIn("health.key === true && health.dry === false", js)
        self.assertEqual(js.count('Dry run · recorded calls'), 1)
        self.assertNotIn('Live', js[js.index('export const DRY_TEXT'):js.index('\n', js.index('export const DRY_TEXT'))])
        shown = re.sub(r'<template id="liveTpl">.*?</template>', '', html, flags=re.S)  # a live plan must not read as the cause of the graph
        for s in ('Graph file from the fixed pipeline', 'Owner approval: not yet'):
            self.assertIn(s, shown, s)
        self.assertNotIn('Live · domain agent', re.sub(r'<template id="liveTpl">.*?</template>', '', html, flags=re.S))
        self.assertNotIn('Ask the domain agent', re.sub(r'<template id="liveTpl">.*?</template>', '', html, flags=re.S))
        self.assertIn("`Replay · domain agent plan, recorded ${day(d.recorded_at)}`", js)  # the fallback keeps its label

    def test_model_screen_markup(self):
        html = re.search(r'<section data-screen="model".*?</section>', read('docs', 'show.html'), re.S).group(0)
        for s in ('<ol id="mdRows" data-names aria-label="25 styles and the model\'s guess for each">', '<output id="mdX"', '<output id="mdY"', '<div id="mdMap" data-names>',
                  '<p id="mdRelate"', '<p id="mdReceipt" class="mono"', '<p id="mdSay"', '25 styles', 'Map spot', 'Guess',
                  '<p id="mdDir" data-dir="encode"><span>encode</span> <span>decode</span></p>', '<code id="mdCy"', '<output id="mdMs"', '<ol id="mdNear"', '<svg id="mdPath" aria-hidden="true">'):
            self.assertIn(s, html, s)
        self.assertIn('js/modelscreen.js', read('docs', 'show.html'))

    def test_word_budget(self):
        t = read('docs', 'show.html')
        for name, cap in (('build', 34), ('drag', 18), ('hood', 30), ('model', 30)):  # build: 31 and the empty start's button, Grow the graph; drag: 12, the Relate pane's name (4) and Before, After over the ads
            sec = re.search(rf'<section data-screen="{name}".*?</section>', t, re.S).group(0)
            words = re.sub(r'<[^>]+>', ' ', re.sub(r'<(script|style|template)\b.*?</\1>', ' ', sec, flags=re.S)).split()
            self.assertLessEqual(len(words), cap, (name, len(words)))
