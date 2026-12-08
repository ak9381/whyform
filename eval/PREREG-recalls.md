# Preregistration: the FDA recall replay

Written 8 Dec 2026, before any replay code exists in this repo. This file is append-only after its commit. Any later change is a dated note at the end.

## 1. Disclosure

The pilot numbers below were seen before this file was written. They are exploratory, not a result.

- On 7 Dec 2026 a throwaway script, not in this repo, pulled the openFDA food enforcement records with "undeclared" in the reason (report date 2023 to 2026).
- It kept records whose product description had an "Ingredients:" list and whose reason named an allergen. It split the list into tokens and mapped them to ids with the English names in `data/off/ingredients.txt`, read by `whyform.off.parse`.
- It used its own one-hop definition: the token's own `allergens` tag. That is close to the repo's ingredient-only lookup but was not the repo's code.
- Milk: 436 undeclared-milk records since 2023. 41 had a printed list. The walk found milk in 24 of 41 records (14 recall events). One hop found it in 0.
- All allergens: 150 records, 181 record and allergen pairs. One hop found 5, the walk 42. 1,400 of 2,123 tokens (66%) mapped.
- Some pilot hits were false credits. Tree nut hits reached the category "nuts" through a different nut than the one FDA named. One crustacean hit was a sulphite recall. Sections 4 and 5 exclude both kinds.
- The rerun below uses the repo's own functions on the data the builder imports, so its numbers may differ from the pilot's.

## 2. Data

- Source: openFDA food enforcement. `report_date` from 2023-01-01 to 2026-11-25. `reason_for_recall` contains "undeclared".
- The builder (Task 29) imports a committed snapshot as `Recall` nodes with the `openfda_enforcement` parser. The snapshot's sha256 is recorded with it. Every fact keeps its source.
- Expected about 1,574 records. The real count is whatever the snapshot holds. The replay reads only the imported `Recall` nodes. It makes no network call.
- Fields used: `recall_number`, `event_id`, `reason_for_recall`, `product_description`.
- Taxonomy: `data/off/ingredients.txt`, sha256 `89402aa615dc7647b370f64d9199941302a74e557fa2ed11af7e5f93cd64313b`, as loaded into the Relate graph. If the build pins a newer file, the replay uses that file and the report prints its sha256.

## 3. The printed list

- The list is the text after the first case-insensitive "ingredients:" in `product_description`. It ends at the first case-insensitive "contains:", "allergens:", "net wt" or "upc", or at the end of the text.
- A record with no "ingredients:" has no printed list.
- Tokens: split on commas and semicolons that are outside parentheses. A parenthesised sub-list is split the same way and its tokens are kept. The text before the parenthesis is a token too.
- Each token is lowercased and trimmed. Percentages, asterisks and trailing full stops are removed.
- Mapping: a token maps when `whyform.off.norm('en', token)` equals an English name or synonym of a node in the pinned taxonomy file. Exact match only. No fuzzy match, no model, no hand edits.
- A record has a mapped list when at least one token maps.

## 4. Which allergen FDA says was undeclared

- An allergen counts for a record when one of its words appears in `reason_for_recall` as a whole word, ignoring case.
- Milk: milk, whey, casein, caseinate, butter, cream, cheese, dairy, lactose. Taxonomy value `en:milk`.
- Wheat: wheat. Taxonomy value `en:gluten`.
- Egg: egg, eggs. Taxonomy value `en:eggs`.
- Tree nuts: scored only when the reason names the specific nut and the walk reaches that nut's own node. The nut's own node is the node whose English name or synonym is the nut word in the reason. A walk that reaches only the category `en:nuts` is not a catch.
- Sulphites: a record whose reason contains "sulfite" or "sulphite" (any form) is excluded from every count except the first funnel row.

## 5. Methods

Both methods are the repo's own, the ones behind the 63.3% and 21.6% figures. Both live in `eval/run_catalogue.py`, function `miss_rate`, on the `Model` built from the graph with `TAX_Q`.

- One hop: the mapped ingredient's own `allergens` property, `m.tax[id]['al']`, split on commas. This is the `own` set in `miss_rate`. No parent is read.
- Walk: `nearest(m, id, memo)`. For each property it takes the nearest node within 8 IS-A hops that carries it. At equal depth the alphabetically smallest value wins. This is the `walk` set in `miss_rate`.
- A record's set is the union over its distinct mapped token ids.
- A catch: the allergen's taxonomy value (section 4) is in the record's set. For tree nuts, the catch rule in section 4 applies instead.
- If Task 34 must call these functions through a thin wrapper, the wrapper only builds the `Model` and passes ids. It changes no rule.

