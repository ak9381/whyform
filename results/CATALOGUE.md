# Catalogue eval: taxonomy and supplier changes across 1000 real bars

Run 2026-12-07, seed 13, `python eval/run_catalogue.py` (30s on an 8 GB laptop). Preregistration: `eval/PREREG-catalogue.md`. Raw numbers: `results/catalogue.json`.

Data: 1000 Open Food Facts cereal and energy bars (Open Food Facts Search-a-licious API, categories cereal-bars, energy-bars, fetched 2026-12-07, ODbL 1.0 (database), DbCL 1.0 (contents)). Recipes are real. The 20 shared supplier parts are **synthetic links on real products** (seed 13, ids listed by 2% to 15% of the 1000 products).

Changes: n = 200 (34 set_allergen, 33 clear_allergen, 33 flip_vegan, 100 supplier), sampled once at 1000 and reused at every size. Each change is applied alone, scored against a full Python recompute, then undone. Lines scored per product: 8 (hero.badges, hero.tagline, faq.allergens, faq.vegan, ad.diet, seo.title, jsonld.diet, aeo.answer).

## 100 products, n = 200 changes, 160000 line checks

| Method | C1 wrong lines left | products recomputed (per change) | p50 ms | p95 ms |
|---|---|---|---|---|
| **graph** (Relate) | 0 | 1145 (5.72) | 4.34 | 11.76 |
| (a) per-product trigger | 1037 | 448 (2.24) | 0.01 | 0.63 |
| (b) one-hop index | 726 | 696 (3.48) | 0.28 | 0.72 |
| (c) full flat recompute | 0 | 20000 (100.0) | 3.12 | 3.24 |

## 300 products, n = 200 changes, 480000 line checks

| Method | C1 wrong lines left | products recomputed (per change) | p50 ms | p95 ms |
|---|---|---|---|---|
| **graph** (Relate) | 0 | 3275 (16.38) | 6.04 | 27.72 |
| (a) per-product trigger | 3002 | 1315 (6.58) | 0.04 | 1.18 |
| (b) one-hop index | 2063 | 1996 (9.98) | 0.5 | 1.33 |
| (c) full flat recompute | 0 | 60000 (300.0) | 6.05 | 6.41 |

## 1000 products, n = 200 changes, 1600000 line checks

| Method | C1 wrong lines left | products recomputed (per change) | p50 ms | p95 ms |
|---|---|---|---|---|
| **graph** (Relate) | 0 | 10822 (54.11) | 12.08 | 99.09 |
| (a) per-product trigger | 10044 | 4323 (21.61) | 0.13 | 2.41 |
| (b) one-hop index | 6856 | 6552 (32.76) | 1.04 | 2.64 |
| (c) full flat recompute | 0 | 200000 (1000.0) | 14.63 | 16.01 |

Times are Python wall time per change (n = 200 each). Graph time covers `apply`, `touched`, `facts` and `lines` in Relate 1.5.0 (Python); the flat methods are timed on lookup, recompute and render. 

## By change kind, at 1000 products

| Kind | n | graph wrong / recomputed | (a) | (b) | (c) |
|---|---|---|---|---|---|
| set_allergen | 34 | 0 / 2908 | 4267 / 0 | 2436 / 716 | 0 / 34000 |
| clear_allergen | 33 | 0 / 2219 | 4465 / 0 | 3798 / 677 | 0 / 33000 |
| flip_vegan | 33 | 0 / 1372 | 1312 / 0 | 622 / 836 | 0 / 33000 |
| supplier | 100 | 0 / 4323 | 0 / 4323 | 0 / 4323 | 0 / 100000 |

## C3 cause naming (reported only), at 1000 products

40 batches of 5 consecutive changes, n = 11138 changed lines. A line scores when the method names at least one true cause (leave one out) and no false one. A method names change k for a line when it would recompute the product for k and k moves a property the line reads (a supplier swap moves all three).

(e) flat per change (added after the round 4 review, a stronger baseline): one full flat recompute per change in the batch, each applied alone from the base, naming the changes whose single-change diff moves the line. Cost is products recomputed per batch (finding which lines moved in the batch also needs one more full recompute for every flat method; not counted).

