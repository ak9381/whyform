import json, os, re, unittest
from whyform import claims, engine

HERE = os.path.dirname(__file__)
FIXTURE = os.path.join(HERE, 'fixtures', 'ingredients-min.txt')
DEMO = os.path.join(HERE, '..', 'data', 'demo', 'daybreak-bar.json')


PACKS = os.path.join(HERE, '..', 'data', 'packs')


def fresh():
    c = engine.connect(':memory:')
    engine.load_taxonomy(c, FIXTURE)
    engine.load_viewers(c, os.path.join(PACKS, 'viewers.json'))
    engine.load_taste(c, os.path.join(PACKS, 'taste.json'))
    engine.load_sections(c, os.path.join(HERE, '..', 'data', 'sections', 'slice.json'), os.path.join(PACKS, 'slots.json'))
    for demo in (DEMO, DEMO.replace('daybreak-bar.json', 'daybreak-bar-us.json')):
        with open(demo, encoding='utf-8') as fh:
            engine.add_product(c, json.load(fh))
    return c


class TaxonomyWalk(unittest.TestCase):
    def test_ghee_is_milk_four_hops_up(self):
        c = engine.connect(':memory:')
        engine.load_taxonomy(c, FIXTURE)
        rows = engine.q(c, "MATCH p=(:Ingredient {id: 'en:ghee'})-[:IS_A*1..8]->(a:Ingredient) "
                           "WHERE a.allergens IS NOT NULL RETURN [n IN nodes(p) | n.id] AS path")
        self.assertEqual(rows[0]['path'], ['en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy'])


class Grow(unittest.TestCase):
    def test_lines_from_the_recipe_and_prices(self):
        c = fresh()
        lines = engine.lines(c, 'daybreak-bar')
        self.assertEqual(lines['hero.badges'], 'Vegan. No dairy ingredients. Gluten-free. Seriously good.')  # approved wording kept
        self.assertEqual(lines['faq.allergens'], 'Contains: nuts.')  # almond -> nuts, only on an ancestor
        self.assertEqual(lines['hero.price'], '₹479 (MRP ₹599)')
        self.assertEqual(lines['offer.shipping'], 'Ships free')
        self.assertIn('"value": "Vegan"', lines['jsonld.diet'])


class EditRecipe(unittest.TestCase):
    def test_milk_solids_in_the_chips_pull_vegan_and_dairy_free_everywhere(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'add': 'en:milk-solids', 'part': 'chocolate chips'})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['hero.badges']['after'], 'Gluten-free')
        self.assertTrue(changed['hero.badges']['was_approved'])  # stale approved line is replaced, not kept
        self.assertEqual(changed['faq.allergens']['after'], 'Contains: milk, nuts.')
        for k in ('faq.vegan', 'ad.diet', 'seo.title', 'jsonld.diet', 'aeo.answer', 'email.subject'):
            self.assertIn(k, changed)
        self.assertNotIn('"Vegan"', changed['jsonld.diet']['after'])
        self.assertEqual(changed['faq.allergens']['path'][:2], ['chocolate chips', 'en:milk-solids'])
        self.assertNotIn('hero.price', changed)  # nothing about price moved
        self.assertIn('faq.returns', res['untouched_approved'])

    def test_ghee_for_coconut_oil_shows_the_four_hop_path(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'swap': 'en:coconut-oil', 'with': 'en:ghee'})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['faq.allergens']['path'],
                         ['recipe', 'en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy', 'faq.allergens'])
        self.assertEqual(changed['faq.allergens']['after'], 'Contains: milk, nuts.')

    def test_unknown_ingredient_is_refused(self):
        c = fresh()
        with self.assertRaises(ValueError):
            engine.edit(c, 'daybreak-bar', {'add': 'en:unicorn-dust'})

    def test_refused_swap_keeps_the_old_ingredient(self):
        c = fresh()
        with self.assertRaises(ValueError):
            engine.edit(c, 'daybreak-bar', {'swap': 'en:coconut-oil', 'with': 'en:unicorn-dust'})
        self.assertTrue(engine.q(c, "MATCH (:Product {id: 'daybreak-bar'})-[:CONTAINS]->(i:Ingredient {id: 'en:coconut-oil'}) RETURN i.id AS i"))


