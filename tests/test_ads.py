"""The two ad lines make a responsive search ad within Google's length limits, in every state the tests reach.
Limits: Google Ads Help, responsive search ads (support.google.com/google-ads/answer/7684791): 3 to 15 headlines of up to
30 characters, 2 to 4 descriptions of up to 90. The JS side is tests/js/ads.test.mjs, against tests/golden/expected.json."""
import itertools
import random
import unittest

from tests.test_engine import fresh
from whyform import engine
from whyform.claims import DESCRIPTION, HEADLINE, ad_parts, render

IN, US = 'daybreak-bar', 'daybreak-bar-us'
DEMO_EDITS = [{'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'}, {'swap': 'en:coconut-oil', 'with': 'en:ghee'},
              {'fact': 'mrp', 'value': 449}, {'fact': 'sale_pct', 'value': 0}, {'fact': 'ship_fee', 'value': 59}]
RECIPE = [{'swap': 'en:coconut-oil', 'with': 'en:ghee'}, {'add': 'en:milk-solids', 'part': 'chocolate chips'}, {'remove': 'en:almond'},
          {'add': 'en:sugar'}, {'swap': 'en:pea-protein', 'with': 'en:whey-protein-isolate'},
          {'swap': 'en:cocoa-butter', 'with': 'en:butterfat', 'part': 'chocolate chips'}]


def random_edits(seed, n=50):
    """n valid edits, seeded: mostly fact values in range, some recipe changes (one that does not apply is refused)."""
    r = random.Random(seed)
    facts = {'mrp': lambda: round(r.uniform(1, 999), r.choice((0, 2))), 'sale_pct': lambda: r.randint(0, 99),
             'code_pct': lambda: r.randint(0, 99), 'ship_threshold': lambda: r.randint(0, 1000), 'ship_fee': lambda: r.randint(0, 100),
             'emi_months': lambda: r.randint(1, 24), 'return_days': lambda: r.randint(0, 90), 'review_avg': lambda: round(r.uniform(0, 5), 1),
             'review_count': lambda: r.randint(0, 500), 'rival_price': lambda: r.randint(1, 999), 'in_stock': lambda: r.random() < 0.5}
    out = []
    for _ in range(n):
        if r.random() < 0.3:
            out.append({'edit': dict(r.choice(RECIPE))})
        else:
            k = r.choice(sorted(facts))
            out.append({'edit': {'fact': k, 'value': facts[k]()}})
    return out


RANDOM = {'in-random-50': (IN, random_edits(22)), 'us-random-50': (US, random_edits(2201))}


def parts(text):
    """Every headline and description in one ad line, unfiltered."""
    h, _, d = (text or '').partition('\n')
    return [x for x in h.split(' | ') if x], [d] if d else []


class AdLimits(unittest.TestCase):
    def within(self, lines, where):
        for cid in ('ad.diet', 'ad.price'):
            heads, descs = parts(lines[cid])
            for h in heads:
                self.assertLessEqual(len(h), HEADLINE, f'{where} {cid} {h!r}')
            for d in descs:
                self.assertLessEqual(len(d), DESCRIPTION, f'{where} {cid} {d!r}')
        ad = ad_parts(lines)
        if ad:  # nothing was filtered: what the ad shows is what the claims wrote
            self.assertEqual(ad['headlines'], parts(lines['ad.diet'])[0] + parts(lines['ad.price'])[0], where)
            self.assertTrue(3 <= len(ad['headlines']) <= 15 and 2 <= len(ad['descriptions']) <= 4, where)

    def test_base_and_each_demo_edit(self):
        for pid in (IN, US):
            c = fresh()
            self.within(engine.lines(c, pid), f'{pid} base')
            self.assertIsNotNone(ad_parts(engine.lines(c, pid)), pid)
            for e in DEMO_EDITS:
                c = fresh()
                try:
                    engine.edit(c, pid, e)
                except ValueError:
                    continue
                self.within(engine.lines(c, pid), f'{pid} {e}')

    def test_50_seeded_random_edits(self):
        for name, (pid, steps) in RANDOM.items():
            c = fresh()
            for i, s in enumerate(steps):
                try:
                    engine.edit(c, pid, s['edit'])
                except ValueError:
                    pass
                self.within(engine.lines(c, pid), f'{name} step {i}')

    def test_every_fact_combination(self):
        """The ad lines read only these facts, so this covers every product, market and edit state."""
        al = ['en:milk', 'en:nuts', 'en:peanuts', 'en:gluten']
        for vegan, gf, ships, days, n in itertools.product(('yes', 'no', 'maybe'), (True, False), (True, False), (0, 30, 10 ** 60),
                                                           range(4 + 1)):
            for a in itertools.combinations(al, n):
                for pct in range(0, 100):
                    f = {'vegan': vegan, 'allergens': list(a), 'certified_gluten_free': gf, 'savings_pct': pct, 'ships_free': ships,
                         'return_days': days}
                    self.within({cid: render(cid, f, 'X') for cid in ('ad.diet', 'ad.price')}, f)

    def test_too_few_lines_and_over_limit_wording(self):
        f = {'vegan': 'no', 'allergens': ['en:milk', 'en:nuts'], 'certified_gluten_free': False, 'savings_pct': 0, 'ships_free': True,
             'return_days': 30}
        self.assertIsNone(render('ad.diet', f, 'X'))
        self.assertIsNone(ad_parts({cid: render(cid, f, 'X') for cid in ('ad.diet', 'ad.price')}))
        long = 'Our bar is the best bar you can buy anywhere | Vegan\n' + 'x' * 91
        ad = ad_parts({'ad.diet': long, 'ad.price': '20% off today. Ships free\n20% off today. Ships free.'})
        self.assertIsNone(ad)  # 2 headlines that fit and 1 description: not enough for an ad
        ad = ad_parts({'ad.diet': 'Vegan | Gluten-free | ' + 'y' * 31 + '\nVegan. Gluten-free.', 'ad.price': 'Ships free\nShips free.'})
        self.assertEqual(ad['headlines'], ['Vegan', 'Gluten-free', 'Ships free'])

    def test_us_demo_ad(self):
        ad = ad_parts(engine.lines(fresh(), US))
        self.assertEqual(ad, {'headlines': ['Vegan. No dairy ingredients', 'Gluten-free', '20% off today'],
                              'descriptions': ['Vegan. No dairy ingredients. Gluten-free. Snack without the guesswork.', '20% off today. 30-day easy returns.']})

    def test_description_2_is_not_headline_3(self):
        """Description 2 adds the stated return policy; with no returns it falls back to the offer alone."""
        f = {'savings_pct': 20, 'ships_free': True, 'return_days': 30}
        self.assertEqual(render('ad.price', f, 'X'), '20% off today. Ships free\n20% off today. Ships free. 30-day easy returns.')
        self.assertEqual(render('ad.price', dict(f, return_days=0), 'X'), '20% off today. Ships free\n20% off today. Ships free.')


if __name__ == '__main__':
    unittest.main()
