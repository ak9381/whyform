# Preregistration: fact and recipe edits on generated lines

Written 7 Dec 2026, before the eval code (`eval/run_eval.py`). Adapted from the project's v13 preregistration and the
7 Dec food spike to what this repo actually runs; the metrics and the pass rule are unchanged. Differences from v13:
products are synthetic food products, not pages from the 115-site store; there is no bundle % fact; and the engine has
no derived non-computable facts (v13's "dispatch date -> gift-ready"), so review and rival facts, which are hand-entered
and reach lines only through written USES edges, stand in for them.

## Data
- 40 synthetic products built by the Whyform engine (`whyform/engine.py`) in an in-memory Relate store loaded from the
  full Open Food Facts ingredient taxonomy (`data/off/ingredients.txt`). Split 20 dev / 20 held out with a fixed seed.
  Only held-out numbers are the headline.
- Each product: a recipe of real OFF ingredient ids from a pool of about 40 common snack ingredients (Indian ones
  included where the taxonomy has them), with 1 or 2 nested parts; base pricing facts (MRP, sale %, code %, ship
  threshold, ship fee, EMI months, return days); review average and count; a rival with its own recipe for about half.
- Every line the engine writes counts as a claim (page, ads, SEO, schema, AEO, email: 18 per product).
- 30% of lines marked approved with custom human wording.
- 30 edits per product (seeded): ingredient swap, add and remove (top level or inside a part), pricing fact edits, and
  review/rival fact edits. 600 held-out edits.

## Methods
1. find_replace (today): replace the edited text (old value, or ingredient name) where it appears; leave derived lines.
2. regenerate_all (today): re-render every line, which discards approved wording.
3. one_hop (today, partial tooling): an ingredient's own properties only; a fact edit recomputes only the facts read
   straight from it.
4. recompute_flat (fair flat; published, not a target to beat): full recompute in plain Python with the full ancestor
   walk, then diff.
5. graph (Relate): `engine.edit` walks `DERIVES_FROM*` from a fact edit, or `CONTAINS*` then `IS_A*` for a recipe
   edit, recomputes the reachable facts, diffs, and re-renders lines whose facts changed.

## Metrics
- M1 wrong lines left after the edit (truth: full recompute).
- M2 approved lines needlessly rewritten (the line still reads true, but its approved wording was replaced).
- M3 facts recomputed (cost; graph should recompute fewer than a full recompute).

## Pass rule (headline claim)
graph has M1 = 0 and M2 = 0 on held-out products AND beats each of methods 1 to 3 on M1 or M2 by at least 10x (with
graph at 0, the baseline must reach at least 10). Report method 4 next to it, with the sentence: "recompute_flat also
reaches 0/0 on computable facts; the graph adds scoping, the why path and non-computable facts". On non-computable
facts, report M1 for methods 4 and 5 separately.

## Publish everything
All runs, dev and held-out, including failures, go in `results/`.


---
Note on references (added 7 Dec 2026, after the run; the text above is unchanged): "v13 preregistration" and "the food spike" refer to earlier drafts by the author on the same day, not in this repo, which this file adapts. The preregistration and `eval/run_eval.py` were committed together in `64f5df0`.

---
Deviation (added 7 Dec 2026, after QA wave 1; the text above is unchanged): three claim rules changed in the engine
after a QA review, and the eval was rerun once with them. (1) A line with no discount is hidden: no "You save" line,
no "x% off" ad or subject when savings are 0, and no "was" price unless the old price is higher. (2) "Gluten-free" (badge,
title, schema, keywords) now needs no gluten in the walk and the product's own certified_gluten_free fact; the eval's
synthetic products carry none, so they never claim it. (3) `engine.food_facts` breaks equal-depth ties alphabetically,
as `catalogue.facts` and the browser engine do. The truth in this script uses the same renderer, so graph M1 and M2 stay
0. Because hidden lines skip the approval draw, the seeded edit sequence also shifted (313/200/87 recipe/pricing/proof
edits became 316/195/89). Held-out moved: find_replace M1 1,208 -> 1,225 and M2 60 -> 63; one_hop M1 2,562 -> 2,448,
M2 555 -> 498, M3 1,163 -> 1,162; regenerate_all M2 3,060 -> 2,960; graph M3 1,652 -> 1,661. The pass rule is still met.
Old numbers are in git history (`results/eval-heldout.json` before this change).

---
Deviation (added 7 Dec 2026, after QA sweep 2; the text above is unchanged): the engine gained one line, `hero.tagline`
(it reads the vegan fact: "Nothing in it comes from an animal." or "Made with an animal ingredient."), so the product
page tagline can no longer outlive a recipe change, and allergen ids in lines now read as words ("sesame seeds"). The eval
was rerun once. Each product now has 19 lines, not 18 (lines scored 10,800 -> 11,400). The extra line enters the seeded
approval draw, so the edit sequence shifted (316/195/89 recipe/pricing/proof edits became 308/208/84). Held-out moved:
find_replace M1 1,225 -> 1,203 and M2 63 -> 68; one_hop M1 2,448 -> 2,284, M2 498 -> 428, M3 1,162 -> 1,160;
regenerate_all M2 2,960 -> 3,233; graph M3 1,661 -> 1,678 (27.7% -> 28.0% of the flat recompute). Graph M1 and M2 stay
0 and the pass rule is still met. Old numbers are in git history.

---
Deviation (added 7 Dec 2026, after QA sweep 4; the text above is unchanged): three wording changes. The free-from badges
read "No dairy ingredients" and "No nut ingredients" (was "Dairy-free" and "Nut-free"): the graph holds the recipe, not
cross-contact facts. `aeo.answer` gives only animal-derived allergens as the reason for "No" (was every allergen). The
product name became an editable fact (`name`) that three lines use; no eval edit changes it. The eval was rerun once.
Lines scored, edits and the seeded approval draw are unchanged. The `aeo.answer` rule means fewer lines have to change
(1,283 -> 1,227 held-out), so the baselines moved: find_replace M1 1,203 -> 1,147 and M2 68 -> 69; one_hop M1
2,284 -> 2,212 and M2 428 -> 420; regenerate_all M2 3,233 -> 3,247. Graph M1 and M2 stay 0, graph M3 stays 1,678, and
the pass rule is still met. Old numbers are in git history.

Correction (added 8 Dec 2026): the QA sweep 4 note above says "added 7 Dec 2026"; it was committed on 8 Dec 2026 (IST), and the
vegan answer rule changed that day. Nothing else in it changes.

---
Deviation (added 8 Dec 2026, Task 30; the text above is unchanged): `ad.price` description 2 used to repeat headline 3
("20% off today."). It now adds the stated return policy from the `return_days` fact ("20% off today. 30-day easy
returns."), so the line uses `savings_pct`, `ships_free` and `return_days`. The eval was rerun once. Lines scored (11,400),
edits (600) and the seeded approval draw are unchanged. More lines have to change (held-out 1,227 -> 1,259, dev
1,143 -> 1,172), so the baselines moved: held-out find_replace M1 1,147 -> 1,148 and regenerate_all M2 3,247 -> 3,237;
dev find_replace M1 1,072 -> 1,074 and regenerate_all M2 2,661 -> 2,651. Graph M1 and M2 stay 0, graph M3 stays 1,678
held-out and 1,706 dev, and the pass rule is still met on both splits. Old numbers are in git history.

A 20th line, trust.sources, was added on 8 Dec. It is outside both evaluations' line sets. It is a template line in
`data/packs/food.claims.json`, not a code render in `CLAIMS`, and this eval scores the 19 lines in `CLAIMS` only.
