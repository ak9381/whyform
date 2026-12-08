# Preregistration: taxonomy and supplier changes across a real catalogue

Written 7 Dec 2026, before any catalogue code exists and before any data is fetched. This file is committed alone.
In round 1 the preregistration and the eval code shared a commit (`64f5df0`); this time they do not. Every choice
below is fixed here. Any later change is logged as a dated deviation at the end, and the text above it stays as is.

The question: when one taxonomy node or one shared supplier part changes, which lines across a catalogue of real
products are now wrong, and how much work does each method do to rewrite them?

## Data
- About 1,000 real Open Food Facts cereal and snack bars, fetched from the public search API.
- Recipe: `ingredients_original_tags` when present, else `ingredients_tags` (the product is marked `src: "tags"`).
- Keep only ids that exist as `Ingredient` in the store.
- Keep a product when at least 3 ids are kept and at least 80% of its listed ids are kept.
- Take the first 1,000 kept products by ascending code.
- Sizes 100, 300 and 1,000 are prefixes of a seed 13 shuffle of those 1,000.

## Shared supplier parts
- These are synthetic links on real products, and every output labels them so.
- Sample 20 ids with seed 13 from the ids listed by 2% to 15% of the 1,000 products.
- Each becomes `(:Part {id: 'supplier/<id>'})`. Every product that listed the id links to the part instead.

## Changes
- Seed 13, 200 changes in total. They are sampled once at 1,000 and reused at each size.
- 100 taxonomy changes. Nodes are drawn uniformly from ingredients with at least one catalogue product at or below them.
  - 34 `set_allergen`: the node's own `allergens` becomes one seeded `Allergen` id.
  - 33 `clear_allergen`: drawn from nodes with an own value, which is cleared.
  - 33 `flip_vegan`: `no` becomes `yes`; anything else becomes `no`.
- 100 supplier changes: a seeded part swaps its ingredient for a seeded id from the catalogue vocabulary.
- Each change is applied alone, scored, then undone.

## Lines
- The 7 claims that use only food facts: `hero.badges`, `faq.allergens`, `faq.vegan`, `ad.diet`, `seo.title`,
  `jsonld.diet`, `aeo.answer`.
- All lines are rendered by `whyform.claims.render`.

## Truth
- A plain Python full recompute of every product.
- Per property, the nearest ancestor within 8 hops wins.
- Tie rule at equal depth: the alphabetically smallest value. The graph and the truth both use this rule.
- Report the number of ties.

## Methods
- Graph (Relate): one reverse traversal from the changed node to the products, then recompute only those products.
- (a) Per-product trigger: recomputes a product when a row it references directly changes (recipe rows, parts).
  It never fires on a taxonomy change.
- (b) One-hop inverted index: maps an exact id to the products that list it, directly or in a part, and recomputes those.
- (c) Full flat recompute of every product, then diff.

## Metrics
- C1: wrong lines left after the method rewrites, summed over the 200 changes at 1,000 products.
- C2: products recomputed per change, and wall time (p50, p95), at 100, 300 and 1,000 products.
- C3 (reported only): 40 batches of 5 consecutive changes. A changed line scores when the method names at least one
  true cause and no false one. True causes are found by leave one out. (c) names none.
- Real-data one-hop miss rate (reported only): over products with declared `allergens_tags` and `src: "original"`,
  the share of declared allergens missed by an ingredient-only lookup, and the share missed by the full walk.

## Pass rule (headline claim)
All four must hold:
1. Graph C1 = 0.
2. (a) and (b) each leave at least 10 times more wrong lines than the graph. With the graph at 0, read this as each
   leaving at least 10.
3. The graph recomputes at most 10% of the products that (c) recomputes, at 1,000.
4. Graph p50 is under 200 ms in Relate WASM (Node 22, the same build as the browser) at 1,000.

## Fallbacks
- If the API fails by Tue 8 Dec 13:00 IST: build synthetic recipes from real ingredient ids, label every output as
  synthetic, and drop the miss rate.
- If WASM cannot hold 1,000 products: the browser figure is reported at 300, and the result says so.

## Stated limits
- (c) ties with the graph on C1. The graph's win over (c) is cost, not correctness.
- (a) and (b) should tie on supplier changes.
- A hand-built closure table (ancestor to products) would match the graph.
- Open Food Facts data is crowd-sourced.

## Publish everything
All runs at every size, including failures, go in `results/`.

## Deviations (7 Dec 2026, after the preregistration)
- The Open Food Facts v2 search (`world.openfoodfacts.org/api/v2/search`) now requires a logged-in account, so the
  public Search-a-licious API (`search.openfoodfacts.org/search`, query `categories:"en:<category>"`) was used.
  Every URL is listed in `data/catalogue/bars.json`.
- That API has no `ingredients_original_tags`. It was rebuilt from the parsed `ingredients` tree: every id at every
  nesting level, with no taxonomy parents added. All kept products are therefore `src: "original"`.
