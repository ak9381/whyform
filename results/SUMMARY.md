# Eval results: fact and recipe edits on generated lines

Run 2026-12-07, seed 13, `python eval/run_eval.py` (3.8s for both splits). Preregistration: `eval/PREREG.md`.
Raw numbers: `results/eval-heldout.json`, `results/eval-dev.json`.

## Held out (headline): 20 products, 600 edits, 10800 lines scored

| Method | M1 wrong lines left | M2 approved lines needlessly rewritten | M3 facts recomputed (per edit) |
|---|---|---|---|
| find_replace | 1225 | 63 | 0 (0.00) |
| one_hop | 2448 | 498 | 1162 (1.94) |
| regenerate_all | 0 | 2960 | 6000 (10.00) |
| recompute_flat | 0 | 0 | 6000 (10.00) |
| **graph** (Relate) | 0 | 0 | 1661 (2.77) |

Pass rule: **MET**. Graph M1 = 0, M2 = 0; beats each of find_replace, one_hop, regenerate_all by 10x
on M1 or M2: find_replace yes, one_hop yes, regenerate_all yes.
(With graph at 0, "10x" is read as the baseline reaching at least 10.)

M1 / M2 by edit kind:

| Edit kind | edits | find_replace | one_hop | regenerate_all | recompute_flat | graph |
|---|---|---|---|---|---|---|
| recipe | 316 | 537 / 0 | 1885 / 485 | 0 / 1571 | 0 / 0 | 0 / 0 |
| pricing | 195 | 659 / 35 | 563 / 13 | 0 / 887 | 0 / 0 | 0 / 0 |
| proof_rival | 89 | 29 / 28 | 0 / 0 | 0 / 502 | 0 / 0 | 0 / 0 |

## Dev: 20 products, 600 edits

| Method | M1 wrong lines left | M2 approved lines needlessly rewritten | M3 facts recomputed (per edit) |
|---|---|---|---|
| find_replace | 1154 | 49 | 0 (0.00) |
| one_hop | 2534 | 444 | 1155 (1.93) |
| regenerate_all | 0 | 2495 | 6000 (10.00) |
| recompute_flat | 0 | 0 | 6000 (10.00) |
| **graph** (Relate) | 0 | 0 | 1678 (2.80) |

Pass rule on dev: **MET**.

| Edit kind | edits | find_replace | one_hop | regenerate_all | recompute_flat | graph |
|---|---|---|---|---|---|---|
| recipe | 311 | 476 / 0 | 1965 / 434 | 0 / 1325 | 0 / 0 | 0 / 0 |
| pricing | 195 | 655 / 17 | 569 / 10 | 0 / 744 | 0 / 0 | 0 / 0 |
| proof_rival | 94 | 23 / 32 | 0 / 0 | 0 / 426 | 0 / 0 | 0 / 0 |

## What the numbers say

- **recompute_flat also reaches 0 / 0 on computable facts.** It is the same nearest-ancestor walk and the same formulas
  in plain Python, recomputing every derived fact and diffing. Every fact in this eval is computable, so it ties the graph
  on M1 and M2 by construction; it is also the ground truth. What the graph adds: it recomputes only the reachable facts
  (M3 2.77 per edit vs 10), it returns the path
  that explains each rewritten line (`recipe -> en:ghee -> en:butterfat -> en:milkfat -> en:dairy -> faq.allergens`),
  and the recipe, the taxonomy, the formulas and the lines are one queryable store instead of code.
- find_replace leaves derived lines wrong (sale price, savings, EMI, every allergen and diet line after a recipe edit).
- one_hop misses allergens and diet facts that sit on an ancestor (ghee carries no allergen itself; dairy, three hops up, does).
- regenerate_all is never wrong but throws away every approved wording it touches.
- "Non-computable facts" (prereg): this engine has none that are derived by a written edge. The closest are the hand-entered
  base facts with written USES edges (review count, review average, rival price), shown as `proof_rival` above. Methods 4 and 5
  both score M1 = 0 there, so the prereg's separate non-computable comparison is trivially a tie in this build.

## What is real and what is synthetic

- Real: the Open Food Facts ingredient taxonomy (`data/off/ingredients.txt`, 40 common snack ingredient ids
  from it, Indian ones included: ghee, paneer, jaggery, chickpea flour (besan), finger millet (ragi), cardamom, yogurt);
  the engine (`whyform/engine.py`, `whyform/claims.py`, `whyform/pricing.py`) running on Relate 1.5.0 in memory.
- Synthetic: the 40 products (recipes, parts, prices, reviews, rivals), the 30 edits each, which 30% of lines are
  approved, and their custom wording. Ground truth is this script's own plain-Python full recompute, so it inherits the
  engine's rules (nearest ancestor wins; an ingredient with no vegan value makes the product "maybe").
- Each method starts each edit from the true lines; errors do not compound across edits. Approved lines that were
  rightly rewritten are re-approved in new wording, so about 30% of lines stay approved throughout.
- OFF data is crowd-sourced. An allergen missing in OFF is missing here too. Output is a draft for human approval.
