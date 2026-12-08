# Whyform

**Vibe marketing with receipts: a design partner for people who are not designers.**

**The problem, in 10 seconds.** AI tools write a page, ads and search text in minutes. Nothing ties those words to the facts behind them. When a fact changes, the words stay wrong, and nobody can say which ones.

**What Whyform does.** You pick a taste and drag. Whyform builds the page, the ads, the Google result, an AI answer and the email from one Relate graph of facts. Change a fact and only the lines that depend on it rewrite themselves, each with the path that caused it. Food is the demo: a fictional brand on real Open Food Facts data.

**Live:** https://whyform.pages.dev · **Studio:** https://whyform.pages.dev/studio · **MCP:** `https://whyform-mcp.told-you-so.workers.dev/mcp`

Everything runs in your browser tab. No key, no sign-in, no model in the page. A Relate by Neo4j Hackathon entry, not affiliated with Neo4j.

![The landing: the claim graph of the bar. Pea protein becomes whey, the path to milk lights up and the claims hanging off the graph rewrite themselves.](docs/img/landing.png)

## The story, in the studio's order

1. **Brief.** A note: "We are a food marketing agency and we want to build our domain graph." (`runs/briefs/food-us.json`)
2. **Graph.** The builder's planning step proposes the data, the owner approves each source, and fixed import tools load it with a source on every fact. Today's graph comes from an offline build with no model call (see "How the domain graph was built").
3. **Taste, Reader, Design.** Six quick taste pairs, pick a reader, then drag the ring on the design map. The page and the ads rebuild from real web page sections, placed by our own small design model.
4. **Keep it true.** The supplier switches pea protein to whey. One hop finds nothing. The graph finds milk 2 hops up. 11 lines rewrite themselves, the diet answer drops to the bottom, and approved lines that are still true are kept.
5. **Grow.** The page, ads, Google result, AI answer, email, product schema and a brand kit, each with a **Why**.

Every output is a draft for a person, never a label or a safety check.

## Review in 60 seconds

1. Open https://whyform.pages.dev/studio?demo=whey. The graph loads into Relate (WebAssembly) in your tab and the studio opens on **Keep it true**.
2. Press **Make the switch** (your supplier switches pea protein to whey). The panel shows 11 lines rewritten, the hop chain from whey to milk with a cross on the hop that finds nothing, "2 hops" and "1 kept"; the page strikes the old lines and marks the new ones. The diet answer drops to the bottom of the page. The same button now reads **Undo**.
3. Press **Why** (top right of the preview). The panel reads: one hop finds nothing, the graph finds milk 2 hops up, and "Kept: the returns answer. Approved and still true." Pick any rewritten line (the Ad, say): its path ends at its source line in the Open Food Facts taxonomy. The same **Why** opens the why on each page section: its page job, its pattern and the real sections it was retrieved from, with the label "A design hypothesis, not a measured result."
4. Press **More**, then under **On real data** press **Replay an FDA recall**: record F-0926-2023, where the printed list has cream cheese and the walk reaches milk. Or press **Find a bar one hop misses** (Open Food Facts bar 00102469).
5. Press **Graph** on the rail. Three tiles count what each source imported, under the chip "No AI model ran". Press **Why**: it reads "What this graph was built from" and "Builder: a fixed pipeline. No AI model ran.", then the 3 sources, each with its pinned ref, "Pinned in the committed lock file" and what it imported. Click any dot on the canvas to see its source line.

On your machine (Python 3.12 venv, Node 22): `python3 -m http.server -d docs 8000`, then open http://localhost:8000/studio.html?demo=whey. `bash repro.sh` reruns every test and every measurement and ends with `REPRO OK`.

![The studio after "Pea protein to whey": one hop finds nothing, the graph finds milk 2 hops up, and the diet answer moves down.](docs/img/studio-whey.png)

## Why this matters

