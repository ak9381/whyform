# Whyform in detail

The parts of the README that are reference: the longer path through the studio, the graph's counts, its queries, the design model, every file Whyform makes, the hosted MCP endpoint, the terminal and where the data lives.

## The story, in the studio's order

1. **Brief.** Name the product, or load your own product file.
2. **Domain graph.** Three sources, each pinned. 12 of the demo bar's 20 lines trace to a source. Today's graph comes from an offline build with no model call, plus the 12 section picks of one real Claude run, food-refs-001 (10 Dec 2026). No model planned the imported data and no owner approved it.
3. **Taste, Reader, Design.** Six quick taste pairs, pick a reader, then drag the ring on the design map. The page and the ads rebuild from real web page sections, placed by our own small design model.
4. **Keep it true.** The supplier switches pea protein to whey. One hop finds nothing. The graph finds milk 2 hops up. 11 lines rewrite themselves, the diet answer drops to the bottom, and approved lines that are still true are kept.
5. **Grow.** The page, ads, Google result, AI answer, email, product schema and a brand kit, each with a **Why**.

## The longer path through the studio

1. Open https://whyform.pages.dev/studio?demo=whey. The graph loads into Relate (WebAssembly) in your tab and the studio opens on **Keep it true**.
2. Press **Make the switch** (your supplier switches pea protein to whey). The panel shows 11 lines rewritten, the hop chain from whey to milk with a cross on the hop that finds nothing, "2 hops" and "1 kept", then the path of one rewritten line down to its source line, with a button for each other line; the page strikes the old lines and marks the new ones. The diet answer drops to the bottom of the page. The same button now reads **Undo**.
3. Pick any rewritten line under the path: its path ends at its source line in the Open Food Facts taxonomy, and the panel reads "Kept: the returns answer. Approved and still true." Press **Why** (top right of the preview): the panel adds that one hop finds nothing and the graph finds milk 2 hops up. Each page section shows its page job, its pattern and the real sections behind it.
4. Under **On real data**, on the step itself, press **Replay an FDA recall**: record F-0926-2023, where the printed list has cream cheese and the walk reaches milk. Or press **Find a bar one hop misses** (Open Food Facts bar 00102469). Press **More**; under **Before you change it**, type milk and press **Walk**: one graph walk names the lines on your bar that read it and the real bars that reach it, with the time.
5. Press **Domain graph** on the rail. Three tiles count what each source imported, beside the chips "Built by our import script" and "12 of 20 lines of your copy trace to a source". Press **Why**: it reads "What this graph was built from" and "Built by our import script from source data.", then the 3 sources, each with its pinned ref, "Pinned in the committed lock file" and what it imported. Click any dot on the canvas to see its source line.

## Try it on your own product

Nobody outside the team has used Whyform yet. Three ways to try your own:

1. **Your product file, in the studio.** On the Brief, press the upload icon beside the name and pick a JSON file in the shape of the [sample file](../docs/data/sample-product.json) (name, market, recipe of Open Food Facts taxonomy ids, prices). It is read in your tab and never leaves it. Ids not in the taxonomy are named and left out. Every line starts as a draft, and our sample labels and brand stay off it.
2. **Change the demo.** Under **More** in Keep it true, add, remove or swap any ingredient by name, or lower the price.
3. **From a terminal**: `python -m whyform show daybreak-bar-us`, `edit` and `plan` on a scratch copy of the store (`results/DETAILS.md`).

## The graph, counted

**Counts in the browser export (10,395 nodes, 23,497 relationships).** A node with two labels counts under each. The store `whyform.rl` also keeps every recall record (see the layer table in the README). Under the hood counts the tab as it is now, so the number grows: 11,396 nodes once the 1,000 real bars and their shared supplier part are loaded (1,001 nodes), and 11,397 in the studio, where a saved taste adds one `Client` node. The header says so ("with 1,001 real-bar nodes and 1 taste node").

