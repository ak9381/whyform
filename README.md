# Whyform

**Keep it true. When a fact behind a product changes, Whyform rewrites every line it touches and shows why.**

Demo: a fictional food brand on real Open Food Facts data.

On 905 real Open Food Facts bars, an ingredient-only lookup misses 1,436 of 2,268 allergens the bars declare (63.3%); walking the taxonomy misses 490 (21.6%) (`results/CATALOGUE.md`). Whyform walks the taxonomy in one Relate graph. Bar 00102469 declares milk. One hop finds gluten, peanuts and sesame but not milk. The graph walk finds milk through buttermilk, a kind of dairy:

```
en:buttermilk -> en:dairy -> carries en:milk
```

The same walk keeps a brand's own lines true. A supplier switches a protein bar from pea protein to whey protein isolate. The product page still says "Vegan" and "No dairy ingredients", and so do the ads, the Google snippet and the launch email. Whyform builds every one of those lines from the graph, so the change rewrites the eleven lines it touches, the tagline among them, and shows the path. Milk is two levels up:

```
recipe -> en:whey-protein-isolate -> en:whey-protein -> en:milk-proteins -> en:milk
```

The page re-orders itself to warn a parent buying for a child with a milk allergy. Daybreak is fictional. A real FDA recall record, F-0926-2023, shows the same kind of path from a printed list: cream cheese, a kind of cheese, a kind of dairy, which carries milk (Results, section 3). The India product tells the same story with coconut oil becoming ghee.

On 200 changes to 1,000 real bars, Whyform recomputes 5.4% of the products a full flat recompute does (10,822 of 200,000, run 2026-12-07) and returns the path behind every rewritten line.

## Why this matters

