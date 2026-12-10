# Whyform

**Build your website and ads from what you know about your product.**

Food pack today: a product page and ads for a food brand.

For a small food brand with no designer and a recipe that changes.

**Live:** https://whyform.pages.dev · **Studio:** https://whyform.pages.dev/studio · **MCP:** `https://whyform-mcp.told-you-so.workers.dev/mcp`

Runs in your browser tab. No key, no sign-in, no language model in the page. Every output is a draft for a person, never a label or a safety check. A Relate by Neo4j Hackathon entry, not affiliated with Neo4j.

**Review in 60 seconds**

1. Open https://whyform.pages.dev and drag the ring on the map. The page layout follows. A drag changes layout, not words.
2. Press **Swap pea for whey**. The lines that depend on the recipe are rewritten, each with its path to a source line.
3. In **Under the hood**, run **The walk** at 1 hop (0 rows) and at 8 (milk, 2 hops up), then **Across every layer** (one statement, 8 node types, 8 rows).

The longer path: `results/DETAILS.md`.

![Earlier landing: the product beside Under the hood.](docs/img/landing.png)

## Use case

AI tools write a page, ads and search text in minutes. Nothing ties those words to the facts behind them. When a recipe changes, the words stay wrong, and nobody can say which ones.

Whyform builds the product page, the ads, the Google result, an AI answer and the email from one Relate graph of facts. You pick a taste and drag a ring across a map of real web page sections, and the layout follows. Change a fact and only the lines that depend on it are rewritten, each with the path that caused it. Lines you approved that are still true are kept. Grow hands you the page as HTML and the ads as CSV.

Food is the pack today: a fictional brand on real Open Food Facts data, a real bar by code from a 1,000-bar slice, or your own product file in the shape of the [sample file](docs/data/sample-product.json), read in your tab and never sent anywhere. The problem is not only food, but food is where we can measure it on public data.

![The studio after the whey switch.](docs/img/studio-whey.png)

## How it uses Relate

**Mode: single file.** `whyform.rl` is committed (built by `python -m whyform build`). Why: a judge can copy one file and query it, with no server.

**One schema, four runtimes.** One schema and the same Cypher run in the browser tab (`@relate/relate-wasm` 1.5.0 on `docs/data/graph.json`: 10,395 nodes, 23,497 relationships, where each edit and each drag is a Cypher statement), in the CLI (`relate-db` 1.5.0 on `whyform.rl`), in the MCP servers (hosted and local) and in the hosted beta's run object (built, not deployed yet). The node counts differ, and the reason is one line: the browser copy keeps 221 of 1,574 recalls.

**What the graph models:**

| Layer | Nodes and relationships |
|---|---|
| Ingredient taxonomy (Open Food Facts) | 5,895 `Ingredient`, 6,348 `IS_A`, `CARRIES` to `Allergen`. Each one has `src` and `line`: the source and the line of the file that states it |
| FDA recall records (openFDA) | 1,574 `Recall` in `whyform.rl` (11,748 nodes in all): numbers, class and dates, no FDA free text. The browser export keeps the 221 with a printed list; `Recall -LISTS-> Ingredient`, `Recall -UNDECLARED-> Allergen` |
| Sources | `Source` (url, pinned ref, licence, sha256), `Run -IMPORTED {nodes, rels}-> Source`, `Run -DECIDED-> Approval -OF-> Source`, `Fact -FROM_SOURCE-> Source`. A completed builder run adds `Run -PLANNED-> Need -MET_BY-> Source`; none is committed yet, so `Need`, `PLANNED` and `MET_BY` are not in the counts. `Run -PICKED {why}-> Section`: a real run's picks |
| The brand's recipe | `Product -CONTAINS-> Part -CONTAINS-> Ingredient`, a rival `Product` via `COMPETES_WITH` |
| Facts | `Fact -DERIVES_FROM-> Fact` (prices, shipping, instalments) and food facts derived from the recipe |
| Lines | `Claim -USES-> Fact` for 20 lines on six surfaces, all in the claim pack `data/packs/food.claims.json` (`Claim -IN_PACK-> Pack`) |
| Readers and design | `Viewer -WORRIES-> Concern -SERVES_ROLE-> Role`, `Viewer -AVOIDS-> Allergen`, `Client -LEANS-> TasteDim -POLE-> TastePole -NAMES-> Technique`, `Embedding -EMBEDS-> Section -IS-> Pattern -FITS-> PageSlot`. |

