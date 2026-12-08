# Results in full

The README keeps the headlines. This file keeps every table, the dated notes and the caveats. Every number here is copied from a json file in `results/`, and `tests/test_docs.py` checks that it still matches. `bash repro.sh` reruns all four evaluations.

Each evaluation states its tie or its miss.

On 7 Dec the page tagline became a line like every other, built from the recipe, so each product now has 19 lines in the held-out eval and 8 in the catalogue eval, and both were rerun once; the counts that moved are listed in the dated notes at the end of `eval/PREREG.md` and `eval/PREREG-catalogue.md`.

### 1. Held-out edits (n = 600 edits, run 2026-12-08)

`eval/PREREG.md` states the metrics and pass rule; it was written before the evaluation code, and both landed in the same commit (`64f5df0`), so git alone cannot prove the order. Rerun: `python eval/run_eval.py` (about four seconds). Raw numbers: `results/eval-heldout.json`. Held out: 20 synthetic products built from real Open Food Facts ingredient ids, 600 edits (ingredient swaps, additions, removals, price, review and rival changes), 19 lines each, 30% of lines approved with custom wording.

| Method | Wrong lines left | Approved lines rewritten for nothing | Facts recomputed (all 600 edits) |
|---|---|---|---|
| Find and replace | 1,148 | 69 | 0 |
| One-hop lookup | 2,212 | 420 | 1,160 |
| Regenerate everything | 0 | 3,237 | 6,000 |
| Recompute every fact, then diff (flat script) | 0 | 0 | 6,000 |
| **Whyform on Relate** | **0** | **0** | **1,678** |

Read it honestly: the flat recompute-and-diff script ties on correctness, because these facts can all be computed. The graph recomputes about a quarter as much (28.0%), returns the path for every change, and is one store you can query. On 8 Dec the vegan answer rule changed (it now names only animal-derived ingredients), so the baselines' counts moved and the graph's did not. Later on 8 Dec the price ad's second description gained the stated return policy, so that line now also reads the return days, and the baselines moved again by a few lines; see the dated notes at the end of `eval/PREREG.md`. A 20th line, the Sources line, is a template line in the claim pack and is outside both evaluations. In the Open Food Facts taxonomy, 1,386 of 1,462 allergen facts (94.8%) and 1,457 of 1,560 not-vegan facts (93.4%) sit only on an ancestor (`python scripts/taxonomy_depth.py`), which is why the one-hop lookup misses so much. Pass rule: **met**. Full tables: `results/SUMMARY.md`.

### 2. A catalogue of real bars (n = 200 changes on 1,000 products, run 2026-12-07)

`eval/PREREG-catalogue.md` states the clauses. 1,000 real cereal and energy bars from Open Food Facts, with real recipes. Twenty shared supplier parts are synthetic links on those real products. Each change (an allergen set or cleared on a taxonomy node, a vegan flag flipped, a supplier swapping its ingredient) is applied alone, scored against a full recompute, then undone. Eight lines per product. Rerun: `python eval/run_catalogue.py`. Raw numbers: `results/catalogue.json`; full tables, C3 and deviations: `results/CATALOGUE.md`.

| Method | Wrong lines left | Products recomputed (200 changes) |
|---|---|---|
| (a) Per-product trigger | 10,044 | 4,323 |
| (b) One-hop index | 6,856 | 6,552 |
| (c) Full flat recompute | 0 | 200,000 |
| **Whyform on Relate** | **0** | **10,822** |

Read it honestly: (c) ties with the graph on correctness. The graph's win over (c) is cost: it recomputes 5.4% of the products (c) recomputes. In Python wall time the graph is slower than (c) at p95 (99.09 ms against 16.01 ms per change). Why: each change runs one graph traversal in Relate from Python, while (c) is a plain loop over 1,000 products in memory. In Relate WebAssembly (Node 22) the graph's p50 is 19.29 ms per change (n = 200 changes, 1,000 products, `results/catalogue-browser.json`, 2026-12-07). On the real recipes, a one-hop lookup misses 1,436 of 2,268 declared allergens (63.3%, n = 905 products); the taxonomy walk misses 490 (21.6%). 3 ingredient and property pairs have equal-depth ancestors that disagree; ties are broken alphabetically. Pass rule: **met** (all four clauses). On 8 Dec the vegan answer rule changed (it now names only animal-derived ingredients), so the baselines' counts and the C3 n moved; the graph's wrong lines (0) and products recomputed did not. See the dated note at the end of `eval/PREREG-catalogue.md`.

