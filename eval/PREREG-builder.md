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