Claim counts are per product, not per line of the claim pack: 20 lines each on 2 demo products (`daybreak-bar-us` and `daybreak-bar`) is 40 `Claim` nodes in `docs/data/graph.json`.

**Every decision is a traversal.** The depth flip: one hop from whey protein isolate finds nothing, two hops find milk. Run on the committed store, this returns 1 row: `en:milk`, 2 hops, path `en:whey-protein-isolate`, `en:whey-protein`, `en:milk-proteins` (which carries milk).

```cypher
MATCH up=(i:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*0..8]->(x:Ingredient)
MATCH (x)-[:CARRIES]->(a:Allergen {id: 'en:milk'})
RETURN a.id AS allergen, length(up) AS hops, [n IN nodes(up) | n.id] AS path
```

On 905 real Open Food Facts bars, a one-hop lookup misses 1,436 of 2,268 allergens the bars declare (63.3%); walking the taxonomy misses 490 (21.6%) (`results/CATALOGUE.md`). Bar 00102469 declares milk. One hop finds gluten, peanuts and sesame but not milk; the walk finds it: `en:buttermilk -> en:dairy -> carries en:milk`.

**The impact walk.** **Before you change it** walks backwards from a node to the lines that read it. After the whey swap, milk reaches 8 lines on the demo bar. The same walk finds milk in 256 of 1,000 real bars, whatever the demo bar holds, in 6.01 ms at p50 (n = 20 walks, Relate WebAssembly, Node 22, `results/impact.json`, 2026-12-08). Of those 256, 79 hold an ingredient that carries milk, 104 need 1 `IS_A` hop, 71 need 2 and 2 need 3 (console chip **How deep is milk in real bars**).

**Across every layer.** After the swap, one statement goes from the product through the ingredient, the allergen, the fact and the line to the source and its approval: 8 rows, 8 node types (the browser copy, checked by `tests/js/hooks.test.mjs`). Allergen to fact is computed outside the graph, so that hop is a join on the fact's value.

```cypher
MATCH (p:Product {id: $pid})-[:CONTAINS*1..4]->(i:Ingredient {id: $ing})
MATCH up=(i)-[:IS_A*0..8]->(x:Ingredient)-[:CARRIES]->(a:Allergen {id: $allergen})
MATCH (p)<-[:DERIVES_FROM]-(f:Fact {key: 'allergens'})<-[:USES]-(cl:Claim)
WHERE f.value CONTAINS '"' + a.id + '"'
MATCH (f)-[:FROM_SOURCE]->(s:Source)
OPTIONAL MATCH (s)<-[:OF]-(ap:Approval {decision: 'approve', kind: 'source'})<-[:DECIDED]-(r:Run)
RETURN [n IN nodes(up) | n.id] AS path, a.id AS allergen, f.id AS fact, cl.id AS claim, s.id AS source,
       ap.id AS approval, ap.by AS decided_by, ap.at AS decided_at, r.id AS run, r.scripted AS scripted, r.fixture AS fixture,
       [labels(p)[0], labels(i)[0], labels(a)[0], labels(f)[0], labels(cl)[0], labels(s)[0]] + CASE WHEN ap IS NULL THEN [] ELSE [labels(ap)[0], labels(r)[0]] END AS types
ORDER BY length(up), claim
```

**The approval join.** A path step reads "approved by the owner" only for an `Approval` with `by = 'owner'` under a `Run` that is not scripted and has no fixture. True count today: 0 of 3. The store holds 3 approvals, all written by the offline build from the lock file, and each prints as "pinned in the lock file". The owner's real run, food-001, is not committed yet: no model planned the imported data and no owner approved it. The store is built offline from the pinned sources in `data/sources.lock.json`, with no model call, plus the 12 picks of one real Claude run, food-refs-001, 10 Dec. The builder (planning, an approval per source, fixed import tools, a check, a cost cap) is tested on fixture runs: `runs/README.md`, `results/BUILDER.md`.