Why the walk misses those 490 (`scripts/miss_causes.py`, `results/miss-causes.json`): 267 come from listed ids that are not in the taxonomy, 39 from taxonomy gaps, and 184 from declared tags with no source in the taxonomy (label-only text such as fr:avoine).

**Which change caused each rewritten line (C3, reported only, same run).** The 200 changes are taken in 40 batches of 5 consecutive changes. Over the 40 batches, n = 11,138 lines are rewritten across the 1,000 products. A line counts when the method names at least one change that really caused it and none that did not (true causes found by leaving one change out). The naming rule and the flat-per-change baseline were added after the preregistration; both are listed under Deviations in `results/CATALOGUE.md` and `eval/PREREG-catalogue.md`.

In batches of 5 changes, the graph names the correct cause for 87.7% of rewritten lines (9,770 of 11,138, n = 40 batches, 2026-12-07); the one-hop index 45.6%; the full flat recompute 0.0%. A full flat recompute keeps no link from a line to the change behind it, so it names no cause. Running the flat recompute once per change, each change alone from the base, names the correct cause for 98.8% (11,005 of 11,138), more than the graph, at 5,000 products recomputed per batch against the graph's 229.7. Against that baseline the graph wins on cost (about 22 times fewer products recomputed), not on accuracy.

More tables (by change kind, every size, timings, the miss causes, C3 for every method): `results/SUMMARY.md` and `results/CATALOGUE.md`.

### 3. FDA recall replay (n = 40 records, 26 recall events, run 2026-12-08)

`eval/PREREG-recalls.md` states the funnel and the pass rule, and was committed before the replay code. The data are 1,574 openFDA food enforcement records (snapshot of 2026-12-07). Rerun: `python eval/run_recalls.py` (offline, about a second). Raw numbers: `results/recalls.json`; every record by recall number, its matched tokens, the paths and the miss list: `results/RECALLS.md`. No FDA text is reproduced; look up any record by its number.

- 1,574 records (708 events) say "undeclared". 432 records (182 events) name milk, sulphite recalls left out.
- 48 records (31 events) print an ingredient list. 8 of them already print the word milk, so the label may be a corrected one. They are reported apart.
- That leaves 40 records (26 events), the denominator.
- The walk derives the allergen FDA says was undeclared in 20 records (12 events). One hop derives it in 0 records (0 events).
- 20 misses: in 18 no printed token mapped to a milk source, in 2 a milk source token did not map.

Pass rule: **pass** (the walk in at least 40% of records and one hop in under 10%). The pilot of 7 Dec, seen before the preregistration, is disclosed in `results/RECALLS.md`. Read it narrowly: 17 of the 20 walk paths go through butter, which the taxonomy files under dairy. A walk can only reach milk when a milk source was printed; no graph sees an ingredient that was never written down. The studio labels it: "A real FDA recall record, shown by recall number, to show the walk. Not a label check." The example by the fixed rule is recall F-0926-2023 (Class II; no Class I record had a path of two or more hops). FDA names undeclared milk, and the printed list has cream cheese:

```
en:cream-cheese -> en:cheese -> en:dairy -> carries en:milk
```

The wheat, egg and tree nut tables are secondary and change no pass rule: the walk derives none of them in the records that count (row 5). A list that says "flour" reaches no gluten in this taxonomy.

### 4. Builder harness (fixture runs, run 2026-12-08)

`eval/PREREG-builder.md` governs it. The owner's real run, `food-001`, is not committed yet, so these numbers come from the committed fixture runs (hand-written responses, approvals by a script). `python eval/run_builder.py` reruns unchanged once it is. Citation precision as preregistered: **fail**, 19,050 of 19,118 imported facts in `whyform.rl` confirmed (99.64%), because 68 `IS_A` edges cite a line that names the parent by a synonym. Under a rule added after seeing the data (dated note), 19,118 of 19,118; the builder's check runs under that rule, so these edges do not block the owner's run. Seeded faults: the check as first built caught 1 of 12. A revised check caught 12 of 12 in a blind retest with new targets fixed in a dated note before the run (and 12 of 12 on the first faults after the rewrite, which is not evidence). Some of its rules compare with the importer's own output, so they cannot catch an importer fault. Two offline rebuilds give the committed export, and both fixture runs replay byte for byte. Spent on model calls so far: 0.00 dollars. Details: `results/BUILDER.md`.