class EditPrice(unittest.TestCase):
    def test_mrp_change_flows_through_derived_facts_only(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'fact': 'mrp', 'value': 449})
        changed = {l['claim']: l for l in res['lines']}
        self.assertEqual(changed['hero.price']['after'], '₹359 (MRP ₹449)')
        self.assertEqual(changed['offer.shipping']['after'], 'Shipping ₹49 (free over ₹399)')  # 3 hops: mrp->sale->code->ships_free
        self.assertEqual(changed['offer.shipping']['path'], ['mrp', 'sale_price', 'code_price', 'ships_free', 'offer.shipping'])
        self.assertNotIn('hero.badges', changed)
        self.assertNotIn('return_days', res['reachable_facts'])

    def test_derived_fact_cannot_be_edited(self):
        with self.assertRaises(ValueError):
            engine.edit(fresh(), 'daybreak-bar', {'fact': 'savings', 'value': 1})

    def test_change_that_reads_the_same_leaves_approved_wording(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'fact': 'ship_fee', 'value': 59})  # still ships free: no line changes
        self.assertEqual(res['lines'], [])
        self.assertEqual(engine.lines(c, 'daybreak-bar')['hero.badges'], 'Vegan. No dairy ingredients. Gluten-free. Seriously good.')


class Profiles(unittest.TestCase):
    def test_allergy_parent_sees_allergens_first_student_sees_price_first(self):
        c = fresh()
        self.assertEqual(engine.page_plan(c, 'daybreak-bar', 'allergy-parent')[0]['concern'], 'allergy')
        self.assertEqual(engine.page_plan(c, 'daybreak-bar', 'student')[0]['concern'], 'price')
        gift = engine.page_plan(c, 'daybreak-bar', 'gift-buyer')  # avoids nuts; the bar has almonds
        self.assertEqual(gift[0]['concern'], 'allergy')
        self.assertEqual(gift[0]['warning'][0]['allergen'], 'en:nuts')
        self.assertEqual(gift[1]['role'], 'risk-reversal')

    def test_rival_recipe_is_walked_too(self):
        lines = engine.lines(fresh(), 'daybreak-bar')
        self.assertEqual(lines['compare.rival'], 'Unlike the usual protein bar (₹399): no milk, peanuts, soybeans and fully plant-based.')
        self.assertEqual(lines['proof.reviews'], 'Sample numbers for a fictional brand: rated 4.6 out of 5 by 212 buyers')

    def test_few_reviews_are_not_shown_as_proof(self):
        c = fresh()
        res = engine.edit(c, 'daybreak-bar', {'fact': 'review_count', 'value': 7})
        self.assertIsNone({l['claim']: l for l in res['lines']}['proof.reviews']['after'])

    def test_taste_leans_name_canonical_techniques(self):
        c = fresh()
        out = engine.save_taste(c, 'daybreak-bar', {'density': 0.9, 'voice': 0.2})
        self.assertEqual(out['density']['technique'], 'maximal-density')
        self.assertEqual(out['voice']['technique'], 'typographic-hierarchy')

    def test_approved_line_stays_until_untrue(self):
        c = fresh()
        engine.approve(c, 'daybreak-bar', 'hero.price', 'Just ₹479. Worth it.')
        engine.edit(c, 'daybreak-bar', {'fact': 'ship_fee', 'value': 59})
        self.assertEqual(engine.lines(c, 'daybreak-bar')['hero.price'], 'Just ₹479. Worth it.')
        engine.edit(c, 'daybreak-bar', {'fact': 'mrp', 'value': 699})
        self.assertEqual(engine.lines(c, 'daybreak-bar')['hero.price'], '₹559 (MRP ₹699)')


NEUTRAL = {d: 0.5 for d in ('voice', 'density', 'colour', 'copy', 'texture', 'signal')}