In FDA recalls for major food allergens from fiscal years 2013 to 2019, labelling errors caused 71.1% of the recalls with a known root cause (914 of 1,286), and milk was the most common allergen (37.5%) (J. Food Protection 2023, https://doi.org/10.1016/j.jfp.2023.100069). In U.S. PIRG Education Fund's count of 2024 US food recall announcements, undeclared allergens or ingredients were the top cause: 101 of 296 (34%) ([Food for Thought 2025](https://pirg.org/illinois/edfund/resources/food-for-thought-2025/)). On 905 real Open Food Facts bars, a one-hop lookup misses 1,436 of 2,268 allergens the bars declare (63.3%); walking the taxonomy misses 490 (21.6%) (`results/CATALOGUE.md`). Whyform's output is a draft for a person, never a label or a safety check.

The problem is not only food. A price falls under the free shipping threshold and "Ships free" stays up. A recipe changes on Thursday and the page, three ads, the Google listing and the launch email still say vegan. Food is where we can measure it on public data.

## How the domain graph was built

The owner's real run, food-001, is not committed yet, so no sentence here says that Claude planned this graph or that the owner approved it. The committed `whyform.rl` was built offline by `python -m whyform build` from the pinned sources in `data/sources.lock.json`, with no model call. The builder that will make the real run is built and tested on fixture runs (hand-written responses, approvals by a script); `results/BUILDER.md` scores it.

How the builder works (`runs/README.md` has every file and command):

- **The agent plans.** At build time only, Claude (through the Anthropic API) proposes what data a food brand needs, which sources hold it, and how each field maps to facts and lines. The plan is saved as `runs/<id>/plan.json`, with every model call in `calls/`.
- **The owner approves.** Each source and each mapping gets approve, reject, use or ask, in the CLI or in the studio's Graph step, which saves `approvals.jsonl`. Only the owner's input writes that file.
- **The builder loads.** Fixed import tools load only what was approved. Each tool refuses a source with no approve line, and a URL that is not the locked snapshot. Every fact gets `src` and `line`: the source and the line of the file that states it.
- **The check.** `python -m whyform.builder check` reads the committed store: citations, completeness, the lock, the approvals and a direct import. A run is `complete` only when all pass.
- **The cost cap.** 60 dollars in total and 12 per run, reserved at the worst case before each call (`whyform/builder/ledger.py`).

## Why this is more than a lookup

A lookup table keyed by the listed ingredient sees only that row. In food, the fact usually sits higher up: in the Open Food Facts taxonomy, most allergen and not-vegan facts sit only on an ancestor (numbers in Results, section 1). So the answer is a walk of unknown length up `IS_A`, then one `CARRIES` edge.

Bar 00102469 declares milk. One hop finds gluten, peanuts and sesame but not milk. The graph walk finds milk through buttermilk, a kind of dairy:

```
en:buttermilk -> en:dairy -> carries en:milk
```

The whey change in the demo is the same walk on the brand's own recipe. Milk is two levels up:

```
recipe -> en:whey-protein-isolate -> en:whey-protein -> en:milk-proteins -> en:milk
```

Three things a graph gives here that a table does not, in one query each:

- **The path is the receipt.** Every rewritten line returns the nodes of the walk that caused it, ending at a source line. A recompute gives a new value, not a reason.
- **A change walks backwards to its lines.** Every line is a `Claim` node with `USES` edges to facts. A change follows those edges in reverse, so it touches only the lines that depend on it. On 200 changes to 1,000 real bars, Whyform recomputes 5.4% of the products a full flat recompute does (10,822 of 200,000, run 2026-12-07) and returns the path behind every rewritten line.
- **Words and layout hang off the same graph.** Readers worry about things, worries are answered by lines, and lines sit in page sections. When the whey change makes the allergy worry heavier, the page reorders itself from the same graph.

What a graph does not win: a flat recompute-and-diff script ties on correctness in both evaluations, and running the flat recompute once per change names the cause of a rewritten line more often than the graph does (Results, section 2). The graph's edge is cost and the path, not correctness.

## How it uses Relate

**Mode: single file.** `whyform.rl` is committed (built by `python -m whyform build`), so judges can open it and query it. The same graph is exported to `docs/data/graph.json` and loaded into `@relate/relate-wasm` 1.5.0 in the browser, where every edit and every drag runs as Cypher. Why single file: one portable artefact a judge can inspect, the same data in CLI, MCP and browser.

**Counts in the browser export (10,374 nodes, 18,834 relationships).** A node with two labels counts under each. The store `whyform.rl` also keeps every recall record (see the next table).

| Node label | Count | Relationship type | Count |
|---|---|---|---|
| `Ingredient` | 5,895 | `IS_A` | 6,348 |
| `Section` | 1,876 | `STYLED_WITH` | 2,404 |
| `Embedding` | 1,843 | `OF_MODEL` | 1,893 |
| `Recall` | 221 | `HAS` | 1,876 |
| `Site` | 179 | `IS` | 1,876 |
| `Fact` | 58 | `EMBEDS` | 1,843 |
| `Loading` | 50 | `LISTS` | 1,663 |
| `Pattern` | 43 | `CITED_IN` | 221 |
| `Claim` | 40 | `USES` | 116 |
| `Component` | 37 | `UNDECLARED` | 112 |
| `Technique` | 28 | `CARRIES` | 76 |
| `Tell` | 25 | `USES_COMPONENT` | 70 |
| `Allergen` | 13 | `FOR` | 50 |
| `Role` | 12 | `SERVES` | 43 |
| `TastePole` | 12 | `IN_PACK` | 40 |
| `PageSlot` | 7 | `DERIVES_FROM` | 38 |
| `Palette` | 7 | `CONTAINS` | 31 |
| `Concern` | 6 | `WORRIES` | 24 |
| `TasteDim` | 6 | `ANSWERED_BY` | 22 |
| `Product` | 4 | `FITS` | 21 |
| `Viewer` | 4 | `POLE` | 12 |
| `Approval` | 3 | `NAMES` | 12 |
| `Source` | 3 | `FROM_SOURCE` | 8 |
| `Genre` | 2 | `SERVES_ROLE` | 7 |
| `Model` | 2 | `FOR_GENRE` | 7 |
| `Part` | 2 | `SUGGESTS` | 7 |
| `Pack` | 1 | `AVOIDS` | 3 |
| `Run` | 1 | `DECIDED` | 3 |
| `Slot` | 1 | `IMPORTED` | 3 |
| | | `OF` | 3 |
| | | `COMPETES_WITH` | 2 |

**What the graph models:**

| Layer | Nodes and relationships |
|---|---|
| Ingredient taxonomy (Open Food Facts) | 5,895 `Ingredient`, 6,348 `IS_A`, `CARRIES` to `Allergen`. Each one has `src` and `line`: the source and the line of the file that states it |
| FDA recall records (openFDA) | 1,574 `Recall` in `whyform.rl` (11,727 nodes in all): recall number, event id, class, report date and whether a printed ingredient list exists. No free text from FDA is stored. The browser export keeps the 221 with a printed list, to stay under 2.6 MB; `Recall -CITED_IN-> Source`, `Recall -LISTS-> Ingredient` (printed tokens that match a name exactly), `Recall -UNDECLARED-> Allergen` |
| Sources | `Source` (url, pinned ref, licence, sha256), `Run -IMPORTED {nodes, rels}-> Source`, `Run -DECIDED-> Approval -OF-> Source`, `Fact -FROM_SOURCE-> Source` (the food facts and the `sources` fact). A completed builder run adds `Run -PLANNED-> Need -MET_BY-> Source`; none is committed yet, so `Need`, `PLANNED` and `MET_BY` are not in the counts |
| The brand's recipe | `Product -CONTAINS-> Part -CONTAINS-> Ingredient`, a rival `Product` via `COMPETES_WITH` |
| Facts | `Fact -DERIVES_FROM-> Fact` (list price, sale, code, savings, ships free, delivered, instalments) and food facts derived from the recipe |
| Lines | `Claim -USES-> Fact` for 20 lines on six surfaces, all listed in the claim pack `data/packs/food.claims.json` (`Claim -IN_PACK-> Pack`): 19 rendered in code, and one template line, the Sources line under the allergy answers |
| Readers | `Viewer -WORRIES {weight}-> Concern -SERVES_ROLE-> Role`, `Viewer -AVOIDS-> Allergen`, `Concern -ANSWERED_BY-> Claim` |
| Client taste | `Client -LEANS {value}-> TasteDim -POLE-> TastePole -NAMES-> Technique`. `Client` and `LEANS` are written when a person sets a taste, so they are not in the counts |
| Real sections | 179 captured pages, `Site -HAS-> Section -IS-> Pattern`, `Section -STYLED_WITH-> Technique`, `Pattern -FITS-> PageSlot` |
| Our design model | `Model <-OF_MODEL- Embedding {x, y, loc} -EMBEDS-> Section`, `Loading -FOR-> Technique`, with a point index on `Embedding.loc` |
| Design data (visual-taxonomy, prior work) | 7 house `Palette` -FOR_GENRE-> `Genre` (the genre's palette rule), `TastePole -SUGGESTS {why}-> Palette`, 37 `Component` with `Pattern -USES_COMPONENT-> Component`, 25 `Tell` (names only), and the role and pattern cards on `Role` and `Pattern`. Each one cites `src`, `file` and `line` |

Role and technique ids are canonical ids from the Iris visual taxonomy (see Prior work). Of the 43 pattern ids, 28 are canonical and 15 are not: they are provisional section types (`prov-*` in the taxonomy) stored without the prefix. Five of the page templates use them: `feature-grid`, `testimonial-wall`, `stats-band`, `steps-band` and `cta-band`. Each `Pattern` node says which it is (`canonical`, and `candidate` with the `prov-` id).

**Every decision is a traversal.**

```cypher
// Does the recipe reach something this reader avoids? (the depth flip: hops 0 finds nothing, hops 8 finds milk)
MATCH (v:Viewer {id: 'allergy-parent'})-[:AVOIDS]->(a:Allergen)
MATCH (:Product {id: 'daybreak-bar-us'})-[:CONTAINS*1..4]->(i:Ingredient)
MATCH up=(i)-[:IS_A*0..8]->(x:Ingredient) MATCH (x)-[:CARRIES]->(a)
RETURN a.id, [n IN nodes(up) | n.id]

// Drag: which real sections are nearest the cursor, for every page slot (anchored on the point index)
MATCH (e:Embedding {model: 'whyform-latent-us'}) WHERE point.distance(e.loc, point({x: $x, y: $y})) < $r
MATCH (e)-[:EMBEDS]->(s:Section)-[:IS]->(p:Pattern)-[:FITS]->(slot:PageSlot) WHERE slot.id IN $slots
RETURN slot.id, p.id, min(point.distance(e.loc, point({x: $x, y: $y})))

// A price edit: only facts downstream of the one you changed are recomputed
MATCH (s:Fact {id: 'daybreak-bar-us:mrp'})<-[:DERIVES_FROM*1..10]-(d:Fact) RETURN d.key
```

**MCP, for your own coding agent.** `python -m whyform.mcp` is an MCP server (stdio) with eight tools: `grow`, `plan_page`, `edit_fact`, `change_recipe`, `why`, `approve_line`, `set_taste`, and a read-only `cypher`. Setup snippets: `whyform/MCP.md`. A hosted copy needs no install: see below.

## How we compare

On 9 Nov 2026 we gave three AI site builders the same two plain briefs from non-designers (a home builder and a fitness coach), on free plans, then asked once for a revision ("make it feel more premium and change the hero to show families"). Our own test; the method is above and the notes are not public.

- **Relume** gave no rationale for its palette, fonts or layout. The revision warned "This will override everything" and regenerated the sitemap, wireframes and design. Both versions added testimonials, stats and certifications that the brief did not give.
- **Framer AI** explained its colours, font and layout when asked in chat, and called them "design judgments based on your brief, not audience-tested findings". Its revision changed the hero only.
- **Figma Make** explained its choices when asked, and its revision kept most sections. Its account of a font change did not match the generated CSS.

Two of the three explain themselves in prose when asked, and two keep earlier sections on a revision. In this small test we found no tool that ties a line of copy to the fact behind it, so that a changed fact rewrites only the lines it touches and each line can show why. That is the part Whyform builds. Whyform is not a full site builder: it has no hosting, no visual editor and no export to those tools.

## Design by dragging

Move the ring across a map of real web page sections and the page rebuilds itself from the sections Relate retrieves. Each product retrieves only from its own market's design model. The same graph builds the product page, its ads, its Google snippet, its schema, its AI-answer text and its launch email.

**Taste.** Six pairs of "which do you prefer", or skip. Research on taste backs asking rather than assuming one house style: people agree about faces and landscapes far more than about designed things such as architecture and art ([Cognition 2018](https://doi.org/10.1016/j.cognition.2018.06.009)), and rank orders of liking shift within two weeks ([Front. Hum. Neurosci. 2017](https://doi.org/10.3389/fnhum.2017.00289)), so **Again** is one press. Six picks are far fewer than those studies used, so the profile is a nudge on a default, not a measurement of a person.

**Readers.** A reader is what they worry about, not their age or country: a parent buying for a child with a milk allergy, a gym regular, a gift buyer who avoids nuts (tree nuts and peanuts, the same set as the "No nut ingredients" badge), a student. In a study of 2.4 million website ratings, age, gender, country and education explained little of what people liked (marginal R² = .07, [CHI 2014](https://eecs.harvard.edu/~kgajos/papers/2014/reinecke14visual.pdf)). Markets: the United States (dollars, pay in four, 30-day returns) and India (rupees, MRP, EMI).

**Every colour has a reason.** The taste picks one of 7 house palettes from visual-taxonomy: the strongest lean toward a pole that suggests a palette wins (`data/packs/palettes.json`; a taste with no lean gets Kokum and Cream). `docs/js/palette.js` derives eight colour roles from it, pushing text to 7:1 and small text to 4.5:1, and picks a label colour for the accent that reaches 4.5:1. A test runs the whole taste grid (5 values on each of 6 dimensions, 15,625 settings): body text and button labels reach 4.5:1 and large text and icons 3:1 in every one. The Why button on the studio page lists each colour with its role, ratio and rule. No colour is claimed to cause a feeling. Before this, the label on filled badges and brand tiles measured 3.07:1 to 4.65:1 (25 colour and finish settings, 8 Dec 2026).

**Our design model.** `scripts/train_latent.py` trains a small linear autoencoder (PCA with two components, found by power iteration in plain Python) per market, on which canonical techniques each real section shows. It places every section on the two-dimensional design map; the browser and the CLI retrieve from it through Relate.

| Model | Trained on | Held-out reconstruction error vs predicting the average section |
|---|---|---|
| `whyform-latent-us` | 865 sections from 103 US and global English-language marketing pages | 41% lower (173 held-out sections) |
| `whyform-latent-in` | 978 sections from 113 India and global marketing pages | 40% lower (196 held-out sections) |

It is small on purpose: it trains in seconds, runs in a browser tab, and each axis is described by canonical technique ids. It has not been tested with people: we have no preference study showing that its layouts beat a simpler choice.

## What Whyform generates

All of it is derived from the graph in your browser, and the Grow step downloads each file:

- the product page, as one HTML file
- a search ad: three headlines and two descriptions, each within Google's responsive search ad length limits (headlines up to 30 characters, descriptions up to 90, per [Google Ads Help](https://support.google.com/google-ads/answer/7684791)). Each part shows its count, and every demo state in the tests fits (`tests/test_ads.py`). When too few true lines fit, the ad is left out (in `copy.txt`)
- the Google title and description
- Open Graph and Twitter tags
- the product schema: price, availability, a description, a drawn product image (PNG), and diet facts as product properties
- an answer for AI assistants, as plain text to show on the visible page (in `copy.txt`)
- `sitemap.xml` and `robots.txt`
- the launch email subject
- a brand kit from your taste profile: a house palette with a reason, type, voice rules and a wordmark. Every colour comes with its role, its use and its contrast ratio, as design tokens (`tokens.json`), CSS variables (`brand.css`) and a table (`brand.md`)
- a product image: the drawn wrapper as a 1200 by 1200 PNG
- keywords derived from the graph

Also emitted: `llms.txt`. Google says Search does not use it.

Not generated: brand names, logos beyond a wordmark, search volumes, backlinks or rankings. No traffic is promised.

## Use the live MCP endpoint

`https://whyform-mcp.told-you-so.workers.dev/mcp` serves the Relate graph to any MCP client over streamable HTTP (protocol `2025-06-18`, JSON replies). No key, no sign-in. Paste this into Cursor's `mcp.json` (or any client that takes a server URL):

```json
{ "mcpServers": { "whyform": { "url": "https://whyform-mcp.told-you-so.workers.dev/mcp" } } }
```

Claude Code: `claude mcp add --transport http whyform https://whyform-mcp.told-you-so.workers.dev/mcp`.

Six tools: `products`, `grow`, `why`, `change_recipe`, `edit_fact` and a read-only `cypher`. The two edits are what-ifs: each reply shows the lines that would change and why, then the edit is undone. Each session gets its own copy of the graph in memory, and `why` remembers the last what-if of that session. Nothing is stored and no model is called. Limits: 30 calls a minute, 64 KB in, 256 KB out, 200 Cypher rows. Writes and `CALL` in Cypher are refused. Three real calls in one session:

```text
change_recipe {"product":"daybreak-bar","action":"swap","ingredient":"en:coconut-oil","with":"en:ghee"}
  -> hero.badges "Vegan. No dairy ingredients. Gluten-free. Seriously good." becomes "Gluten-free"
why {"product":"daybreak-bar","claim":"faq.allergens"}
  -> path recipe > en:ghee > en:butterfat > en:milkfat > en:dairy > faq.allergens; "Contains: nuts." becomes "Contains: milk, nuts."
cypher {"query":"MATCH (:Ingredient {id: \"en:ghee\"})-[:IS_A*1..4]->(a) RETURN a.id AS id"}
  -> en:butterfat, en:milkfat, en:fat, en:oil-and-fat, en:dairy
```

The studio's whey switch is on the US bar: `change_recipe {"product":"daybreak-bar-us","action":"swap","ingredient":"en:pea-protein","with":"en:whey-protein-isolate"}`. A swap or removal of an ingredient the product does not have is refused, and the error lists that product's ingredients.

Check it yourself: `node worker/smoke.mjs https://whyform-mcp.told-you-so.workers.dev/mcp` makes 20 calls over two sessions. The code is in `worker/` (a front Worker and one Durable Object per session, on the unchanged `docs/js/engine.js`). The local server keeps edits and has all eight tools.

## Results (preregistered)

Four evaluations, each preregistered. `bash repro.sh` reruns all four. Every number below is copied from a file in `results/`; `tests/test_docs.py` checks that it still matches. Each one states its tie or its miss.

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

## Try it on your own product

No outside brand has used Whyform yet. Three ways to try your own changes today:

1. **In the studio.** Under **More**, then **More changes**, in Keep it true, add, remove or swap any ingredient by name, or lower the price. Every line that depends on it rewrites itself with its path.
2. **From a terminal**, on a scratch copy of the store:

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt                       # relate-db==1.5.0, nothing else
python -m whyform show daybreak-bar-us                # every line, read from the committed whyform.rl
cp whyform.rl /tmp/wf.rl                              # one scratch copy, so edit and plan share a store
WHYFORM_RL=/tmp/wf.rl python -m whyform edit daybreak-bar-us 'en:pea-protein=>en:whey-protein-isolate'
WHYFORM_RL=/tmp/wf.rl python -m whyform plan daybreak-bar-us allergy-parent
python -m whyform design daybreak-bar-us student '{"density":0.9,"signal":0.8}'
```

`plan` after the whey edit moves the allergy worry from weight 1.0 to 2.0 and the diet worry from second to last (0.6 to 0.18). Without `WHYFORM_RL`, `show`, `plan`, `design` and `edit` work on a temporary copy, so the committed store never changes. Other changes: `+en:milk-solids@"chocolate chips"` adds to a part, `mrp=36` changes a price.

3. **Your own recipe.** Copy `data/demo/daybreak-bar-us.json`, change the name, recipe and prices (ingredient ids are Open Food Facts taxonomy ids), then `python -m whyform build && python -m whyform.export` and serve `docs/`. The studio cannot load a product file yet.

Tests: `python -m unittest` (offline: every source the build reads is committed in `data/sources/`), `npm test` (the browser engine matches Python exactly) and `bash repro.sh` (every test and every measurement, ends with `REPRO OK`).

## Where the data lives

| Path | What |
|---|---|
| `whyform.rl` | The Relate store (single file), committed |
| `docs/data/graph.json` | The same graph for the browser |
| `data/catalogue/bars.json` | 1,000 Open Food Facts cereal and energy bars (real recipes, ODbL), used by the catalogue eval and the studio's catalogue button |
| `data/demo/` | Two demo products (fictional brand "Daybreak"; real ingredient ids) |
| `data/packs/` | Readers and their worries, taste dimensions, page slots, and which palette each taste pole suggests (`palettes.json`) |
| `data/sections/slice.json` | Structure only for 1,876 sections on 179 public pages: page type, region, pattern id and technique ids per section. No copy, headlines or images |
| `data/sections/latent.json` | The trained design models |
| `data/sources/off-ingredients/ingredients.txt` | The Open Food Facts ingredient taxonomy at a pinned commit (ODbL) |
| `data/sources/openfda-food-enforcement/derived.json` | Derived from 1,574 openFDA food enforcement records with "undeclared" in the reason, report dates 2023-01-04 to 2026-11-25 (public domain). The verbatim records hold free text, so they are not committed; the lock pins their sha256. Per record this file holds only the recall number, event id, class, report date, whether a list is printed, the printed tokens that equal a taxonomy name, and which fixed allergen, nut and sulphite words the reason and the other tokens hold. No reason, product description, firm, address or code text. The build and the recall eval read this file. `python scripts/fetch_sources.py --fda` re-fetches the verbatim records into a gitignored path, checks the pinned sha256 and re-derives it |
| `data/sources/vt/design.json` | A curated slice of visual-taxonomy at `d5b077c` (prior work, Apache-2.0 per NOTICE): 7 house palettes, 2 genre palette rules, 12 role cards, 53 pattern cards, 37 components, 25 tell names and 11 provisional section types, each with its file and line. Third-party text, brand names, screenshot paths, site colour sets, critiques of named sites, checker fields, images, the fonts catalogue and the palettes credited to another creator are left out. Refetch with `WHYFORM_VT=<a local clone> python scripts/fetch_sources.py vt` |
| `data/sources.lock.json` | Each source's url, pinned ref, licence, parser, fetch time, bytes and sha256 (for visual-taxonomy, also each file read) |
| `runs/` | Builder runs, one folder each, and the briefs (`runs/README.md`) |
| `tests/fixtures/ingredients-min.txt` | A small cut of the Open Food Facts taxonomy for tests |

Rebuild from source, offline: `python -m whyform build && python -m whyform.export`. The build checks every committed snapshot (for openFDA, the derived file) against its sha256 in the lock file and makes no network call. Two builds give the same `docs/data/graph.json`, byte for byte. To refetch the snapshots (needs network): `python scripts/fetch_sources.py`.

## Limits

- Output is a draft for a person to approve. It is not a legal label and not an allergy safety check. Open Food Facts says its data "must not be used for medical purposes"; the brand's own recipe and supplier specifications stay the source of truth.
- No outside user yet. The builder harness is run on one domain, food, and only on fixture runs until the owner's run `food-001` is committed. A new domain may need an import tool written by a person. A plan is one run, not a benchmark, and source reuse would rest on one pair of plans.
- The held-out evaluation uses synthetic products. The catalogue evaluation uses real products with synthetic supplier links. Seeded faults are easier than real ones, so the fault counts are an upper bound. The recall lists are partial: a walk sees only what was printed.
- A flat recompute ties with the graph on correctness, and a flat recompute run once per change names causes more often. In Python the graph is slower at p95.
- Design retrieval and the taste profile have not been tested with people. The demo brand's reviews are sample numbers, labelled "Sample numbers, fictional brand".
- Recipe edits always recompute the three food facts (allergens, vegan, vegetarian), all of which depend on the recipe; price edits recompute only the facts downstream of the one changed.
- A drag position not yet visited takes 61.58 ms at p50 and 70.61 ms at p95 in Relate WebAssembly (Node 22, n = 200 positions: 2 products, 4 readers, a 5 by 5 grid across the map; `node scripts/bench_design.mjs`, `results/design-browser.json`, 2026-12-07). Positions already visited are cached and run no query.
- The pinned Open Food Facts file comments out the barley malt extract parent of barley malt syrup, so the walk draws no gluten from it. 17 of the 1,000 bars list it. Whyform never writes Gluten-free without a certificate, so no free-from line is affected; the allergy answer omits gluten from that ingredient. This is the upstream file's state, not a statement about any bar's label.
- The browser graph loads more slowly since the sources were added. Measured 2026-12-08 in Node 22, median of 5 loads: the food slice (no design sections) loads in 659 ms against 408 ms before (+62%), and the full export in 2,403 ms against 2,210 ms (+9%). The design data added 38,556 bytes after that measurement: `docs/data/graph.json` is 2,321,276 bytes.
- Reviews are never written by Whyform. Review templates show empty, labelled slots until real reviews exist, and social proof is hidden under 20 reviews.

## Prior work, tools and AI use

- **Prior work (disclosed):** the Iris visual taxonomy in `ak9381/visual-taxonomy` at commit `d5b077c` (before the contest, same author), whose canonical pattern, role and technique ids are reused here, the anatomy captures of public pages it produced, the design data slice in `data/sources/vt/design.json`, its palette code (`docs/js/palette.js` is ported from its `site/palette.js`). The author licenses the reused data and code under Apache-2.0 (NOTICE). Everything else in this repository was built during the contest.
- **Third-party:** Relate (`relate-db` 1.5.0 and `@relate/relate-wasm` 1.5.0, Apache-2.0, Neo4j). Open Food Facts ingredient taxonomy (ODbL 1.0, see NOTICE). openFDA food enforcement records (public domain, see NOTICE). Google Fonts (Instrument Serif, Public Sans, IBM Plex Mono).
- **AI use:** code, tests and copy were written with Claude Code under the author's direction and review. The builder's planning step calls Claude through the Anthropic API at build time only; the owner approves every source and mapping, and the import tools are deterministic. That real run is not committed yet, so no model has planned the committed graph. No model runs in the site, the CLI or either MCP server: no API key is needed and nothing is sent anywhere.

## Licence

Code: Apache-2.0 (`LICENSE`). Ingredient data and data derived from it: ODbL 1.0 (`NOTICE`).
