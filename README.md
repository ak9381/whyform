# Whyform

**Vibe marketing with receipts: a design partner for people who are not designers.**

**The problem, in 10 seconds.** AI tools write a page, ads and search text in minutes. Nothing ties those words to the facts behind them. When a fact changes, the words stay wrong, and nobody can say which ones.

**What Whyform does.** You pick a taste and drag. Whyform builds the page, the ads, the Google result, an AI answer and the email from one Relate graph of facts. Change a fact and only the lines that depend on it rewrite themselves, each with the path that caused it. Food is the demo: a fictional brand on real Open Food Facts data, or your own product file.

**Live:** https://whyform.pages.dev · **Studio:** https://whyform.pages.dev/studio · **MCP:** `https://whyform-mcp.told-you-so.workers.dev/mcp`

The studio runs in your browser tab. No key, no sign-in, no model in the page. A Relate by Neo4j Hackathon entry, not affiliated with Neo4j.

![The landing: pea protein becomes whey and the path to milk lights up.](docs/img/landing.png)

## The story, in the studio's order

1. **Brief.** Name the bar, or load your own product file.
2. **Graph.** Three sources, each pinned, with a source on every fact. Today's graph comes from an offline build with no model call.
3. **Taste, Reader, Design.** Six quick taste pairs, pick a reader, then drag the ring on the design map. The page and the ads rebuild from real web page sections, placed by our own small design model.
4. **Keep it true.** The supplier switches pea protein to whey. One hop finds nothing. The graph finds milk 2 hops up. 11 lines rewrite themselves, the diet answer drops to the bottom, and approved lines that are still true are kept.
5. **Grow.** The page, ads, Google result, AI answer, email, product schema and a brand kit, each with a **Why**.

Every output is a draft for a person, never a label or a safety check.

## Review in 60 seconds

1. Open https://whyform.pages.dev/studio?demo=whey. The graph loads into Relate (WebAssembly) in your tab and the studio opens on **Keep it true**.
2. Press **Make the switch** (your supplier switches pea protein to whey). The panel shows 11 lines rewritten, the hop chain from whey to milk with a cross on the hop that finds nothing, "2 hops" and "1 kept"; the page strikes the old lines and marks the new ones. The diet answer drops to the bottom of the page. The same button now reads **Undo**.
3. Press **Why** (top right of the preview). The panel reads: one hop finds nothing, the graph finds milk 2 hops up, and "Kept: the returns answer. Approved and still true." Pick any rewritten line: its path ends at its source line in the Open Food Facts taxonomy. Each page section shows its page job, its pattern and the real sections behind it.
4. Press **More**, then under **On real data** press **Replay an FDA recall**: record F-0926-2023, where the printed list has cream cheese and the walk reaches milk. Or press **Find a bar one hop misses** (Open Food Facts bar 00102469). Under **Before you change it**, type milk and press **Walk**: one graph walk names the lines on your bar that read it and the real bars that reach it, with the time.
5. Press **Graph** on the rail. Three tiles count what each source imported, under the chip "No AI model ran". Press **Why**: it reads "What this graph was built from" and "Builder: a fixed pipeline. No AI model ran.", then the 3 sources, each with its pinned ref, "Pinned in the committed lock file" and what it imported. Click any dot on the canvas to see its source line.

On your machine (Python 3.12 venv, Node 22): `python3 -m http.server -d docs 8000`, then open http://localhost:8000/studio.html?demo=whey. `bash repro.sh` reruns every test and every measurement and ends with `REPRO OK`.

![The studio after the whey switch.](docs/img/studio-whey.png)

## Why this matters