class DesignRetrieval(unittest.TestCase):
    def test_the_taste_sliders_retrieve_different_real_patterns(self):
        c = fresh()
        airy = engine.design(c, 'daybreak-bar', 'allergy-parent', {**NEUTRAL, 'density': 0.1, 'signal': 0.1, 'voice': 0.1})
        packed = engine.design(c, 'daybreak-bar', 'allergy-parent', {**NEUTRAL, 'density': 0.9, 'signal': 0.9, 'voice': 0.9})
        self.assertEqual(list(airy)[:2], ['hero', 'allergy'])  # hero first, then this reader's top worry
        self.assertEqual(airy['hero']['pattern'], 'statement-hero')
        self.assertEqual(packed['hero']['pattern'], 'split-hero')
        self.assertGreater(packed['hero']['sections'], 20)  # chosen from real captured sections
        self.assertEqual(packed['hero']['driver_technique'], 'scale-contrast')
        picked = [d['pattern'] for d in packed.values()]
        self.assertEqual(len(picked), len(set(picked)))  # no pattern twice on one page

    def test_the_us_product_retrieves_only_from_the_us_model(self):
        c = fresh()
        us = engine.design(c, 'daybreak-bar-us', 'student', {**NEUTRAL, 'density': 0.9, 'signal': 0.8})
        sites = {s for d in us.values() for s in d['example_sites']}
        regions = {r['r'] for r in engine.q(c, 'MATCH (x:Site) WHERE x.id IN $s RETURN DISTINCT x.region AS r', s=list(sites))}
        self.assertTrue(sites)
        self.assertNotIn('in', regions)  # the US model excludes India
        self.assertEqual({d['model'] for d in us.values()}, {'whyform-latent-us'})


class LatentModel(unittest.TestCase):
    def test_opposite_corners_of_the_map_retrieve_different_heroes(self):
        c = fresh()
        xs = [r['x'] for r in engine.q(c, 'MATCH (e:Embedding {model: "whyform-latent-in"}) RETURN e.x AS x')]
        left = engine.design_at(c, 'daybreak-bar', 'student', min(xs), 0)
        right = engine.design_at(c, 'daybreak-bar', 'student', max(xs), 0)
        self.assertNotEqual(left['hero']['pattern'], right['hero']['pattern'])
        self.assertEqual(len(left['hero']['nearest']), 3)  # three real sections back each pick
        self.assertEqual(left['hero']['model'], 'whyform-latent-in')

    def test_the_us_model_never_retrieves_india_sections(self):
        c = fresh()
        for x, y in ((-1.1, -0.8), (0.6, 0.9), (0, 0)):
            d = engine.design_at(c, 'daybreak-bar-us', 'student', x, y)
            sites = {s for v in d.values() for s in v['example_sites']}
            regions = {r['g'] for r in engine.q(c, 'UNWIND $s AS s MATCH (x:Site {id: s}) RETURN x.region AS g', s=sorted(sites))}
            self.assertTrue(regions <= {'us', 'global'}, regions)

    def test_site_lookup_anchored_on_the_section_gives_the_old_site_for_every_id(self):
        # design_at looks up each nearest section's site starting from the Section ids, not from every Site.
        c = fresh()
        old = 'UNWIND $ids AS i MATCH (x:Site)-[:HAS]->(s:Section {id: i}) RETURN s.id AS id, x.id AS site'
        new = 'MATCH (s:Section) WHERE s.id IN $ids MATCH (s)<-[:HAS]-(x:Site) RETURN s.id AS id, x.id AS site'
        repeats = 0
        for pid, x, y in (('daybreak-bar', -0.8, 0), ('daybreak-bar-us', 0.6, 0.9), ('daybreak-bar-us', 0, 0)):
            d = engine.design_at(c, pid, 'student', x, y)
            ids = [n['id'] for v in d.values() for n in v['nearest']]
            rows = lambda text: sorted((r['id'], r['site']) for r in engine.q(c, text, ids=ids))
            # the old statement repeated a row when two slots shared a nearest section; design_at keys rows by id, so one is enough
            self.assertEqual(rows(new), sorted(set(rows(old))))
            self.assertEqual(len(rows(new)), len(set(ids)))
            repeats += len(ids) - len(set(ids))
            for v in d.values():
                self.assertTrue(all(n['site'] for n in v['nearest']), v)
        self.assertGreater(repeats, 0)  # a section two slots share: the case the old statement repeated

    def test_decoder_returns_technique_probabilities(self):
        dec = engine.decode_at(fresh(), 0, 0, 'us')
        self.assertIn('maximal-density', dec)
        self.assertTrue(all(0 <= v <= 1 for v in dec.values()))