**The console and its guards.** Under the hood shows each statement the page runs, with its time and rows, and has a Cypher console on the tab's copy. Read-only: writes and `CALL` are refused (`read-only: CREATE is not allowed`), a query is at most 2,048 characters, a variable-length path at most 8 hops, a result at most 200 rows and 2 s (the console shows the first 20). Unjoined and undirected patterns are refused. The hosted MCP server's `cypher` tool and `python -m whyform cypher` apply the same guards. Typed text never leaves the tab.

![Under the hood after the swap.](docs/img/under-the-hood.png)

**The flat tie, stated.** A flat script that recomputes every fact and diffs gets the same lines right. From one run it does not give you three things: the path on each rewritten line, the impact before you edit, and the cause of a change. In batches of 5 changes, the graph names the correct cause for 87.7% of rewritten lines (9,770 of 11,138, n = 40 batches, `results/EVALS.md`, section 2); a full flat recompute names none. What a graph does not win: the flat script ties on correctness in both evaluations, and running it once per change, each change alone, names the cause for 98.8% (11,005 of 11,138), more than the graph. The graph's edge is cost, the path and the impact walk, not correctness. On 200 changes to 1,000 real bars, Whyform recomputes 5.4% of the products a full flat recompute does (10,822 of 200,000, run 2026-12-07).

**MCP, for your own coding agent.** `python -m whyform.mcp` is an MCP server (stdio) with eight tools; the hosted copy has six and needs no install. Setup: `whyform/MCP.md`, `results/DETAILS.md`.

## Setup and run