In FDA recalls for major food allergens from fiscal years 2013 to 2019, labelling errors caused 71.1% of the recalls with a known root cause (914 of 1,286) (J. Food Protection 2023, https://doi.org/10.1016/j.jfp.2023.100069). In U.S. PIRG Education Fund's count of 2024 US food recall announcements, undeclared allergens or ingredients were the top cause: 101 of 296 (34%) ([Food for Thought 2025](https://pirg.org/illinois/edfund/resources/food-for-thought-2025/)). On 905 real Open Food Facts bars, a one-hop lookup misses 1,436 of 2,268 allergens the bars declare (63.3%); walking the taxonomy misses 490 (21.6%) (`results/CATALOGUE.md`).

The problem is not only food. A price falls under the free shipping threshold and "Ships free" stays up. Food is where we can measure it on public data.

## How the domain graph was built

The owner's real run, food-001, is not committed yet, so no sentence here says that Claude planned this graph or that the owner approved it. The committed `whyform.rl` was built offline by `python -m whyform build` from the pinned sources in `data/sources.lock.json`, with no model call. The builder that will make the real run (a planning step, an approval per source, fixed import tools, a check and a cost cap) is built and tested on fixture runs; `runs/README.md` has every file and command, and `results/BUILDER.md` scores it.

## Why this is more than a lookup

A flat script that recomputes every fact and diffs can get the same lines right. From one run it does not give you three things, and Whyform does:

- **The path on every rewritten line.** Each line returns the nodes of the walk that caused it, ending at a source line.
- **The impact before you edit.** **Before you change it** walks backwards from a node to the lines that read it. After the whey switch, milk reaches 8 lines on the demo bar and 256 of 1,000 real bars, in one walk of 6.01 ms at p50 (n = 20 walks, Relate WebAssembly, Node 22, `results/impact.json`, 2026-12-08).
- **The cause of a change.** In batches of 5 changes, the graph names the correct cause for 87.7% of rewritten lines (9,770 of 11,138, n = 40 batches, `results/EVALS.md`, section 2). A full flat recompute names none.

What a graph does not win: the flat script ties on correctness in both evaluations, and running it once per change, each change alone, names the cause for 98.8% (11,005 of 11,138), more than the graph. The graph's edge is cost, the path and the impact walk, not correctness. On 200 changes to 1,000 real bars, Whyform recomputes 5.4% of the products a full flat recompute does (10,822 of 200,000, run 2026-12-07).

Why a lookup is not enough: a lookup table keyed by the listed ingredient sees only that row. In food, the fact usually sits higher up: in the Open Food Facts taxonomy, most allergen and not-vegan facts sit only on an ancestor (`results/EVALS.md`, section 1). So the answer is a walk of unknown length up `IS_A`, then one `CARRIES` edge.

Bar 00102469 declares milk. One hop finds gluten, peanuts and sesame but not milk. The graph walk finds milk through buttermilk, a kind of dairy:

```
en:buttermilk -> en:dairy -> carries en:milk
```

## How it uses Relate

**Mode: single file.** `whyform.rl` is committed (built by `python -m whyform build`), so judges can open it and query it. The same graph is exported to `docs/data/graph.json` and loaded into `@relate/relate-wasm` 1.5.0 in the browser, where every edit and every drag runs as Cypher. The browser export has 10,374 nodes, 18,834 relationships; every label and type is counted in `results/DETAILS.md`.

**What the graph models:**

| Layer | Nodes and relationships |
|---|---|
| Ingredient taxonomy (Open Food Facts) | 5,895 `Ingredient`, 6,348 `IS_A`, `CARRIES` to `Allergen`. Each one has `src` and `line`: the source and the line of the file that states it |
| FDA recall records (openFDA) | 1,574 `Recall` in `whyform.rl` (11,727 nodes in all): numbers, class and dates, no FDA free text. The browser export keeps the 221 with a printed list; `Recall -LISTS-> Ingredient`, `Recall -UNDECLARED-> Allergen` |
| Sources | `Source` (url, pinned ref, licence, sha256), `Run -IMPORTED {nodes, rels}-> Source`, `Run -DECIDED-> Approval -OF-> Source`, `Fact -FROM_SOURCE-> Source`. A completed builder run adds `Run -PLANNED-> Need -MET_BY-> Source`; none is committed yet, so `Need`, `PLANNED` and `MET_BY` are not in the counts |
| The brand's recipe | `Product -CONTAINS-> Part -CONTAINS-> Ingredient`, a rival `Product` via `COMPETES_WITH` |
| Facts | `Fact -DERIVES_FROM-> Fact` (prices, shipping, instalments) and food facts derived from the recipe |
| Lines | `Claim -USES-> Fact` for 20 lines on six surfaces, all in the claim pack `data/packs/food.claims.json` (`Claim -IN_PACK-> Pack`) |
| Readers and design | `Viewer -WORRIES-> Concern -SERVES_ROLE-> Role`, `Viewer -AVOIDS-> Allergen`, `Client -LEANS-> TasteDim -POLE-> TastePole -NAMES-> Technique`, `Embedding -EMBEDS-> Section -IS-> Pattern -FITS-> PageSlot`. Every layer: `results/DETAILS.md` |

Claim counts are per product, not per line of the claim pack: 20 lines each on 2 demo products (`daybreak-bar-us` and `daybreak-bar`) is 40 `Claim` nodes in `docs/data/graph.json`.

**Every decision is a traversal.** The depth flip: one hop from whey protein isolate finds nothing, two hops find milk. Run on the committed store, this returns 1 row: `en:milk`, 2 hops, path `en:whey-protein-isolate`, `en:whey-protein`, `en:milk-proteins` (which carries milk).

```cypher
MATCH up=(i:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*0..8]->(x:Ingredient)
MATCH (x)-[:CARRIES]->(a:Allergen {id: 'en:milk'})
RETURN a.id AS allergen, length(up) AS hops, [n IN nodes(up) | n.id] AS path
```

The drag, the price edit and the rest: `results/DETAILS.md`.

**MCP, for your own coding agent.** `python -m whyform.mcp` is an MCP server (stdio) with eight tools, and a hosted copy needs no install (`results/DETAILS.md`). Setup: `whyform/MCP.md`.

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

## Try it on your own product

No outside brand has used Whyform yet. Three ways to try your own:

1. **Your product file, in the studio.** On the Brief, press the upload icon beside the name and pick a JSON file in the shape of the [sample file](docs/data/sample-product.json) (name, market, recipe of Open Food Facts taxonomy ids, prices). It is read in your tab and never leaves it. Ids not in the taxonomy are named and left out. Every line starts as a draft, and our sample labels and brand stay off it.
2. **Change the demo.** Under **More** in Keep it true, add, remove or swap any ingredient by name, or lower the price.
3. **From a terminal**: `python -m whyform show daybreak-bar-us`, `edit` and `plan` on a scratch copy of the store (`results/DETAILS.md`).

Tests: `python -m unittest` (offline) and `npm test` (the browser engine matches Python exactly). Where every file and source lives: `results/DETAILS.md`.

## Hosted beta

Status: built and tested; goes live when the owner deploys it.

New, food only. Claude is called only in a second Worker, `whyform-app`; its `/mcp` runs no model. A person approves each source on the page. Approved sources load into Relate on the server and open in the studio.

**For judges.** Open https://whyform.pages.dev/app.html with the invite code in the Devpost judge notes. Claude Opus 5.5 plans the needs and Claude Sonnet 5.5 the mappings (fallbacks Opus 4.8 and Sonnet 5), with our key, a secret in the Worker. A plan costs us about $0.15. Caps: $2.50 a run; 3 runs a day, 10 in all and $5 per code; $5 and 40 runs a day, $20 in all.

**Real and not yet.** The plan, fetches, approvals and cost are real receipts. Import loads the committed, parsed snapshot of each approved source, checked by sha256. The hosted check (4 of 4) is lighter than the full check: counts match the Python export, taxonomy facts cite their line, recalls cite their record, cited sources were approved. The full check (rebuild, pack binding, byte compare) runs only in the CLI. Not yet: sign-in, teammates, new sources, a second domain, a receipts download.

### Use your own Claude (MCP agent)

No invite code needed: connect your AI client to `/mcp` on `whyform-app`. Your model plans under the same fetch rules and plan checks. Our server runs no model and spends nothing. No tool approves: the agent hands you a link.

Claude Code: `claude mcp add --transport http whyform-agent https://whyform-app.told-you-so.workers.dev/mcp`

Claude Desktop (needs Node), in `claude_desktop_config.json`:

```json
{"mcpServers": {"whyform-agent": {"command": "npx", "args": ["-y", "mcp-remote", "https://whyform-app.told-you-so.workers.dev/mcp"]}}}
```

## Limits

- Output is a draft for a person to approve. It is not a legal label and not an allergy safety check. Open Food Facts says its data "must not be used for medical purposes"; the brand's own recipe and supplier specifications stay the source of truth.
- No outside user yet. The builder harness is run on one domain, food, and only on fixture runs until the owner's run `food-001` is committed.
- The held-out evaluation uses synthetic products. The catalogue evaluation uses real products with synthetic supplier links. Seeded faults are easier than real ones. The recall lists are partial: a walk sees only what was printed.
- A flat recompute ties with the graph on correctness, and a flat recompute run once per change names causes more often. In Python the graph is slower at p95.
- Design retrieval and the taste profile have not been tested with people. The demo brand's reviews are sample numbers, labelled as such.
- **Before you change it** lists the lines that read a fact the node can move. Only the lines whose words change are rewritten by an edit.
- Whyform is not a full site builder: it has no hosting, no visual editor and no export to other tools. More limits and timings: `results/DETAILS.md`.

## Prior work, tools and AI use

- **Prior work (disclosed):** the Iris visual taxonomy in `ak9381/visual-taxonomy` at commit `d5b077c` (before the contest, same author): its canonical ids, page captures, the design data slice in `data/sources/vt/design.json` and its palette code (`docs/js/palette.js`), licensed by the author under Apache-2.0 (NOTICE). Everything else was built during the contest.
- **Third-party:** Relate (`relate-db` 1.5.0 and `@relate/relate-wasm` 1.5.0, Apache-2.0, Neo4j). Open Food Facts ingredient taxonomy (ODbL 1.0, see NOTICE). openFDA food enforcement records (public domain, see NOTICE). Google Fonts (Instrument Serif, Public Sans, IBM Plex Mono).
- **AI use:** code, tests and copy were written with Claude Code under the author's direction and review. The builder's planning step calls Claude at build time, and the hosted beta calls it in its Worker; the real run is not committed yet, so no model has planned the committed graph. No model runs in the site, the studio CLI (`python -m whyform`) or either MCP server.

## Licence

Code: Apache-2.0 (`LICENSE`). Ingredient data and data derived from it: ODbL 1.0 (`NOTICE`).