class UsMarket(unittest.TestCase):
    def test_us_lines_use_dollars_and_pay_in_four(self):
        lines = engine.lines(fresh(), 'daybreak-bar-us')
        self.assertEqual(lines['hero.price'], '$32 (was $40)')
        self.assertEqual(lines['offer.shipping'], 'Shipping $6 (free over $35)')
        self.assertEqual(lines['pricing.emi'], 'Or 4 interest-free payments of $9.50')
        self.assertIn('"priceCurrency": "USD"', lines['jsonld.offer'])


class FactsReshapeThePage(unittest.TestCase):
    def test_ghee_reaches_milk_only_through_the_taxonomy(self):
        c = fresh()
        self.assertEqual(engine.conflicts(c, 'daybreak-bar', 'allergy-parent'), [])
        engine.edit(c, 'daybreak-bar', {'swap': 'en:coconut-oil', 'with': 'en:ghee'})
        self.assertEqual(engine.conflicts(c, 'daybreak-bar', 'allergy-parent', hops=0), [])  # one hop sees nothing
        deep = engine.conflicts(c, 'daybreak-bar', 'allergy-parent')
        self.assertEqual(deep[0]['allergen'], 'en:milk')
        self.assertEqual(deep[0]['path'][-4:], ['en:ghee', 'en:butterfat', 'en:milkfat', 'en:dairy'])

    def test_a_recipe_change_restructures_the_page_for_this_reader(self):
        c = fresh()
        before = [s['concern'] for s in engine.page_plan(c, 'daybreak-bar', 'allergy-parent')]
        engine.edit(c, 'daybreak-bar', {'swap': 'en:coconut-oil', 'with': 'en:ghee'})
        plan = engine.page_plan(c, 'daybreak-bar', 'allergy-parent')
        after = [s['concern'] for s in plan]
        self.assertEqual(after[0], 'allergy')
        self.assertIn('warning', plan[0])
        self.assertLess(after.index('diet') if 'diet' in after else 99, 99)
        self.assertGreater(after.index('diet'), before.index('diet'))  # no longer vegan: diet sinks
        self.assertNotEqual(before, after)
        student = [s['concern'] for s in engine.page_plan(c, 'daybreak-bar', 'student')]
        self.assertEqual(student[0], 'price')  # a reader who avoids nothing is not warned


    def test_us_whey_isolate_reaches_milk_two_levels_up(self):
        c = fresh()
        engine.edit(c, 'daybreak-bar-us', {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        self.assertEqual(engine.conflicts(c, 'daybreak-bar-us', 'allergy-parent', hops=0), [])
        deep = engine.conflicts(c, 'daybreak-bar-us', 'allergy-parent', hops=8)
        self.assertEqual(deep[0]['path'][-3:], ['en:whey-protein-isolate', 'en:whey-protein', 'en:milk-proteins'])
        plan = engine.page_plan(c, 'daybreak-bar-us', 'allergy-parent')
        self.assertEqual(plan[0]['concern'], 'allergy')
        self.assertIn('warning', plan[0])
        self.assertEqual(engine.lines(c, 'daybreak-bar-us')['faq.allergens'], 'Contains: milk, nuts.')


class Cli(unittest.TestCase):
    def test_unknown_product_names_the_products(self):
        import subprocess, sys
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        env = {k: v for k, v in os.environ.items() if k != 'WHYFORM_RL'}
        r = subprocess.run([sys.executable, '-m', 'whyform', 'show', 'nope'], cwd=root, env=env, capture_output=True, text=True)
        self.assertEqual(r.returncode, 1)
        self.assertEqual(r.stderr.strip(), 'Unknown product nope. Products: daybreak-bar, daybreak-bar-us')

    def test_design_ends_with_the_sources_note(self):
        import subprocess, sys
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        env = {k: v for k, v in os.environ.items() if k != 'WHYFORM_RL'}
        r = subprocess.run([sys.executable, '-m', 'whyform', 'design', 'daybreak-bar-us', 'student'], cwd=root, env=env,
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(r.stdout.strip().splitlines()[-1], 'Sites named here are sources of page structure only. '
                         'No copy or images are used, and there is no affiliation.')


if __name__ == '__main__':
    unittest.main()


class OwnProduct(unittest.TestCase):
    """A person's own product file (the studio's "Use your own product"): checked, flagged, a draft, never demo numbers."""

    def test_sample_file_reads_and_grows(self):
        c = fresh()
        with open(os.path.join(HERE, '..', 'docs', 'data', 'sample-product.json'), encoding='utf-8') as fh:
            text = fh.read()
        p = json.loads(text)
        p['recipe'] = [i for i in p['recipe'] if isinstance(i, str)] + ['en:unicorn-dust']  # the test taxonomy is a cut
        p['approved'] = {'faq.returns': {'value_text': '30-day easy returns.', 'wording': 'Words from a file'}}
        product, flagged = engine.read_product(c, json.dumps(p))
        self.assertEqual(product['id'], engine.OWN)
        self.assertIn('en:unicorn-dust', flagged)
        self.assertNotIn('en:unicorn-dust', product['recipe'])
        self.assertFalse(product['proof']['demo'])
        engine.add_product(c, product)
        self.assertNotIn('Words from a file', engine.lines(c, engine.OWN).values())  # approved wording is not read

    def test_a_product_known_only_by_its_list_says_so(self):
        """As docs/js/claims.js: "listed" in the file is a fact only that product has, and its "no ..." lines
        and its ad say they come from the ingredient list. No other product gains a fact or changes a word."""
        c = fresh()
        with open(os.path.join(HERE, '..', 'docs', 'data', 'sample-product.json'), encoding='utf-8') as fh:
            p = json.load(fh)
        p['recipe'] = [i for i in p['recipe'] if isinstance(i, str)]
        product, _ = engine.read_product(c, json.dumps(p))
        self.assertNotIn('listed', product)
        engine.add_product(c, product)
        plain = engine.lines(c, engine.OWN)
        self.assertNotIn('listed', engine.stored_facts(c, engine.OWN))
        c = fresh()
        product, _ = engine.read_product(c, json.dumps({**p, 'listed': True}))
        engine.add_product(c, product)
        self.assertIs(engine.stored_facts(c, engine.OWN)['listed'], True)
        soft = engine.lines(c, engine.OWN)
        for k, text in plain.items():
            want = re.sub(r'(No (?:dairy|nut) ingredients)', r'\1 listed', text or '').replace(claims.SLOGAN, claims.LISTED)
            if (soft[k] or '') != want:  # an ad part that no longer fits its limit is left out, never cut
                self.assertIn(k, ('ad.diet',), k)
            self.assertNotIn(claims.SLOGAN, soft[k] or '', k)
        self.assertIn('ingredients listed', soft['hero.badges'])
        self.assertNotIn('listed', engine.stored_facts(c, 'daybreak-bar'))

    def test_bad_files_load_nothing(self):
        c = fresh()
        for text, words in (('x' * (engine.OWN_MAX + 1), 'over 64 KB'), ('{', 'not JSON'), ('[]', 'JSON object'),
                            ('{"name": "a", "recipe": ["en:nope"]}', 'None of the ingredients')):
            with self.assertRaisesRegex(ValueError, words + '.*Nothing was loaded.'):
                engine.read_product(c, text)


class Impact(unittest.TestCase):
    def test_one_walk_from_an_allergen_or_ingredient(self):
        c = fresh()
        engine.edit(c, 'daybreak-bar-us', {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'})
        rows = engine.impact(c, 'Allergen', 'en:milk')
        self.assertEqual([r['id'] for r in rows], ['daybreak-bar-us'])
        self.assertIn('faq.allergens', rows[0]['lines'])
        self.assertNotIn('faq.returns', rows[0]['lines'])
        self.assertEqual([r['id'] for r in engine.impact(c, 'Ingredient', 'en:almond')], ['daybreak-bar', 'daybreak-bar-us'])