## 6. Funnel (primary: milk)

Every row is published, counted by record (`recall_number`) and by recall event (`event_id`). The event count is the headline. An event is in a row when at least one of its records is in that row. An event is caught when at least one of its counted records is caught.

1. Records imported with "undeclared" in the reason.
2. Of those, not sulphite records, naming milk (section 4).
3. Of those, with a printed list.
4. Corrected-label guard: of row 3, records whose own printed list has "milk" as a whole token. Reported as a separate row with its own walk and one-hop counts. Left out of every row below and out of the headline. The label shown may be a corrected one.
5. List-bearing milk records: row 3 minus row 4. This is the denominator of the pass rule.
6. Of row 5, with at least one mapped token.
7. Walk derives milk.
8. One hop derives milk.
9. Not derived by the walk, split in two:
   - a milk source token did not map: an unmapped token contains a milk word from section 4;
   - no token mapped to a milk source: every other miss.

The miss list names every record in row 9 by recall number, with FDA's reason text and its sub-row.

Secondary, reported only: wheat and egg, the same funnel. Tree nuts under the section 4 rule. None of these changes the pass rule.

## 7. Predictions

- Walk derives milk in between 15 and 30 of about 41 list-bearing milk records.
- One hop derives milk in under 5.

## 8. Pass rule

Primary metric: the share of list-bearing milk records (row 5) where the walk derives milk, against the same share for one hop. Both are also given by recall event.

Pass rule: the walk derives milk in at least 40% of row 5 records, and one hop in under 10%. Both must hold. Anything else is a fail.

A fail, a tie or a small n is published the same way as a pass.

## 9. Outputs

- `results/recalls.json` and `results/RECALLS.md`.
- Every counted record by recall number, with FDA's reason text quoted, the path the walk took, and the one-hop result.
- The full funnel, the guard row, the miss list and the secondary tables.
- Every number carries its n and the snapshot date.

## 10. Wording

- Say "the walk derives the allergen FDA says was undeclared". Say "built to catch".
- Never "prevents" or "would have prevented". Never "safe".
- Never say in our own words that a label was wrong. The statement about a label is FDA's reason text, quoted, by recall number.
- Recall numbers and FDA's reason text only. No firm or brand names in any published text.

## 11. Limits

- Only about 1 in 10 records carries a printed list.
- A list may be partial or may be a corrected label.
- openFDA says its results should be treated as unvalidated.
- No USDA data. The FSIS recall API refused scripted access in the pilot.
- In the pilot about a third of tokens did not map. Missed mapping counts as a miss, not as an exclusion.
- Reason matching is by whole word. A word such as "butter" can match a phrase like "peanut butter". No exception is added after the fact.
- A walk can reach milk only when the milk source was written in the list. No graph sees an ingredient that was never written down.

## Clarifications before any replay code (8 Dec 2026)

Added after review, before any replay code was written and before any record was read for this eval.

(a) Before word matching, these phrases are removed from the reason text and from product text: peanut butter, nut butter, almond butter, cashew butter, cocoa butter, shea butter, coconut milk, almond milk, soy milk, oat milk, rice milk.
(b) The pass rule is tested on records (row 5). The event counts are the headline in prose and are reported beside the records. If the two disagree, the records decide and both are published.
(c) If row 5 has fewer than 20 records, the result is "inconclusive, n too small". It is published with both rates.
(d) "Milk" as a whole word inside a longer token also counts (for example "skim milk", "nonfat milk"). Matching is always on whole words, never on substrings.
(e) A record "contains a milk word" when a whole-word match exists after step (a). If both sub-rows apply to one record, "a milk source token did not map" wins.
(f) The ingredient list starts after the first "ingredients" token. A colon is optional. Text inside parentheses stays part of the list. If no such token exists, the record has no list.

Note (added 8 Dec 2026; the text above is unchanged): the verbatim openFDA snapshot holds free text, so it is no longer
committed. Its sha256 stays pinned in `data/sources.lock.json`. The replay now reads a committed derived file,
`data/sources/openfda-food-enforcement/derived.json`, made from that snapshot by the same list, token and word rules
(`whyform/sources.py` derive()). The replay was rerun once on it: every count, record and event is unchanged.
`python scripts/fetch_sources.py --fda` re-fetches the snapshot, checks its sha256 and re-derives.