Python 3.12 and Node 22. No key, no network.

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt            # relate-db==1.5.0, nothing else
python -m whyform cypher "MATCH (r:Run)-[:DECIDED]->(ap:Approval)-[:OF]->(s:Source) RETURN s.id AS source, ap.kind AS kind, ap.decision AS decision, ap.by AS decided_by, r.id AS run, r.scripted AS scripted, r.fixture AS fixture ORDER BY source"
python3 -m http.server -d docs 8000        # then open http://localhost:8000
bash repro.sh                              # every test and measurement, ends with REPRO OK
```

The query line is the approval join, run on a temporary copy of `whyform.rl` (`relate-db` 1.5.0 ships no `relate` command). Its real output:

```text
source  kind    decision  decided_by  run    scripted  fixture
------  ------  --------  ----------  -----  --------  -------
fda     source  approve   lock file   build  true      null
off     source  approve   lock file   build  true      null
vt      source  approve   lock file   build  true      null
3 rows, 101 ms
```

Tests alone: `python -m unittest` and `npm test`. More commands: `results/DETAILS.md`.

**Where a key goes.** The site, the studio, the CLI, the tests, `repro.sh` and the MCP servers need no key. Only the builder's planning step calls a model: Anthropic, `claude-opus-5-5` for the needs and `claude-sonnet-5-5` for the mappings. To run it, `pip install -r requirements-builder.txt`, copy `.env.example` to `.env` and put your key after `ANTHROPIC_API_KEY=`. `python -m whyform.builder rehearse` practises on a recording with no key (`runs/README.md`).

**Hosted beta.** Status: built and tested; goes live when the owner deploys it. Food only. Claude is called only in a second Worker, `whyform-app`, with our key held as a Worker secret; a person approves each source on the page, and no tool approves. Until deploy, `app.html?mock=1` replays a plan recorded on 8 Dec 2026 with no model call. Caps, the judge route and using your own Claude over MCP: `results/DETAILS.md`.

## Where the data lives

| Path | What |
|---|---|
| `whyform.rl` | The Relate store, single file, committed |
| `docs/data/graph.json` | The browser export of that store (221 of the 1,574 recalls) |
| `data/sources.lock.json` | Each source's url, pinned ref, licence and sha256 |
| `data/sources/` | Pinned snapshots: Open Food Facts taxonomy, a derived openFDA file with no free text, the design slice |
| `data/catalogue/bars.json` | 1,000 real Open Food Facts bars (ODbL) |
| `data/demo/`, `data/packs/` | Demo products (fictional brand) and the food pack |
| `data/sections/`, `docs/data/latent.json` | Section structure for 1,876 sections on 179 public pages (the US model is fit to 865), and the design model's weights |
| `results/` | Each measurement as JSON, and a real bar's page and ads in `real-bar/` |
| `runs/` | Builder runs and briefs |

Rebuild offline: `python -m whyform build && python -m whyform.export`.

## Results (preregistered)

Four evaluations, each preregistered and rerun by `bash repro.sh`. Every number is checked against `results/` by `tests/test_docs.py`. Full tables, dated notes and caveats: `results/EVALS.md`.

**1. Held-out edits** (n = 600 edits on 20 synthetic products, run 2026-12-08).

| Method | Wrong lines left | Approved lines rewritten for nothing | Facts recomputed (all 600 edits) |
|---|---|---|---|
| Find and replace | 1,148 | 69 | 0 |
| One-hop lookup | 2,212 | 420 | 1,160 |
| Regenerate everything | 0 | 3,237 | 6,000 |
| Recompute every fact, then diff (flat script) | 0 | 0 | 6,000 |
| **Whyform on Relate** | **0** | **0** | **1,678** |

The flat script ties on correctness. The graph recomputes about a quarter as much (28.0%) and returns the path for every change.

**2. A catalogue of real bars** (n = 200 changes on 1,000 Open Food Facts bars, run 2026-12-07).

| Method | Wrong lines left | Products recomputed (200 changes) |
|---|---|---|
| (a) Per-product trigger | 10,044 | 4,323 |
| (b) One-hop index | 6,856 | 6,552 |
| (c) Full flat recompute | 0 | 200,000 |
| **Whyform on Relate** | **0** | **10,822** |

(c) ties on correctness; the graph recomputes 5.4% of the products. In Python the graph is slower at p95 (99.09 ms against 16.01 ms per change). In Relate WebAssembly (Node 22) the graph's p50 is 19.29 ms per change (n = 200 changes, 1,000 products, `results/catalogue-browser.json`, 2026-12-07).

**3. FDA recall replay** (n = 40 records, 26 recall events, run 2026-12-08). The walk derives the allergen FDA says was undeclared in 20 records; one hop in 0. Pass rule: **pass**. A walk sees only what was printed. Read it narrowly: 17 of the 20 walk paths go through butter, which the taxonomy files under dairy. The 7 Dec pilot was seen before preregistration (`results/RECALLS.md`). The studio labels it: "A real FDA recall record, shown by recall number, to show the walk. Not a label check."

**4. Builder harness** (fixture runs, run 2026-12-08). Citation precision as preregistered fails by 68 of 19,118 facts (a parent named by a synonym); the check as first built caught 1 of 12; a revised check caught 12 of 12 seeded faults in a blind retest. 0.00 dollars spent on model calls. `results/BUILDER.md`.

## Demand signals (not users)

Public signals, each read on 9 Dec 2026. Nobody we found asked for Whyform.

- Of 100 products, 15 had online allergen information that did not match the pack ([Food Safety News, 1 May 2024](https://www.foodsafetynews.com/2024/05/researchers-assess-allergen-information-on-food-bought-online), on a Food Control study funded by Campden BRI).
- A food maker reports suppliers changing formulations, allergens included, sometimes without notice ([IFSQN practitioner forum, Jun 2018](https://www.ifsqn.com/forum/index.php/topic/32446-handling-labeling-updates/)).
- FDA: undeclared allergens are the leading cause of the most serious food recalls ([FDA, 22 Dec 2020](https://www.fda.gov/food/hfp-constituent-updates/fda-warns-whole-foods-market-after-repeated-food-recalls-undeclared-allergens)). Context, not a case Whyform solves.

Recall counts: in FDA recalls for major food allergens from fiscal years 2013 to 2019, labelling errors caused 71.1% of the recalls with a known root cause (914 of 1,286) (J. Food Protection 2023, https://doi.org/10.1016/j.jfp.2023.100069). In U.S. PIRG Education Fund's count of 2024 US food recall announcements, undeclared allergens or ingredients were the top cause: 101 of 296 (34%) ([Food for Thought 2025](https://pirg.org/illinois/edfund/resources/food-for-thought-2025/)). For 2025, undeclared allergens were 38.8% of 320 recalls (US PIRG data via [Statista](https://www.statista.com/chart/36281/fda-and-usda-food-recalls-in-the-united-states/), 2 Jun 2026).

Whyform does not check your pack. It keeps your page and ads in step with the recipe you give it.

On design we found complaints about look-alike AI pages, not requests ([Hacker News](https://news.ycombinator.com/item?id=45622944), [Product Hunt reviews](https://www.producthunt.com/products/heyboss-ai-boss-mode)). The canvas is our answer.

## Limits

- Output is a draft for a person to approve. It is not a legal label and not an allergy safety check. Open Food Facts says its data "must not be used for medical purposes"; the brand's own recipe and supplier specifications stay the source of truth.
- Nobody outside the team has used Whyform yet. The builder harness is run on one domain, food, and only on fixture runs until the owner's run `food-001` is committed.
- The recorded plan proposed 10 sources: 3 import data, 5 reference only, 2 not found. The design slice is prior work, pinned, not something a run fetched.
- The held-out evaluation uses synthetic products. The catalogue evaluation uses real products with synthetic supplier links. Seeded faults are easier than real ones. The recall lists are partial: a walk sees only what was printed.
- A flat recompute ties with the graph on correctness, and a flat recompute run once per change names causes more often. In Python the graph is slower at p95.
- The design model is a small linear model, PCA, our autoencoder. On the US map its reconstruction error is 41% lower than predicting the average section, on 173 held-out sections; its two axes explain 23% and 16% of the variation. Design retrieval and the taste profile have not been tested with people. The demo brand's reviews are sample numbers, labelled as such.
- A drag frame on a map cell not yet visited takes 33.87 ms at p50 and 103.26 ms at p95 (n = 200 frames, Node 22, no browser, `results/canvas.json`, 2026-12-09), so the first sweep over new ground steps. A visited cell runs no query.
- The pinned taxonomy gives `en:soya` no allergen: of the 1,000 bars, 41 list it and the walk reaches no soybeans on 20 of those 41. The studio says so on the label and in both downloads.
- **Before you change it** lists the lines that read a fact the node can move. Only the lines whose words change are rewritten by an edit.
- Whyform hands you files: a product page as HTML, ads as CSV and text, schema, a brand kit. It does not host, and it has no visual editor. More limits and timings: `results/DETAILS.md`.

## Prior work, tools and AI use

- **Before the contest (prior work, disclosed):** the Iris visual taxonomy in `ak9381/visual-taxonomy` at commit `d5b077c`, same author: its canonical ids, page captures, the design data slice in `data/sources/vt/design.json` and its palette code (`docs/js/palette.js`), licensed by the author under Apache-2.0 (NOTICE).
- **During the contest:** everything else.
- **Third-party:** Relate (`relate-db` 1.5.0 and `@relate/relate-wasm` 1.5.0, Apache-2.0, Neo4j). Open Food Facts ingredient taxonomy (ODbL 1.0). openFDA food enforcement records (public domain). Four OFL typefaces. 12 reference screenshots of public pages, 10 Dec 2026. All in NOTICE.
- **Inspiration:** the canvas was inspired by MIT Media Lab's Realtime LLM vector steering demo. Whyform's canvas retrieves real page sections from the graph; it changes no model.
- **AI use:** code, tests and copy were written with Claude Code (Opus and Fable models) under the author's direction and review. The Claude API is called by the builder's planning step at build time and by the hosted beta in its Worker. No model planned the imported data; the graph adds the 12 picks of one real run, food-refs-001. Runway: narration voice and music bed for the video. No model runs in the site, the CLI (`python -m whyform`) or any MCP server.

## Licence

Code: Apache-2.0 (`LICENSE`). Ingredient data and data derived from it: ODbL 1.0 (`NOTICE`).