| Method | lines scored | share | products recomputed per batch |
|---|---|---|---|
| **graph** (Relate) | 9770 / 11138 | 0.877 | 229.7 |
| (a) per-product trigger | 2141 / 11138 | 0.192 | 100.0 |
| (b) one-hop index | 5082 / 11138 | 0.456 | 148.6 |
| (c) full flat recompute | 0 / 11138 | 0.0 | 1000.0 |
| (e) flat per change | 11005 / 11138 | 0.988 | 5000.0 |

## Real-data one-hop miss rate (reported only)

Over n = 905 products with declared allergens and `src: original`, n = 2268 declared allergens: an ingredient-only lookup misses 1436 (63.3%); the full taxonomy walk misses 490 (21.6%).

Ties (equal-depth ancestors with different values, broken alphabetically): 3 ingredient-property pairs used by the 1000 products (en:concentrated-grape-juice ve, en:concentrated-grape-juice vg, fr:chocolat-noir-de-couverture vg).

## Pass rule

1. Graph C1 = 0 at 1000: **MET** (0 wrong lines, n = 200 changes).
2. (a) leaves at least 10x the graph (at least 10 with the graph at 0): **MET** (10044). (b): **MET** (6856).
3. Graph recomputes at most 10% of what (c) recomputes at 1000: **MET** (10822 of 200000, 5.4%).
4. Graph p50 under 200 ms in Relate WASM (Node 22) at 1,000: **MET** (19.29 ms p50, 178.87 ms p95, n = 200 changes on 1000 products, Node v22.23.4, 2026-12-07, `node scripts/bench_catalogue.mjs`; the 497.7 ms catalogue load is not in p50; raw numbers in `results/catalogue-browser.json`). In the studio tab the demo button (31 products) read 18 to 130 ms over n = 9 presses in Chrome on the 8 GB laptop on 2026-12-07: it times the same span (apply, touched, facts, lines) on a live page, so it differs from the Node p50.

Pass rule: **MET** (all four clauses MET).

## Stated limits

- (c) ties with the graph on C1. The graph's win over (c) is cost (products recomputed), not correctness. In Python wall time the graph is slower than (c) at p95 at every size (11.76 vs 3.24, 27.72 vs 6.41, 99.09 vs 16.01 ms at 100/300/1000 products) and at p50 at 100; its win is products recomputed (5.4% of (c) at 1000), not Python speed.
- (a) and (b) tie on supplier changes (see the by-kind table).
- A hand-built closure table (ancestor to products) would match the graph.
- Open Food Facts data is crowd-sourced. Supplier parts are synthetic links.

## Deviations

- A supplier swap draws its new ingredient from the catalogue vocabulary minus the part's own id (a swap to itself is no change). The prereg does not say.
- The 200 changes are shuffled once (same seed) after sampling, so the C3 batches of 5 consecutive changes mix kinds. Order does not affect C1 or C2 (each change is scored alone).
- In a C3 batch, a later swap on a part already swapped earlier in the batch swaps whatever the part holds by then (otherwise it could not apply).
- C3 needs a rule for which change a method names per line; the rule used is stated in the C3 section. C3 is run at the largest size only.
- 1 of 34 set_allergen changes sets the value the node already has (a no-op), as drawn by the preregistered uniform sampling; it is kept.
- `run()` takes `n_parts` and `band` keywords so the unit test can use a 6-product fixture (whose 2% to 15% band is empty); this run uses the preregistered values (20, 2% to 15%).
- C3 baseline (e) flat per change was added on 2026-12-07 after the round 4 review as a stronger baseline; see the prereg deviations.
- The API's `allergens` field stands in for `allergens_tags` (see the prereg deviations), and the miss rate uses the raw recipe ids (before supplier parts).
- On 2026-12-08 the vegan answer rule changed: it now names only animal-derived ingredients. The baselines' wrong lines and the C3 n moved; the graph's wrong lines (0) and products recomputed did not. See the prereg deviations.