- The API's `allergens` field stands in for `allergens_tags`.
- The page budget was raised to reach about 1,000 kept products: 30 pages of cereal bars gave 823, then 7 more
  pages of energy bars (budget 15) brought the union, deduplicated by code, past 1,000. The first 1,000 by
  ascending code were kept as preregistered (821 from the cereal-bar pages, 179 from the energy-bar pages). Protein bars were not reached.

Added 7 Dec 2026, after the run: the eval-stage deviations (change order, C3 batches and naming rule, no-op changes, fixture keywords) are listed under Deviations in `results/CATALOGUE.md`.

Added 7 Dec 2026, after the round 4 review: a stronger C3 baseline, (e) flat per change. It runs the flat recompute
once per change in each batch (each change applied alone from the base state, then diffed against the base) and names
as causes the changes whose single-change diff moves the line. Its C3 share and its cost (products recomputed per
batch) are reported next to the graph in `results/CATALOGUE.md`, whatever they show. It was not preregistered.

Deviation (added 7 Dec 2026, after QA wave 1): "Gluten-free" (hero badge, Google title, ad, schema GlutenFreeDiet) now
needs no gluten in the walk and the product's own certified_gluten_free fact, because a missing gluten tag is not proof
(oats are often cross-contaminated). Real bars carry no such fact, so their drafts never claim it, and a gluten change no
longer flips those four lines. The lines scored per product are the same 7 (`FOOD_LINES` now admits the certificate
fact). The whole eval was rerun once, so every timing is fresh. Moved at 1,000 products: (a) wrong lines 11,737 ->
11,217; (b) 8,390 -> 8,006; graph p95 99.02 -> 97.52 ms, (c) p95 14.8 -> 15.15 ms. C3: changed lines 12,790 -> 12,001;
graph 11,062 -> 10,459 (86.5% -> 87.2%); one-hop 42.9% -> 42.3%; flat per change 12,573 -> 11,852 (98.3% -> 98.8%).
Graph C1 stays 0, products recomputed are unchanged, and all four clauses are still met. The tie rule here was already
alphabetical; the Python demo engine now uses it too.

Deviation (added 7 Dec 2026, after QA sweep 2): a new food-only line, `hero.tagline` (it reads only the vegan fact),
joins `FOOD_LINES`, so the lines scored per product are 8, not 7; allergen ids in lines now read as words, which changes
no comparison. The whole eval was rerun once, so every timing is fresh. Moved at 1,000 products: (a) wrong lines
11,217 -> 11,923; (b) 8,006 -> 8,250; graph p95 97.52 -> 97.41 ms, (c) p95 15.15 -> 17.34 ms. C3: changed lines
12,001 -> 12,922; graph 10,459 -> 11,299 (87.2% -> 87.4%); one-hop 42.3% -> 44.2%; flat per change 11,852 -> 12,768
(98.8%). Graph C1 stays 0, products recomputed are unchanged, and all four clauses are still met. The Relate WASM bench
(`results/catalogue-browser.json`) was not rerun: it measures time, not lines.

Deviation (added 7 Dec 2026, after QA sweep 4): the free-from badges read "No dairy ingredients" and "No nut
ingredients", and `aeo.answer` gives only animal-derived allergens as the reason for "No" (was every allergen). The
product name became a fact that `seo.title` and `aeo.answer` also read, so `FOOD_LINES` admits it: still 8 lines per
product. The whole eval was rerun once, so every timing is fresh. Fewer `aeo.answer` lines move, so at 1,000 products:
(a) wrong lines 11,923 -> 10,044; (b) 8,250 -> 6,856; graph p95 97.41 -> 99.09 ms, (c) p95 17.34 -> 16.01 ms. C3:
changed lines 12,922 -> 11,138; graph 11,299 -> 9,770 (87.4% -> 87.7%); one-hop 44.2% -> 45.6%; flat per change
12,768 -> 11,005 (98.8%). Graph C1 stays 0, products recomputed are unchanged, and all four clauses are still met. The
Relate WASM bench was not rerun: it measures time, not lines.

Correction (added 8 Dec 2026): the QA sweep 4 note above says "added 7 Dec 2026"; it was committed on 8 Dec 2026 (IST), and the
vegan answer rule changed that day. Nothing else in it changes.

Note (added 8 Dec 2026, Task 30): a 20th line, trust.sources, was added on 8 Dec. It is outside both evaluations' line
sets. It is a template line in `data/packs/food.claims.json`, not a code render in `CLAIMS`, and its fact (`sources`)
is not a food fact, so the eight catalogue lines are unchanged. The `ad.price` change of the same day is not a catalogue
line either. This eval was not rerun for it.

Correction (added 8 Dec 2026, Task 30): the note above says this eval was not rerun. It was rerun by `bash repro.sh` after the Task 30 changes, and every count (lines, misses, miss causes, depth) is unchanged; only timings and dates differ.