In FDA recalls for major food allergens from fiscal years 2013 to 2019, labelling errors caused 71.1% of the recalls with a known root cause (914 of 1,286), and milk was the most common allergen (37.5%) (Sharma, Ma and Luccioli, J. Food Protection 2023, https://doi.org/10.1016/j.jfp.2023.100069). In U.S. PIRG Education Fund's count of 2024 US food recall announcements, undeclared allergens or ingredients were the top cause: 101 of 296 (34%) ([Food for Thought 2025](https://pirg.org/illinois/edfund/resources/food-for-thought-2025/)). A lookup that reads only the listed ingredient misses most declared allergens on real bars (above). Whyform's output is a draft for a person, never a label or a safety check.

**Live: https://whyform.pages.dev** (studio: https://whyform.pages.dev/studio). Everything runs in your browser tab.

![The landing: the claim graph of the bar. Pea protein becomes whey, the path to milk lights up and the claims hanging off the graph rewrite themselves.](docs/img/landing.png)

![The studio after "Pea protein to whey": one hop finds nothing, the graph finds milk 2 hops up, and the diet answer moves down.](docs/img/studio-whey.png)

## Review in 60 seconds

1. Open https://whyform.pages.dev/studio?demo=whey. The graph loads into Relate (WebAssembly) in your tab. No key, no server.
2. Press **Make the switch** (your supplier switches pea protein to whey) and read the panel: one hop finds nothing, the graph finds milk 2 hops up, and 11 lines are rewritten. The path ends at its source line in the Open Food Facts taxonomy. Press **Show the lines** to see the path behind any of them, or **Undo**.
3. Under **On real data**, press **Same switch on 1,000 real bars**. The same change ripples through every real bar we linked to a test pea-protein supplier.
4. Press **Find a bar one hop misses**. Open Food Facts bar 00102469 declares milk; one hop finds gluten, peanuts and sesame but not milk; the graph walk finds milk through buttermilk, a kind of dairy. Or search any of the 1,000 bars by code or ingredient.

On your machine, after the setup below (Python 3.12 venv, Node 22): `python3 -m http.server -d docs 8000`, then open http://localhost:8000/studio.html?demo=whey. `bash repro.sh` reruns every test and every measurement in about a minute and a half, and ends with `REPRO OK`.

## Second feature: design the page by dragging

Move a cursor across a map of real web page sections and the page rebuilds itself from the sections Relate retrieves. Each product retrieves only from its own market's design model. The same graph builds the product page, its ads, its Google snippet, its schema, its AI-answer text and its launch email.

## Longer tour

1. Open https://whyform.pages.dev/studio (or serve the folder yourself: `python3 -m http.server -d docs 8000`, then http://localhost:8000/studio.html). The whole graph loads into Relate compiled to WebAssembly in your tab. No key, no server.
2. Follow the steps on the rail: a short brief (your product name and market), the Graph step (the builder's plan, where the owner approves each source and mapping and saves the approvals as a file; once a completed run is in the graph it shows that run read-only), six quick taste pairs (or skip) and your taste on the map, pick a reader, then **drag the ring on the design map** (Design). The preview switches between Page, Ads, Google result, AI answer and Email; **Why** shows each section's page job, its pattern and a design hypothesis label. Each slot of the page is retrieved from the nearest real sections; the strings show which ones. The line under the map reports how long Relate took on your machine.
3. In **Keep it true**, press **Make the switch**. The panel reads: one hop finds nothing, the graph finds milk 2 hops up, 11 lines rewritten, and "Kept: the returns answer. Approved and still true."
4. The **Graph** step also holds the canvas of the product's neighbourhood (eye or tree view, hops and spacing sliders); click any dot to see its source line. **Grow** downloads every output.

Or from a terminal (Python 3.12):

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt                       # relate-db==1.5.0, nothing else
python -m whyform show daybreak-bar-us                # every line, read from the committed whyform.rl
python -m whyform plan daybreak-bar-us allergy-parent # the page order for this reader
cp whyform.rl /tmp/wf.rl                              # one scratch copy, so edit and plan share a store
WHYFORM_RL=/tmp/wf.rl python -m whyform edit daybreak-bar-us 'en:pea-protein=>en:whey-protein-isolate'
WHYFORM_RL=/tmp/wf.rl python -m whyform plan daybreak-bar-us allergy-parent
python -m whyform design daybreak-bar-us student '{"density":0.9,"signal":0.8}'
python -m unittest                                    # offline: every source is committed in data/sources/
npm test                                              # the browser engine matches Python exactly
bash repro.sh                                         # every test and every measurement, ends with REPRO OK
```

`plan` after the whey edit moves the allergy worry up (weight 1.0 to 2.0) and drops diet from second to last:

```
Before the edit                                     After the edit
Is it safe for someone with an allergy?  1.0        Is it safe for someone with an allergy?  2.0
Does it fit how I eat?                   0.6        Why this and not the usual one?          0.5
Why this and not the usual one?          0.5        Has anyone like me liked it?             0.4
Has anyone like me liked it?             0.4        Will it reach me, and what if ...?       0.3
Will it reach me, and what if ...?       0.3        What does it cost me, really?            0.2
What does it cost me, really?            0.2        Does it fit how I eat?                   0.18
```

Without `WHYFORM_RL`, `show`, `plan`, `design` and `edit` work on a temporary copy, so the committed store never changes.

## Use case

D2C brands keep the same facts in many places: the product page, ads, the Google result, the product schema, answers that AI assistants quote, emails. When a fact changes (a supplier swaps an ingredient, the price drops, the shipping threshold moves), derived claims go stale: "No dairy ingredients" stays on a bar that now contains whey, "Ships free" stays after the price fell under the threshold. Today teams use find-and-replace or regenerate everything.

Whyform is a builder, not a checker. It generates every line from the graph, so a change re-derives exactly the lines it touches and leaves approved wording alone unless it became untrue. The same graph designs the page: the client's taste, the reader's worries and the product's facts decide which real section patterns fill each slot and in what order.

Readers in the demo: a parent buying for a child with a milk allergy, a gym regular, a gift buyer who avoids nuts (tree nuts and peanuts, the same set as the "No nut ingredients" badge), a student. Markets: the United States (dollars, pay in four, 30-day returns) and India (rupees, MRP, EMI).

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

Not generated: brand names, logos beyond a wordmark, search volumes, backlinks or rankings.

## How it uses Relate

**Mode: single file.** `whyform.rl` is committed (built by `python -m whyform build`), so judges can open it and query it. The same graph is exported to `docs/data/graph.json` and loaded into `@relate/relate-wasm` 1.5.0 in the browser, where every edit and every drag runs as Cypher. Why single file: one portable artefact a judge can inspect, the same data in CLI, MCP and browser.

**What the graph models (10,374 nodes, 18,834 relationships):**

| Layer | Nodes and relationships |
|---|---|
| Ingredient taxonomy (Open Food Facts) | 5,895 `Ingredient`, 6,348 `IS_A`, `CARRIES` to `Allergen`. Each one has `src` and `line`: the source and the line of the file that states it |
| FDA recall records (openFDA) | 1,574 `Recall` in `whyform.rl` (11,727 nodes in all): recall number, event id, class, report date and whether a printed ingredient list exists. No free text from FDA is stored. The browser export keeps the 221 with a printed list, to stay under 2.6 MB; `Recall -CITED_IN-> Source`, `Recall -LISTS-> Ingredient` (printed tokens that match a name exactly), `Recall -UNDECLARED-> Allergen` |
| Sources | `Source` (url, pinned ref, licence, sha256), `Run -IMPORTED {nodes, rels}-> Source`, `Run -DECIDED-> Approval -OF-> Source`, `Fact -FROM_SOURCE-> Source` (the food facts and the `sources` fact) |
| The brand's recipe | `Product -CONTAINS-> Part -CONTAINS-> Ingredient`, a rival `Product` via `COMPETES_WITH` |
| Facts | `Fact -DERIVES_FROM-> Fact` (list price, sale, code, savings, ships free, delivered, instalments) and food facts derived from the recipe |
| Lines | `Claim -USES-> Fact` for 20 lines on six surfaces, all listed in the claim pack `data/packs/food.claims.json` (`Claim -IN_PACK-> Pack`): 19 rendered in code, and one template line, the Sources line under the allergy answers |
| Readers | `Viewer -WORRIES {weight}-> Concern -SERVES_ROLE-> Role`, `Viewer -AVOIDS-> Allergen`, `Concern -ANSWERED_BY-> Claim` |
| Client taste | `Client -LEANS {value}-> TasteDim -POLE-> TastePole -NAMES-> Technique` |
| Real sections | 179 captured pages, `Site -HAS-> Section -IS-> Pattern`, `Section -STYLED_WITH-> Technique`, `Pattern -FITS-> PageSlot` |
| Our design model | `Model <-OF_MODEL- Embedding {x, y, loc} -EMBEDS-> Section`, `Loading -FOR-> Technique`, with a point index on `Embedding.loc` |
| Design data (visual-taxonomy, prior work) | 7 house `Palette` -FOR_GENRE-> `Genre` (the genre's palette rule), `TastePole -SUGGESTS {why}-> Palette`, 37 `Component` with `Pattern -USES_COMPONENT-> Component`, 25 `Tell` (names only), and the role and pattern cards on `Role` and `Pattern`. Each one cites `src`, `file` and `line` |

Role and technique ids are canonical ids from the Iris visual taxonomy (see Prior work). Of the 43 pattern ids, 28 are canonical and 15 are not: they are provisional section types (`prov-*` in the taxonomy) stored without the prefix. Five of the page templates use them: `feature-grid`, `testimonial-wall`, `stats-band`, `steps-band` and `cta-band`. Each `Pattern` node says which it is (`canonical`, and `candidate` with the `prov-` id).

**Every colour has a reason.** The taste picks one of 7 house palettes from visual-taxonomy: the strongest lean toward a pole that suggests a palette wins (`data/packs/palettes.json`; a taste with no lean gets Kokum and Cream). `docs/js/palette.js` derives eight colour roles from it, pushing text to 7:1 and small text to 4.5:1, and picks a label colour for the accent that reaches 4.5:1. A test runs the whole taste grid (5 values on each of 6 dimensions, 15,625 settings): body text and button labels reach 4.5:1 and large text and icons 3:1 in every one. The Why button on the studio page lists each colour with its role, ratio and rule. Before this, the label on filled badges and brand tiles measured 3.07:1 to 4.65:1 (25 colour and finish settings, 8 Dec 2026).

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

**Agents.** `python -m whyform.mcp` is an MCP server (stdio) with eight tools: `grow`, `plan_page`, `edit_fact`, `change_recipe`, `why`, `approve_line`, `set_taste`, and a read-only `cypher`. Setup snippets: `whyform/MCP.md`. A hosted copy needs no install: see below.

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

Check it yourself: `node worker/smoke.mjs https://whyform-mcp.told-you-so.workers.dev/mcp` makes 20 calls over two sessions. The code is in `worker/` (a front Worker and one Durable Object per session, on the unchanged `docs/js/engine.js`). The local server below keeps edits and has all eight tools.

## Our design model

`scripts/train_latent.py` trains a small linear autoencoder (PCA with two components, found by power iteration in plain Python) per market, on which canonical techniques each real section shows. It places every section on the two-dimensional design map; the browser and the CLI retrieve from it through Relate.

| Model | Trained on | Held-out reconstruction error vs predicting the average section |
|---|---|---|
| `whyform-latent-us` | 865 sections from 103 US and global English-language marketing pages | 41% lower (173 held-out sections) |
| `whyform-latent-in` | 978 sections from 113 India and global marketing pages | 40% lower (196 held-out sections) |

It is small on purpose: it trains in seconds, runs in a browser tab, and each axis is described by canonical technique ids. It has not been tested with people: we have no preference study showing that its layouts beat a simpler choice.

## Results (preregistered)

Four evaluations, each preregistered. `bash repro.sh` reruns all four. Every number below is copied from a file in `results/`; `tests/test_docs.py` checks that it still matches.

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

Read it honestly: (c) ties with the graph on correctness. The graph's win over (c) is cost: it recomputes 5.4% of the products (c) recomputes. In Python wall time the graph is slower than (c) at p95 (99.09 ms against 16.01 ms per change). Why: each change runs one graph traversal in Relate from Python, while (c) is a plain loop over 1,000 products in memory. In Relate WebAssembly (Node 22) the graph's p50 is 19.29 ms per change (n = 200 changes, 1,000 products, `results/catalogue-browser.json`, 2026-12-07). On the real recipes, an ingredient-only lookup misses 1,436 of 2,268 declared allergens (63.3%, n = 905 products); the taxonomy walk misses 490 (21.6%). 3 ingredient and property pairs have equal-depth ancestors that disagree; ties are broken alphabetically. Pass rule: **met** (all four clauses). On 8 Dec the vegan answer rule changed (it now names only animal-derived ingredients), so the baselines' counts and the C3 n moved; the graph's wrong lines (0) and products recomputed did not. See the dated note at the end of `eval/PREREG-catalogue.md`.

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

Pass rule: **pass** (the walk in at least 40% of records and one hop in under 10%). The pilot of 7 Dec, seen before the preregistration, is disclosed in `results/RECALLS.md`. 17 of the 20 walk paths go through butter, which the taxonomy files under dairy. A walk can only reach milk when a milk source was printed; no graph sees an ingredient that was never written down. Built to catch, as a draft for a person to check. The example by the fixed rule is recall F-0926-2023 (Class II; no Class I record had a path of two or more hops). FDA names undeclared milk, and the printed list has cream cheese:

```
en:cream-cheese -> en:cheese -> en:dairy -> carries en:milk
```

The wheat, egg and tree nut tables are secondary and change no pass rule: the walk derives none of them in the records that count (row 5). A list that says "flour" reaches no gluten in this taxonomy.

### 4. Builder harness (fixture runs, run 2026-12-08)

`eval/PREREG-builder.md` governs it. The owner's real run, `food-001`, is not committed yet, so these numbers come from the committed fixture runs (hand-written responses, approvals by a script). `python eval/run_builder.py` reruns unchanged once it is. Citation precision as preregistered: **fail**, 19,050 of 19,118 imported facts in `whyform.rl` confirmed (99.64%), because 68 `IS_A` edges cite a line that names the parent by a synonym. Under a rule added after seeing the data (dated note), 19,118 of 19,118; the builder's check runs under that rule, so these edges do not block the owner's run. Seeded faults: the check as first built caught 1 of 12. A revised check caught 12 of 12 in a blind retest with new targets fixed in a dated note before the run (and 12 of 12 on the first faults after the rewrite, which is not evidence). Some of its rules compare with the importer's own output, so they cannot catch an importer fault. Two offline rebuilds give the committed export, and both fixture runs replay byte for byte. Spent on model calls so far: 0.00 dollars. Details: `results/BUILDER.md`.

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
| `data/sources/openfda-food-enforcement/records.json` | 1,574 openFDA food enforcement records with "undeclared" in the reason, report dates 2023-01-04 to 2026-11-25, verbatim (public domain). Only the recall number, event id, class, report date, the allergen words that FDA's reason names and the printed tokens that match a taxonomy name exactly enter the graph. No free text from a record (reason, product description, firm, address, codes) is stored in the graph or shown. The recall eval reads the reason from this file |
| `data/sources/vt/design.json` | A curated slice of visual-taxonomy at `d5b077c` (prior work, Apache-2.0 per NOTICE): 7 house palettes, 2 genre palette rules, 12 role cards, 53 pattern cards, 37 components, 25 tell names and 11 provisional section types, each with its file and line. Third-party text, brand names, screenshot paths, site colour sets, critiques of named sites, checker fields, images, the fonts catalogue and the palettes credited to another creator are left out. Refetch with `WHYFORM_VT=<a local clone> python scripts/fetch_sources.py vt` |
| `data/sources.lock.json` | Each source's url, pinned ref, licence, parser, fetch time, bytes and sha256 (for visual-taxonomy, also each file read) |
| `tests/fixtures/ingredients-min.txt` | A small cut of the Open Food Facts taxonomy for tests |

Rebuild from source, offline: `python -m whyform build && python -m whyform.export`. The build checks every snapshot against its sha256 in the lock file and makes no network call. Two builds give the same `docs/data/graph.json`, byte for byte. To refetch the snapshots (needs network): `python scripts/fetch_sources.py`.

## Limits

- Output is a draft for a person to approve. It is not a legal label and not an allergy safety check. Open Food Facts says its data "must not be used for medical purposes"; the brand's own recipe and supplier specifications stay the source of truth.
- The held-out evaluation uses synthetic products. The catalogue evaluation uses real products with synthetic supplier links. Design retrieval has not been tested with people.
- Recipe edits always recompute the three food facts (allergens, vegan, vegetarian), all of which depend on the recipe; price edits recompute only the facts downstream of the one changed.
- A drag position not yet visited takes 61.58 ms at p50 and 70.61 ms at p95 in Relate WebAssembly (Node 22, n = 200 positions: 2 products, 4 readers, a 5 by 5 grid across the map; `node scripts/bench_design.mjs`, `results/design-browser.json`, 2026-12-07). Positions already visited are cached and run no query.
- The pinned Open Food Facts file comments out the barley malt extract parent of barley malt syrup, so the walk draws no gluten from it. 17 of the 1,000 bars list it. Whyform never writes Gluten-free without a certificate, so no free-from line is affected; the allergy answer omits gluten from that ingredient. This is the upstream file's state, not a statement about any bar's label.
- The browser graph loads more slowly since the sources were added. Measured 2026-12-08 in Node 22, median of 5 loads: the food slice (no design sections) loads in 659 ms against 408 ms before (+62%), and the full export in 2,403 ms against 2,210 ms (+9%). The design data added 38,556 bytes after that measurement: `docs/data/graph.json` is 2,321,276 bytes.
- Reviews are never written by Whyform. Review templates show empty, labelled slots until real reviews exist, and social proof is hidden under 20 reviews.

## Prior work, tools and AI use

- **Prior work (disclosed):** the Iris visual taxonomy in `ak9381/visual-taxonomy` at commit `d5b077c` (before the contest), whose canonical pattern, role and technique ids are reused here, the anatomy captures of public pages it produced, the design data slice in `data/sources/vt/design.json`, and its palette code: `docs/js/palette.js` is ported from its `site/palette.js`. The author licenses both under Apache-2.0 (NOTICE). Everything else in this repository was built during the contest.
- **Third-party:** Relate (`relate-db` 1.5.0 and `@relate/relate-wasm` 1.5.0, Apache-2.0, Neo4j). Open Food Facts ingredient taxonomy (ODbL 1.0, see NOTICE). openFDA food enforcement records (public domain, see NOTICE). Google Fonts (Instrument Serif, Public Sans, IBM Plex Mono).
- **AI tools:** the code, tests and copy were written with Claude Code (Anthropic) under the author's direction and review. No AI model runs inside Whyform: no API key is needed and nothing is sent anywhere.

## Licence

Code: Apache-2.0 (`LICENSE`). Ingredient data and data derived from it: ODbL 1.0 (`NOTICE`).
