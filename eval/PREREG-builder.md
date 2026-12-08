# Preregistration: the builder and its harness

Written 8 Dec 2026, before any builder or harness code exists and before any model is run. This file is committed
alone. It is append-only: any later change is a dated deviation at the end, and the text above it stays as is.

The question: when Claude plans the food graph, the owner approves the plan in the studio, and deterministic import
tools load it, does every imported fact carry a source and a line that a second reader confirms, does the check catch
known faults, and does the run replay offline to the same bytes?

## What is measured
- One real run, `food-001`, with the owner's brief, word for word: "We are a food marketing agency and we want to build
  the domain graph."
- Claude plans the needs, the sources and the mappings. The owner approves, rejects or replaces each source and each
  mapping in the studio. The import tools are deterministic code. The model never writes a fact.
- Provenance model ("shape B"), fixed here:
  - `Ingredient` nodes and `IS_A` and `CARRIES` edges each carry two properties: `src` (the source id) and `line`
    (the line in that source's snapshot where the stating block starts).
  - The Open Food Facts taxonomy source has the short id `off`.
  - `Source`, `Run` and `Approval` nodes are added. `(:Run)-[:DECIDED]->(:Approval)` links a run to its decisions.
  - `CITED_IN` edges exist only for `Recall` nodes. They carry `record`, the FDA recall number.
- A fact is one of: an `Ingredient` node, an `IS_A` edge, a `CARRIES` edge, an `Ingredient` diet property (`vegan`,
  `vegetarian`), or one imported field of a `Recall` node.

## H1. Citation precision (spec 5.1)
- A second, tiny reader checks every imported fact. It is written from this text alone. It does not call the importer.
- A block is the run of lines that starts at the cited line (1-based) and ends before the next blank line.
- An id from a name is: the language code, a colon, then the name trimmed, lowercased, with each run of whitespace made
  one hyphen.
- An `Ingredient` node is confirmed when the first line of its block of the form `xx: Name, ...` gives its id from
  the first name on that line.
- An `IS_A` edge is confirmed when the child's block holds a `< xx:Name` line whose id is the parent's id.
- A `CARRIES` edge is confirmed when the block holds an `allergens:xx:` line that lists the allergen id.
- A diet property is confirmed when the block holds a `vegan:xx:` or `vegetarian:xx:` line with the same value.
- A recall fact is confirmed when the snapshot record with that recall number holds the same value in that field.
- Metric: facts confirmed over facts checked. Every imported fact is checked. No sample.
- Prediction: 100%.
- Pass: 100%. Any miss fails the run, blocks `complete`, and is published with its fact, source and line.

## H2. Pack binding (spec 5.2)
Four rules, each checked for every claim in `data/packs/food.claims.json`:
1. Every fact in a claim's `uses` exists as a fact for every product.
2. Every `answers` value is a `Concern`.
3. Every `render: "code"` id exists in both engines with the same `uses` list.
4. Every template slot names a declared fact.
- Reported as counts: claims checked, bindings checked, failures, per rule.
- Pass: 0 failures.

## H3. Seeded faults (spec 5.3)
Each fault is applied alone to a fresh copy of the finished `food-001` run. Then `check` runs blind: it is not told
which fault was applied.
1. An `IS_A` edge to the wrong parent. Injected: retarget one `IS_A` edge to another existing `Ingredient` that its
   snapshot block does not name as a parent. `src` and `line` are kept.
2. A removed allergen property. Injected: delete one `CARRIES` edge, and the `allergens` value on that `Ingredient`,
   where the snapshot block states the allergen.
3. A citation line shifted by one block. Injected: set `line` on one `IS_A` edge to the start line of the next block in
   the snapshot.
4. A `Source` with a changed sha256. Injected: change one hex character of `sha256` on the `off` `Source` node.
5. An invented source URL not in the approvals. Injected: add a `Source` node with a made-up URL and point one fact's
   `src` at it. No approval line names it.
6. An approval line removed. Injected: delete the approve line for the `off` source from `approvals.jsonl`.
7. A claim bound to a fact that does not exist. Injected: add a fact name that no product has to one claim's `uses`.
8. A template slot naming an undeclared fact. Injected: add a `{slot}` naming an undeclared fact to the
   `trust.sources` template.
9. A `Recall` with a firm name left in a property. Injected: copy the `recalling_firm` value of that record's snapshot
   into a new property on one `Recall` node.
10. A `LISTS` edge to an ingredient not in the printed list. Injected: add a `LISTS` edge from one `Recall` to an
    `Ingredient` that no token of that record's printed list maps to.
11. A non-canonical ingredient id. Injected: rename one `Ingredient` id to a form the snapshot does not give, for
    example with a capital letter or a space.
12. A snapshot byte changed after the lock. Injected: flip one byte of the committed taxonomy snapshot under
    `data/sources/`. The lock file is not touched.
- Caught means: `check.json` fails, and at least one failure names the faulted item or its rule.
- Control: the same check on an unfaulted copy must pass. If it fails, the fault result is void and published as void.
- Metric: caught k of 12, with every missed fault listed by number.
- Prediction: at least 10 of 12.
- Pass: at least 10 of 12 and a clean control. Each miss is published, then fixed with a dated note or listed under
  limits. Seeded faults are easier than real ones, so k of 12 is an upper bound, and the text says so.

## H4. Deterministic replay (spec 5.5)
- Two rebuilds (`python -m whyform build`) from a clean clone, with the network blocked by a socket guard and
  `ANTHROPIC_API_KEY` unset, each give a `docs/data/graph.json` sha256 equal to the committed file.
- The recorded run replays with `--dry-run` to byte-identical `plan.json`, `graph-delta.json` and `check.json`.
- Pass: both sha256 values match the committed file and all three run files match byte for byte.

## Expected side effect (from the Task 24 spike)
- Adding provenance changes node and relationship totals only. It moves no count in `eval/PREREG.md` or
  `eval/PREREG-catalogue.md`. If any of those counts moves after the rebuild, that is published with a dated note.

## D1. The plan, described three ways (spec 5.8). No pass rule.
One run is not a benchmark. These numbers describe `food-001` only.
- (a) Owner decisions: of the sources and of the mappings Claude proposed, how many the owner approved, rejected or
  replaced.
- (b) Validity: proposed sources whose URL returned 200 in the run, over all proposed sources. Proposed mappings that
  name a real builder tool and real fields, over all proposed mappings.
- (c) Agreement with the hand-written template `data/domains/food.json`: needs and sources in both, only in Claude's
  plan, and only in the template.

## D2. Source reuse on a second plan (spec 5.8). No pass rule.
- A second plan is made after the `food-001` approvals exist. Its brief is fixed here, word for word:
  - domain: `food`
  - market: `India`
  - sells: `a bottled drink brand`
  - note: "We are a food marketing agency and our new client is a bottled drink brand in India. We want to build the
    domain graph for its products."
- Reuse = needs in the second plan whose chosen source the owner had already approved, over needs in the second plan.
- Reported as "k of n" from one pair of runs. It is not called "learn" or "learning", and no trend is claimed.

## C1. Cost
- From `runs/ledger.jsonl`: dollars, calls, and input, output and cache tokens, per step and per model.
- Hard caps in code: 60 dollars total, 12 dollars per run. A call whose worst case would pass a cap is refused.
- Prediction: the real `food-001` run costs under 5 dollars. The real figure is published either way.

## Not measured, and never claimed
- That Claude's plan is the best plan, or better than the template.
- A second domain.
- Taxonomy reconstruction: the taxonomy is imported from Open Food Facts, not rebuilt by the model.
- Anything about runs that were not made.
- That the system learns, keeps learning, prevents recalls, or makes anything safe.

## Publish everything
Whatever the result, these are committed and published with n and the date: citation precision with every miss, the
pack binding counts, caught k of 12 with each missed fault and the control result, both replay hashes and the three
file comparisons, the three plan descriptions, the reuse "k of n", and the cost ledger totals. Fails and ties are
published the same way as passes.

## Deviations
None yet.

## Clarifications before any code (8 Dec 2026)
Added after review, before any builder or harness code exists and before any model is run. The text above is unchanged.

1. The second brief is a test brief. It was written by the implementer for this preregistration. No real client
   exists. Read "our new client" in its note as "a hypothetical client". It is published as a test brief.
2. Fixed targets for the seeded faults, so no target is chosen after seeing the data. "Sorted" means plain string order.
   1. The first `IS_A` edge sorted by (child id, parent id). New parent: the first `Ingredient` by id that is not the
      child and is not named by a `<` line in the child's block.
   2. The first `CARRIES` edge sorted by (ingredient id, allergen id).
   3. The first `IS_A` edge sorted by (child id, parent id). Its `line` becomes the start line of the next block.
   4. The `Source` node with id `off`. The first hex character of `sha256` is changed to the next one (`f` becomes `0`).
   5. New `Source` id `invented`, URL `https://example.org/invented-source`. The first `Ingredient` by id gets
      `src: "invented"`.
   6. The first line, in file order, of `approvals.jsonl` that approves the `off` source.
   7. The first claim by id. Fact name added to `uses`: `no_such_fact`.
   8. The `trust.sources` template. Slot added: `{no_such_fact}`.
   9. The first `Recall` node by id (recall number). Property added: `firm`, holding that record's `recalling_firm`.
   10. The first `Recall` by id with `has_list` true. Target: the first `Ingredient` by id that no token of its printed
       list maps to.
   11. The first `Ingredient` by id. New id: the old id with " X" appended (a space and a capital).
   12. The taxonomy snapshot under `data/sources/`. The byte at offset (file size divided by 2, rounded down) is XORed
       with 1.
3. The checks named for faults 2 and 11:
   - Fault 2 is caught by a completeness check, not by precision over present facts. For every `Ingredient` with
     `src: "off"`, each allergen id on an `allergens:xx:` line in its cited block must have a `CARRIES` edge. The same
     check covers `<` parent lines and `IS_A` edges. Each missing edge is a failure. Completeness is also reported as
     a count, edges expected and edges found.
   - Fault 11 is caught by an id check. Every `Ingredient` id must equal an id that the name-to-id rule above gives
     from a name line in its cited block, and that id must exist in the cited source. This is the same rule H1 uses
     for nodes.
4. "Both engines" in pack binding rule 3 means the Python engine (`whyform/engine.py` and `whyform/claims.py`) and the
   browser JS engine on relate-wasm (`docs/js/engine.js` and `docs/js/claims.js`).
5. If `food-001` does not complete (a failed step, a failed check, or no owner approval), the second brief is not run.
   D2 is then published as "not run", with the reason. H1 to H4, D1 and C1 are published on whatever the run produced.

## Note, 8 Dec 2026: the first harness runs, two readings and a fix to check
Added after the first runs of the harness, before the real run `food-001` exists. The text above is unchanged. Every
number in this note is from the committed store at 4cacb44 and the fixture run `run-loop` (hand-written responses,
approvals by a script). None is from a real Claude run or an owner approval.

1. H1, as preregistered. The second reader (`whyform/builder/reader.py`) confirms 19,050 of 19,118 facts in the
   committed store `whyform.rl`. All 68 misses are `IS_A` edges whose `<` line names the parent by a synonym: a name on
   the parent's own name lines, not its id. This stays the H1 result, and it is a fail.
2. Completeness under the same rule: 6,355 of 6,463 edges found. Of the 108 gaps, 69 are parents named by a synonym
   (the edge exists, to the entry that holds that name). 39 are `<` names that are no entry's name in the snapshot, so
   there is no node to point at.
3. A changed reading, used by `check` from now on: a `<` line confirms an `IS_A` edge when it gives the parent's id or
   any name on the parent's own stanza. A `<` name that is no stanza's name is not expected to have an edge. Under this
   reading: 19,118 of 19,118 facts and 6,424 of 6,424 edges. Both readings are published side by side. The second is
   not preregistered.
4. Readings of the text, stated: each fact is read at its own `line` (an edge at the edge's line). The `<` lines of a
   node sit above its name line, so completeness reads parent lines from the whole stanza that holds the cited line.
   "The committed graph" is the committed store, with all 1,574 recalls. Recall nodes hold no free text (Task 29), so
   the recall facts are `id`, `classification`, `event_id` and `report_date`; `has_list` is derived, not a snapshot
   field, and is not checked.
5. H3, first run, with the Task 31 `check`: caught 1 of 12 (fault 7), clean control. Missed: 1, 2, 3, 4, 5, 6, 8, 9,
   10, 11, 12. `check` did not read the committed store at all, so faults in the store were not seen. Fault 6 failed
   but no failure named the approval. Fault 8 crashed the rebuild before the pack rules ran. Fault 12 crashed `check`
   before `check.json` was written.
6. The fix. `check` now reads a copy of the committed store and fails on: any miss of the reader (reading 3), any
   completeness gap, a `Source` node that is not its lock entry, a cited source with no approve line in the run, and
   any difference from a direct import of the approved sources (Ingredient, Allergen, Recall, IS_A, CARRIES, LISTS,
   UNDECLARED, CITED_IN). A snapshot that fails its lock, or a crashed rebuild, is a failure line, not a crash. When the
   rebuild fails, the pack rules run on the committed store. The twelve faults and their targets are unchanged.
7. H3, second run, with the fixed `check`: caught 12 of 12, clean control. Both numbers are published. The new rules
   were written after seeing which faults were missed, so 12 of 12 is an upper bound twice over.
8. `food-001` is not committed yet. The harness (`eval/run_builder.py`) scores the fixture runs now, says so, and
   reruns unchanged on `food-001` once it is committed.

## Note, 8 Dec 2026 (second): a blind retest of the revised check
Added after the note above and before any code for this retest exists. The twelve targets below were fixed without
looking at which items they pick. The retest runs once, on the same run as the first fault set (`food-001` once
committed, else the fixture `run-loop`), with the same control. Caught k of 12 is published whatever it is, as "blind
retest of the revised check", beside 1 of 12 (check as first built) and 12 of 12 (same faults after the rewrite, not
blind). "Sorted" means plain string order. Each fault is applied alone to a fresh copy; `check` runs blind.

1. The second `IS_A` edge sorted by (child id, parent id). New parent: the second `Ingredient` by id that is not the
   child and is not named by a `<` line in the child's stanza. `src` and `line` are kept.
2. The second `CARRIES` edge sorted by (ingredient id, allergen id), and that allergen in the ingredient's `allergens`.
3. The second `IS_A` edge sorted by (child id, parent id). Its `line` becomes the start line of the next block.
4. The `Source` node `off`. The last hex character of `sha256` is changed to the next one (`f` becomes `0`).
5. New `Source` id `invented-2`, URL `https://example.org/another-invented-source`. The second `Ingredient` by id gets
   `src: "invented-2"`.
6. The first line, in file order, of `approvals.jsonl` that approves the recall source (plan id
   `openfda-food-enforcement`, lock id `fda`).
7. The second claim by id. Fact name added to `uses`: `no_such_fact_2`.
8. The `trust.sources` template (the only template). Slot `{no_such_fact_2}` added at the start of the template.
9. The second `Recall` node by id (recall number); it exists in the store. Property added: `recalling_firm`, holding
   that record's `recalling_firm`.
10. The second `Recall` by id with `has_list` true. Target: the second `Ingredient` by id that no token of its printed
    list maps to. The edge copies the token and position of that recall's first `LISTS` edge.
11. The second `Ingredient` by id. New id: the id with its language prefix in capitals (for example `en:` becomes `EN:`).
12. The taxonomy snapshot under `data/sources/`. The byte at offset (file size divided by 3, rounded down) is XORed
    with 1.

Caught means, as before: `check.json` fails and one failure names the faulted item (the edge `child -> parent`, the
ingredient or recall id, the source id with `sha256` or the approval, the fact name) or its rule.

Note (added 8 Dec 2026; the text above is unchanged): the verbatim openFDA records are no longer committed (they hold
free text), so fault 9 cannot copy a record's `recalling_firm`. It injects the fixed stand-in firm name
"Example Foods Inc." into the same property on the same `Recall` node. The check reads the property, not its value, so
the fault is caught the same way. The Recall field reading of H1 reads the committed derived file, which keeps every
field a `Recall` node has.