| Node label | Count | Relationship type | Count |
|---|---|---|---|
| `Ingredient` | 5,895 | `IS_A` | 6,348 |
| `Section` | 1,876 | `HAS_ELEMENT` | 3,323 |
| `Embedding` | 1,843 | `STYLED_WITH` | 2,404 |
| `Recall` | 221 | `OF_MODEL` | 1,893 |
| `Site` | 179 | `HAS` | 1,876 |
| `Fact` | 58 | `IS` | 1,876 |
| `Component` | 53 | `EMBEDS` | 1,843 |
| `Loading` | 50 | `LISTS` | 1,663 |
| `Pattern` | 43 | `SHOWS` | 1,328 |
| `Claim` | 40 | `CITED_IN` | 221 |
| `Technique` | 28 | `USES` | 116 |
| `Tell` | 25 | `UNDECLARED` | 112 |
| `Allergen` | 13 | `CARRIES` | 76 |
| `Role` | 12 | `USES_COMPONENT` | 70 |
| `TastePole` | 12 | `FOR` | 50 |
| `PageSlot` | 7 | `SERVES` | 43 |
| `Palette` | 7 | `IN_PACK` | 40 |
| `Concern` | 6 | `DERIVES_FROM` | 38 |
| `TasteDim` | 6 | `CONTAINS` | 31 |
| `ImageRole` | 4 | `WORRIES` | 24 |
| `Product` | 4 | `ANSWERED_BY` | 22 |
| `Viewer` | 4 | `FITS` | 21 |
| `Approval` | 3 | `NAMES` | 12 |
| `Source` | 3 | `PICKED` | 12 |
| `Genre` | 2 | `POLE` | 12 |
| `Model` | 2 | `FROM_SOURCE` | 8 |
| `Part` | 2 | `FOR_GENRE` | 7 |
| `Run` | 2 | `SERVES_ROLE` | 7 |
| `Pack` | 1 | `SUGGESTS` | 7 |
| `Slot` | 1 | `AVOIDS` | 3 |
| | | `DECIDED` | 3 |
| | | `IMPORTED` | 3 |
| | | `OF` | 3 |
| | | `COMPETES_WITH` | 2 |

Role and technique ids are canonical ids from the Iris visual taxonomy (see Prior work). Of the 43 pattern ids, 28 are canonical and 15 are not: they are provisional section types (`prov-*` in the taxonomy) stored without the prefix. Five of the page templates use them: `feature-grid`, `testimonial-wall`, `stats-band`, `steps-band` and `cta-band`. Each `Pattern` node says which it is (`canonical`, and `candidate` with the `prov-` id).

## More queries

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

**How deep is milk in real bars.** A console chip, one read-only statement over the 1,000 real bars (they load into the tab first): for each bar that reaches milk, the fewest `IS_A` hops from one of its ingredients to an ingredient that carries milk.

```cypher
MATCH (:Allergen {id: $allergen})<-[:CARRIES]-(x:Ingredient)
MATCH up=(x)<-[:IS_A*0..8]-(i:Ingredient)
MATCH (i)<-[:CONTAINS*1..2]-(p:Product {catalogue: true})
WITH p, min(length(up)) AS hops
RETURN hops, count(p) AS bars
ORDER BY hops
```

Its real output with `{"allergen": "en:milk"}` (Relate WebAssembly, checked by `tests/js/hood.test.mjs`): 256 bars in all.

```text
hops  bars
0     79
1     104
2     71
3     2
```

**Console guards.** Read-only; at most 2,048 characters, 8 hops, 200 rows (the first 20 are shown) and 2 s. Also refused: an undirected pattern (`keep every relationship one way: all -> or all <-`), two patterns that are not joined (`two patterns are not joined (a cartesian product)`), `UNION`, `range()` and `reduce()`, more than one `UNWIND` or `IN`, and more than 2 variable-length paths.

## Design by dragging

Move the ring across a map of real web page sections and the page rebuilds itself from the sections Relate retrieves. Each product retrieves only from its own market's design model. One graph builds the product page, its ads, its Google snippet, its schema, its AI-answer text and its launch email.

**Taste.** Six pairs of "which do you prefer", or skip. Research on taste backs asking rather than assuming one house style: people agree about faces and landscapes far more than about designed things such as architecture and art ([Cognition 2018](https://doi.org/10.1016/j.cognition.2018.06.009)), and rank orders of liking shift within two weeks ([Front. Hum. Neurosci. 2017](https://doi.org/10.3389/fnhum.2017.00289)), so **Again** is one press. Six picks are far fewer than those studies used, so the profile is a nudge on a default, not a measurement of a person.

**Readers.** A reader is what they worry about, not their age or country: a parent buying for a child with a milk allergy, a gym regular, a gift buyer who avoids nuts (tree nuts and peanuts, the same set as the "No nut ingredients" badge), a student. In a study of 2.4 million website ratings, age, gender, country and education explained little of what people liked (marginal R² = .07, [CHI 2014](https://eecs.harvard.edu/~kgajos/papers/2014/reinecke14visual.pdf)). Markets: the United States (dollars, pay in four, 30-day returns) and India (rupees, MRP, EMI).

**Every colour has a reason.** The taste picks one of 7 house palettes from visual-taxonomy: the strongest lean toward a pole that suggests a palette wins (`data/packs/palettes.json`; a taste with no lean gets Kokum and Cream). `docs/js/palette.js` derives eight colour roles from it, pushing text to 7:1 and small text to 4.5:1, and picks a label colour for the accent that reaches 4.5:1. A test runs the whole taste grid (5 values on each of 6 dimensions, 15,625 settings): body text and button labels reach 4.5:1 and large text and icons 3:1 in every one. The Why button on the studio page lists each colour with its role, ratio and rule. No colour is claimed to cause a feeling. Before this, the label on filled badges and brand tiles measured 3.07:1 to 4.65:1 (25 colour and finish settings, 8 Dec 2026).

**Our design model.** `scripts/train_latent.py` trains a small linear model, PCA, our autoencoder (two components, found by power iteration in plain Python), one per market, on which canonical techniques each real section shows. It places every section on the two-dimensional design map; the browser and the CLI retrieve from it through Relate.

| Model | Trained on | Held-out reconstruction error vs predicting the average section |
|---|---|---|
| `whyform-latent-us` | 865 sections from 103 US and global English-language marketing pages | 41% lower (173 held-out sections) |
| `whyform-latent-in` | 978 sections from 113 India and global marketing pages | 40% lower (196 held-out sections) |

It is small on purpose: it trains in seconds, runs in a browser tab, and each axis is described by canonical technique ids. It has not been tested with people: we have no preference study showing that its layouts beat a simpler choice.

Words and layout hang off one graph. Readers worry about things, worries are answered by lines, and lines sit in page sections. When the whey change makes the allergy worry heavier, the page reorders itself.

**The reader and design layers in the graph.**

| Layer | Nodes and relationships |
|---|---|
| Readers | `Viewer -WORRIES {weight}-> Concern -SERVES_ROLE-> Role`, `Viewer -AVOIDS-> Allergen`, `Concern -ANSWERED_BY-> Claim` |
| Client taste | `Client -LEANS {value}-> TasteDim -POLE-> TastePole -NAMES-> Technique` |
| Real sections | 179 captured pages, `Site -HAS-> Section -IS-> Pattern`, `Section -STYLED_WITH-> Technique`, `Pattern -FITS-> PageSlot` |
| Our design model | `Model <-OF_MODEL- Embedding {x, y, loc} -EMBEDS-> Section`, `Loading -FOR-> Technique`, with a point index on `Embedding.loc` |
| Design data (visual-taxonomy, prior work) | 7 house `Palette` -FOR_GENRE-> `Genre`, `TastePole -SUGGESTS {why}-> Palette`, 37 `Component` with `Pattern -USES_COMPONENT-> Component`, 25 `Tell` (names only). Each one cites `src`, `file` and `line` |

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

Claude Desktop (needs Node), in `claude_desktop_config.json`:

```json
{"mcpServers": {"whyform": {"command": "npx", "args": ["-y", "mcp-remote", "https://whyform-mcp.told-you-so.workers.dev/mcp"]}}}
```

Then ask: "List the products, then swap en:pea-protein for en:whey-protein-isolate on daybreak-bar-us and tell me why faq.allergens changed."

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

## Hosted beta

Status: live with an invite code; the replay needs none.

New, food only. Claude is called only in a second Worker, `whyform-app`; its `/mcp` runs no model. A person approves each source on the page. Approved sources load into Relate on the server and open in the studio.

**For judges.** Open https://whyform.pages.dev/app.html?mock=1: a no-key replay of a real recorded plan, where you approve each source. The live hosted planner needs an invite and is shown in the demo video. Claude Opus 5.5 plans the needs and Claude Sonnet 5.5 the mappings (fallbacks Opus 4.8 and Sonnet 5), with our key, a secret in the Worker. A plan costs us about $0.15. Caps: $2.50 a run; 3 runs a day, 10 in all and $5 per code; $5 and 40 runs a day, $20 in all.

**Real and not yet.** The plan, fetches, approvals and cost are real receipts. Import loads the committed, parsed snapshot of each approved source, checked by sha256. The hosted check (4 of 4) is lighter than the full check: counts match the Python export, taxonomy facts cite their line, recalls cite their record, cited sources were approved. The full check (rebuild, pack binding, byte compare) runs only in the CLI. Not yet: sign-in, teammates, new sources, a second domain, a receipts download.

### Use your own Claude (MCP agent)

No invite code needed: connect your AI client to `/mcp` on `whyform-app`. Your model plans under the same fetch rules and plan checks. Our server runs no model and spends nothing. No tool approves: the agent hands you a link.

Food briefs only. One open run per network address; an idle run frees after 20 minutes. Ask "Plan a page for my granola bar." and open the approval link your agent gives you.

Claude Code: `claude mcp add --transport http whyform-agent https://whyform-app.told-you-so.workers.dev/mcp`

Claude Desktop (needs Node), in `claude_desktop_config.json`:

```json
{"mcpServers": {"whyform-agent": {"command": "npx", "args": ["-y", "mcp-remote", "https://whyform-app.told-you-so.workers.dev/mcp"]}}}
```

## Run the domain agent with your own key

Food domain only for now. About $0.12 a plan (2 model calls: `claude-opus-5-5` for the needs, `claude-sonnet-5-5` for the mappings). No Whyform code opens `.env`; the Anthropic SDK reads the key from your shell.

```bash
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-builder.txt
python -m whyform.builder rehearse        # practises on a recording, no key
cp .env.example .env                      # put your key after ANTHROPIC_API_KEY=
set -a; . ./.env; set +a                  # loads the key into this shell; without it, plan says the key is not set
python -m whyform.builder new my-001 --brief runs/briefs/food-us.json
python -m whyform.builder plan my-001
python -m whyform.builder approve my-001
python -m whyform.builder import my-001 --direct
python -m whyform.builder check my-001    # "check passed: status complete"
```

More: `runs/README.md`.

## The approval join

A path step reads "approved by the owner" only for an `Approval` with `by = 'owner'` under a `Run` that is not scripted and has no fixture. True count today: 0 of 3. The store holds 3 approvals, all written by the offline build from the lock file, and each prints as "pinned in the lock file". The owner's real run, food-001, is not committed yet: no model planned the imported data and no owner approved it. The store is built offline from the pinned sources in `data/sources.lock.json`, with no model call, plus the 12 picks of one real Claude run, food-refs-001, 10 Dec. The builder (planning, an approval per source, fixed import tools, a check, a cost cap) is tested on fixture runs: `runs/README.md`, `results/BUILDER.md`.

```bash
python -m whyform cypher "MATCH (r:Run)-[:DECIDED]->(ap:Approval)-[:OF]->(s:Source) RETURN s.id AS source, ap.kind AS kind, ap.decision AS decision, ap.by AS decided_by, r.id AS run, r.scripted AS scripted, r.fixture AS fixture ORDER BY source"
```

It runs on a temporary copy of `whyform.rl` (`relate-db` 1.5.0 ships no `relate` command). Its real output:

```text
source  kind    decision  decided_by  run    scripted  fixture
------  ------  --------  ----------  -----  --------  -------
fda     source  approve   lock file   build  true      null
off     source  approve   lock file   build  true      null
vt      source  approve   lock file   build  true      null
3 rows, 101 ms
```

## From a terminal

On a scratch copy of the store:

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt                       # relate-db==1.5.0, nothing else
python -m whyform show daybreak-bar-us                # every line, read from the committed whyform.rl
cp whyform.rl /tmp/wf.rl                              # one scratch copy, so edit and plan share a store
WHYFORM_RL=/tmp/wf.rl python -m whyform edit daybreak-bar-us 'en:pea-protein=>en:whey-protein-isolate'
WHYFORM_RL=/tmp/wf.rl python -m whyform plan daybreak-bar-us allergy-parent
python -m whyform design daybreak-bar-us student '{"density":0.9,"signal":0.8}'
```

`plan` after the whey edit moves the allergy worry from weight 1.0 to 2.0 and the diet worry from second to last (0.6 to 0.18). Without `WHYFORM_RL`, `show`, `plan`, `design` and `edit` work on a temporary copy, so the committed store never changes. Other changes: `+en:milk-solids@"chocolate chips"` adds to a part, `mrp=36` changes a price. For a permanent product, add a file to `data/demo/` and run `python -m whyform build && python -m whyform.export`.

## Where the data lives

| Path | What |
|---|---|
| `whyform.rl` | The Relate store (single file), committed |
| `docs/data/graph.json` | The browser export of that store: it keeps the 221 recalls with a printed list, of 1,574 |
| `data/catalogue/bars.json` | 1,000 Open Food Facts cereal and energy bars (real recipes, ODbL), used by the catalogue eval and the studio's catalogue button |
| `data/demo/` | Two demo products (fictional brand "Daybreak"; real ingredient ids) |
| `data/packs/` | Readers and their worries, taste dimensions, page slots, and which palette each taste pole suggests (`palettes.json`) |
| `data/sections/slice.json` | Structure only for 1,876 sections on 179 public pages: page type, region, pattern id and technique ids per section; for the 1,776 sections with a capture file also the breakdown (box, density, role, layout id, component types and image roles with counts). No copy, headlines, labels or images |
| `data/sections/latent.json` | The trained design models |
| `data/sources/off-ingredients/ingredients.txt` | The Open Food Facts ingredient taxonomy at a pinned commit (ODbL) |
| `data/sources/openfda-food-enforcement/derived.json` | Derived from 1,574 openFDA food enforcement records with "undeclared" in the reason, report dates 2023-01-04 to 2026-11-25 (public domain). The verbatim records hold free text, so they are not committed; the lock pins their sha256. Per record this file holds only the recall number, event id, class, report date, whether a list is printed, the printed tokens that equal a taxonomy name, and which fixed allergen, nut and sulphite words the reason and the other tokens hold. No reason, product description, firm, address or code text. The build and the recall eval read this file. `python scripts/fetch_sources.py --fda` re-fetches the verbatim records into a gitignored path, checks the pinned sha256 and re-derives it |
| `data/sources/vt/design.json` | A curated slice of visual-taxonomy at `d5b077c` (prior work, Apache-2.0 per NOTICE): 7 house palettes, 2 genre palette rules, 12 role cards, 53 pattern cards, 37 components, 25 tell names and 11 provisional section types, each with its file and line. Third-party text, brand names, screenshot paths, site colour sets, critiques of named sites, checker fields, images, the fonts catalogue and the palettes credited to another creator are left out. Refetch with `WHYFORM_VT=<a local clone> python scripts/fetch_sources.py vt` |
| `data/sources.lock.json` | Each source's url, pinned ref, licence, parser, fetch time, bytes and sha256 (for visual-taxonomy, also each file read) |
| `runs/` | Builder runs, one folder each, and the briefs (`runs/README.md`) |
| `tests/fixtures/ingredients-min.txt` | A small cut of the Open Food Facts taxonomy for tests |

Rebuild from source, offline: `python -m whyform build && python -m whyform.export`. The build checks every committed snapshot (for openFDA, the derived file) against its sha256 in the lock file and makes no network call. Two builds give the same `docs/data/graph.json`, byte for byte. To refetch the snapshots (needs network): `python scripts/fetch_sources.py`.

## Timings and other limits

- A drag position not yet visited takes 61.58 ms at p50 and 70.61 ms at p95 in Relate WebAssembly (Node 22, n = 200 positions: 2 products, 4 readers, a 5 by 5 grid across the map; `node scripts/bench_design.mjs`, `results/design-browser.json`, 2026-12-07). Positions already visited are cached and run no query.
- **The smart canvas, measured.** Targets, not claims: 5 s to the first possible drag and 16 ms a frame. The first is met; a frame on a map cell not yet visited is not. Machine: Apple M2, 8 GB, Darwin 25.6.0, with other jobs running (load average above 9), 2026-12-09.
  - Navigation to the first possible drag, Chrome 158, three runs with the graph and the WebAssembly fetched afresh each time (a new query string; the small scripts may come from cache), served from localhost so with no network delay, on the scratch page `tests/smart.html` at 1440 wide: 3,572 ms, 2,724 ms, 2,635 ms.
  - A frame while dragging, in Chrome, measured before the site lookup below was rewritten and not measured again since (script time for the query, the page and the dials, not paint; a scripted drag of 120 pointer moves, one per animation frame, twice): on a cell not yet visited p50 57.6 ms and p95 75.2 ms (n = 84), and on a second run 73.5 ms and 99.5 ms; on a cell already visited p50 5.1 ms and p95 7.1 ms (n = 36), second run 6.0 ms and 12.9 ms. Frame to frame, the first pass over new cells ran at p50 50.0 ms (about 20 frames a second) and the pass back over visited cells at p50 16.7 ms and p95 18.4 ms. So the first sweep across new ground visibly steps; going back over it is smooth.
  - The same frame in Node 22 without a browser, after the site lookup was rewritten (`node scripts/bench_canvas.mjs`, `results/canvas.json`, n = 200, 2026-12-09, load average 15): not yet visited p50 33.87 ms, p95 103.26 ms; visited (page string only) p50 0.27 ms, p95 21.21 ms. Before the rewrite the same bench gave p50 99.34 ms and p95 187.91 ms for a cell not yet visited.
  - Where the time goes: the nearest-sections statement takes 16.8 ms at p50. The statement that looks up each section's site took 82.45 ms at p50 when it started from every site; starting from the section ids it takes 0.71 ms. The design-drag line above this block (`results/design-browser.json`) was measured before this change.
- The pinned Open Food Facts file comments out the barley malt extract parent of barley malt syrup, so the walk draws no gluten from it. 17 of the 1,000 bars list it. Whyform never writes Gluten-free without a certificate, so no free-from line is affected; the allergy answer omits gluten from that ingredient. This is the upstream file's state, not a statement about any bar's label.
- The pinned Open Food Facts file gives `en:soya` no allergen; its children, such as soya bean and soya lecithin, carry soybeans. The walk goes up, so from `en:soya` it reaches no soy. 41 of the 1,000 bars list `en:soya`. The walk reaches no soybeans on 20 of the 41 bars that list it, and 11 of those 20 declare soybeans themselves (`node scripts/pick_real_bar.mjs`, `results/real-bar/selection.json`, on the browser engine). Whyform does not add edges to the source taxonomy. In the studio, for any product with that gap, the label, the page file and the CSV then say that soya is listed and the allergen line leaves it out. The sample bar in `results/real-bar/` was picked by that script so that its walk equals its declared allergens and it earns an ad.
- The browser graph loads more slowly since the sources were added. Measured 2026-12-08 in Node 22, median of 5 loads: the food slice (no design sections) loads in 659 ms against 408 ms before (+62%), and the full export in 2,403 ms against 2,210 ms (+9%). The design data added 38,556 bytes after that measurement: `docs/data/graph.json` is 2,827,111 bytes.
