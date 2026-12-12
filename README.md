# Whyform

**One shared memory for AI agents, built on Neo4j Relate.**

Whyform keeps what a brand knows in one Relate graph: its recipe, the ingredient taxonomy, recall records and real web page sections. The product page, the ads, the Google result, an AI answer and the email are all built from that graph. You design by dragging, and when the recipe changes, the lines that depend on it are rewritten, each with the path that caused it. Food is the first pack: a small food brand with no designer and a recipe that changes.

**[Live](https://whyform.pages.dev)** · **[Judge walk-through](#walkthrough)** · **[Video (2 min)](https://youtu.be/JAClJWjL1M4)** · **[Demo screens](https://whyform.pages.dev/show)** · **[Replay](https://whyform.pages.dev/app?mock=1)**

A Relate by Neo4j Hackathon entry, not affiliated with Neo4j. Every output is a draft for a person, never a label or a safety check.

[![The Design screen mid-drag: the ring on the map of real page sections, the page and three ads restyled, and the live Relate pane counting 283 queries and 0 network requests.](docs/readme/design-drag.jpg)](https://whyform.pages.dev/show#drag)

*The Design screen, mid-drag (live site, 11 Dec 2026). The right pane counts the Relate queries this drag ran in the tab: 283, with 0 network requests.*

## Contents

- [Setup and run](#setup-and-run): install, query the graph, open the site, rerun the tests (macOS)
- [Links](#links): the live site, the MCP servers and the video
- [For judges](#for-judges): a 2-minute look, then the [10-step walk-through](#walkthrough)
- [Why it matters](#why-it-matters) · [How it works](#how-it-works) · [Use case](#use-case) · [How it uses Relate](#how-it-uses-relate)
- [Where the data lives](#where-the-data-lives) · [Results](#results-preregistered) · [Limits](#limits)
- [Built during the hackathon, and prior work](#built-during-the-hackathon-and-prior-work) · [AI use](#ai-use) · [Licence](#licence)

## Setup and run

**Local setup is for macOS.** It was tested on macOS (Apple Silicon) on 11 Dec 2026, and not on Windows or Linux. The live site and the hosted MCP servers work from any computer. You need git, Python 3.12 and Node 22. Steps 1 to 5 need no key.

**1. Install.**
```bash
git clone https://github.com/ak9381/whyform && cd whyform
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt            # relate-db==1.5.0, nothing else
cp .env.example .env                       # optional: every setting is explained in the file
```

**2. Query the graph.**
```bash
python -m whyform cypher "MATCH (i:Ingredient {id: 'en:whey-protein-isolate'})-[:IS_A*1..8]->(x) RETURN x.id AS id"
# en:whey-protein, en:milk-proteins, en:animal-protein, en:protein
```
It runs on a temporary copy, because Relate rewrites a store file even when it only reads. To query `whyform.rl` with another Relate tool, copy it first. `relate-db` is the Python package and installs no `relate` command.

**3. Open the site.**
```bash
python3 -m http.server -d docs 8000        # http://localhost:8000 (demo screens: /show.html, replay: /app.html?mock=1, live graph: /studio.html)
```

**4. Rerun every test and number.**
```bash
bash repro.sh                              # about 11 min, ends with REPRO OK
python -m unittest && npm test             # the tests alone
```
More commands: `results/DETAILS.md`.

**5. The hosted planner on your machine, with recorded model calls (no key, no cost).** Step 3's server can keep running.
```bash
cd app-worker && npm ci && npm run dev:fixture            # terminal 1: the planner API on :8102
python3 -m http.server -d docs 8101                        # terminal 2, from the repo root
WHYFORM_APP_URL=http://localhost:8102 ADMIN_TOKEN=local-fixture-admin node app-worker/scripts/invite.mjs   # prints a local invite code
```
Open `http://localhost:8101/app.html?api=http://localhost:8102`, paste the code, wait for Success, press **Continue**, write a brief and press **Plan it**. A plan comes back in about 5 s from recorded calls. The spend counter shows the recorded run's cost; nothing is charged.

![The local planner after Plan it: proposed sources waiting for a decision.](docs/readme/local-planner.jpg)

**6. The domain agent with your own key** (about $0.12 a plan): run `pip install -r requirements-builder.txt`, put your key after `ANTHROPIC_API_KEY=` in `.env` (copied from `.env.example`), load it with `set -a; . ./.env; set +a`, then run Path 2 from `builder new`. No key? `WHYFORM_BUILDER_DRY=1` replays recorded calls.

**Where a key goes.** Only the domain agent's planning calls a model (`claude-opus-5-5` for the needs, `claude-sonnet-5-5` for the mappings). The hosted planner uses the owner's key, held as a Worker secret.

## Links

| Link | What it is |
|---|---|
| **[whyform.pages.dev](https://whyform.pages.dev)** | The landing page and the best place to start |
| **[whyform.pages.dev/show](https://whyform.pages.dev/show)** | The demo screens: **Build** (the graph grows in your tab), **Design** (drag the ring), **Neo4j Relate live**, **Model** |
| **[whyform.pages.dev/app?mock=1](https://whyform.pages.dev/app?mock=1)** | A replay of a real planning run by the domain agent, with nothing spent |
| **[github.com/ak9381/whyform](https://github.com/ak9381/whyform)** | This repo: the code, `whyform.rl`, the tests and `repro.sh` |
| **`https://whyform-mcp.told-you-so.workers.dev/mcp`** | The hosted graph MCP server. Add it to your coding agent (steps below). It is not a web page: a browser shows 405 |
| **`https://whyform-app.told-you-so.workers.dev/mcp`** | The planning MCP server. Your agent plans a run and you approve each source on the page |
| **[Video (2 min)](https://youtu.be/JAClJWjL1M4)** | The demo film, with captions |
| **[Judge walk-through](#walkthrough)** | 10 steps on the live site, a screenshot for each, in this README |

## For judges

**About 2 minutes, nothing to install, no key.** For a fast look, do steps 1 and 2.

1. Open https://whyform.pages.dev/show?ours=1. On **Build**, press **Grow the graph**: Relate grows the graph in your tab, source by source.
2. Press **Design** and drag the ring across the map. The page and the ads follow; the Relate pane counts each query. A drag changes layout, not words.
3. Press **Neo4j Relate live**, pick **Recipe**, press **Swap pea for whey**, then go back to **Design**: Vegan is struck on the page and on every ad.
4. Open https://whyform.pages.dev/app?mock=1 (the replay), press **Decide**, then **Approve**. The memory graph on the right grows by the nodes that source imports.

<a id="walkthrough"></a>**Judge walk-through:** 10 steps with a screenshot for each. Press the line below to open it.

<details>
<summary><b>Step by step, with a screenshot for each (10 steps, about 4 minutes)</b></summary>

Every screenshot is the live site, taken on 11 Dec 2026 at 1440 by 860. Nothing to install, no key and no sign-in.

Two words used below. **Replay**: a real plan the domain agent made earlier, played back with no model call; the page says so in its top label. **Live**: Relate running in your tab now, as WebAssembly.

**The four demo screens (about 3 minutes)**

#### 1. Grow the graph

Open https://whyform.pages.dev/show?ours=1. On **1 Build**, press **Grow the graph**. The left column is the replayed plan (label "Replay · domain agent plan, recorded 10 Dec 2026"); the canvas is Relate, live, adding each source's nodes in your tab. The counters at the bottom count nodes, relationships and statements as they run.

`?ours=1` swaps the reference screenshots of third-party pages for our own renders. Without it the page shows those 12 screenshots.

![Build while growing: Ingredients, Recalls and Products are in; the counters read 6,288 nodes and 43 statements.](docs/readme/build-growing.jpg)

#### 2. The grown graph

When it stops, the canvas holds 10,395 nodes and 23,497 relationships, grouped as Ingredients, Design, Model, Recalls, Products and the run's Record. The strip under it is the 12 page sections the domain agent picked on 10 Dec 2026, out of 1,776 with a capture (1,876 in all). The chip "Owner approval: not yet" is honest: this replayed plan was not approved by the owner. Press **Design**.

![Build, grown: 10,395 nodes, 23,497 relationships, 147 statements in 1.6 seconds, and the 12 picked sections.](docs/readme/build-grown.jpg)

#### 3. Design by dragging

On **3 Design**, press the red ring on the map and drag it. The map's corners are bold, quiet, packed and airy; each dot is a real page section. The page in the middle and the three ads under the map are rebuilt from the sections nearest the ring. The words do not change, only the layout and the type.

Watch the Relate pane on the right: it counts every query this drag runs and the network requests (0). The graph under it draws the nodes those queries touched, and the list at the bottom is the newest statements with their times.

![Design mid-drag: 283 Relate queries, 0 network; the hero changed from a split headline to a big headline.](docs/readme/design-drag.jpg)

#### 4. The whole graph

Press the **Neo4j Relate live** tab (2). With **Graph** chosen, the canvas draws every node and relationship, coloured by label (the key on the right shows each label's count; press one to hide it). The framed pictures on the ring are the 12 picked sections. Type `whey` in the search box to find a node. The line at the bottom is the statement that drew it.

![The Relate canvas: 10,395 nodes and 23,497 relationships, labels on the right, relationship types on the left.](docs/readme/relate-canvas.jpg)

#### 5. Swap pea for whey

Press **Recipe**, then **Swap pea for whey**. The dashed red route is the reason: whey protein isolate, `IS_A` whey protein, `IS_A` milk proteins, which `CARRIES` milk. One hop from whey protein isolate finds no allergen; the walk finds milk. **Undo** puts the recipe back.

![After the swap: the red route from whey protein isolate through whey protein and milk proteins to milk.](docs/readme/swap-relate.jpg)

#### 6. Vegan comes off the page and every ad

Press **3 Design** again. The page and the ads strike the lines that are no longer true: Vegan and No dairy ingredients are struck on all three ads, "Nothing in it comes from an animal" becomes "Made with an animal ingredient", and the allergy section now reads "Contains milk. Not for a milk allergy." with its path. The ads as they were stay above, under **Before**. In the Relate pane, `hero.badges` links to the facts `allergens` and `vegan` that changed.

![Design after the swap: Vegan struck on the page and on the three ads, with the ads from before above them.](docs/readme/swap-design.jpg)

#### 7. The design model

Press **4 Model**. Flip any of the 25 style switches on the left. A small linear model, PCA, our autoencoder, squeezes them into two numbers, the spot on the map. Relate then runs the statement in the top right box to find the 3 nearest real sections, shown with their parts. Press **decode** and drag the dot to go the other way.

![The Model screen: three switches on, the map spot at -0.35, 0.39, and the 3 nearest real sections found in 3.5 ms.](docs/readme/model.jpg)

**The approve step (about 1 minute)**

#### 8. Decide on a source

Open https://whyform.pages.dev/app?mock=1. The top label reads "Replay of a real plan, recorded 8 Dec 2026. No model is called now." The domain agent proposed ten sources for a snack bar brand. Press **Decide** on the first card. The dialog shows the source, its host, whether it imports data or is a reference only, and why the agent picked it. The pane on the right is the shared memory graph, empty: 0 nodes, 0 relationships.

![The approve dialog on the first source, OFF ingredients taxonomy; the memory graph on the right is empty.](docs/readme/approve-before.jpg)

#### 9. Approve, and the graph grows

Press **Approve**. The pane grows by what that source imports: +5,996 nodes and +6,538 relationships. The dialog moves to the next source. **Set aside** leaves a source out (a live run asks why); **Approve all** approves the rest. **Load approved** at the bottom loads only what you approved. Sources only go in after the owner approves them in the app.

![After one approve: 5,996 nodes and 6,538 relationships in the memory graph; the dialog is on the openFDA source.](docs/readme/approve-after.jpg)

#### 10. Connect your own agent

Scroll down on the same page to **Use your own agent. You approve here.** It gives the line to add the agent server to Claude Code or Claude Desktop. The page adds a random id for this visit (`?c=…`, shortened in the picture) so it can show when your agent connects. Your agent plans; the approval link it hands you opens this page, and only you can approve.

![The connect section: Claude Code and Claude Desktop tabs and the claude mcp add line.](docs/readme/mcp-connect.jpg)

</details>

**What to look at.**

- The swap: one hop from whey protein isolate finds no allergen; the walk finds milk two hops up. The struck lines carry that path.
- The Relate pane on **Design**: hundreds of queries per drag, 0 network. Relate runs in the tab as WebAssembly.
- On the landing page, https://whyform.pages.dev: press **Swap pea for whey**, then in **Under the hood** run **The walk** at 1 hop (0 rows) and at 8 (milk, 2 hops up), then **Across every layer** (one statement, 8 node types, 8 rows).

**Live or recorded.** The demo screens, the replay and the MCP servers call no model. **Build** and the approve page are labelled **Replay**: they play real plans the domain agent made on 10 Dec and 8 Dec 2026. Only the hosted planner at `/app` (without `?mock=1`) calls a model. It runs on the owner's key, so it is a beta behind an invite code, and the video shows it live. Status: live with an invite code; the replay needs none. You can run the same planner with recorded calls and no key (Setup step 5), or with your own key (Path 2). Sources only go in after the owner approves them in the app.

**Path 1: your own agent over MCP (no Whyform key, nothing spent on our side).** Tested live on 11 Dec 2026.

1. **Add the hosted servers.** `whyform` is the graph (`products`, `grow`, `edit_fact`, `change_recipe`, `why`, read-only `cypher`). With `whyform-agent` your agent plans a run on your own model, you approve each source on the page, then it loads them (9 tools, `start_run` to `check`).
   ```bash
   claude mcp add --transport http whyform https://whyform-mcp.told-you-so.workers.dev/mcp
   claude mcp add --transport http whyform-agent https://whyform-app.told-you-so.workers.dev/mcp
   claude mcp list        # both should say ✔ Connected
   ```
   ![claude mcp add, then claude mcp list: both Connected.](docs/readme/mcp-setup-hosted.jpg)
2. **Or use Claude Desktop** (needs Node). Add this to `claude_desktop_config.json` and restart Desktop:
   ```json
   {"mcpServers":{"whyform":{"command":"npx","args":["-y","mcp-remote","https://whyform-mcp.told-you-so.workers.dev/mcp"]}}}
   ```
3. **Ask your agent.** *"List the products, then swap en:pea-protein for en:whey-protein-isolate on daybreak-bar-us and tell me why faq.allergens changed."* Hosted edits are what-ifs and are not saved. With `whyform-agent`, ask *"Plan a page for my granola bar."* and open the approval link it gives you. Only you can approve. Food briefs only. One open run per network address, and an idle run frees after 20 minutes.
4. **Or run the server locally** from the repo folder (the one with `.venv`) (8 tools: `grow`, `plan_page`, `edit_fact`, `change_recipe`, `why`, `approve_line`, `set_taste`, `cypher`). After the local setup below, from the repo folder:
   ```bash
   claude mcp add whyform-local -e PYTHONPATH=$PWD -- $PWD/.venv/bin/python -m whyform.mcp
   ```
   ![The local server: Connected.](docs/readme/mcp-setup-local.jpg)
   Details and the Desktop form: [whyform/MCP.md](whyform/MCP.md).
5. **Check without any client:** `node worker/smoke.mjs https://whyform-mcp.told-you-so.workers.dev/mcp` prints `20 calls, 0 failed`.

**Path 2: the domain agent with your own Anthropic key (about $0.12 a plan).** Food domain only for now.

```bash
git clone https://github.com/ak9381/whyform && cd whyform
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-builder.txt
python -m whyform.builder rehearse        # no key
bash repro.sh                             # optional: no key, about 11 min, ends REPRO OK
cp .env.example .env                      # put your key after ANTHROPIC_API_KEY=
set -a; . ./.env; set +a                  # loads the key into your shell
python -m whyform.builder new my-001 --brief runs/briefs/food-us.json
python -m whyform.builder plan my-001     # 2 model calls, about $0.12
python -m whyform.builder approve my-001  # approve or set aside each source
python -m whyform.builder import my-001 --direct   # loads the approved sources, no model call
python -m whyform.builder check my-001    # "check passed: status complete"
```

| | | |
|---|---|---|
| ![Build, grown: 10,395 nodes and 23,497 relationships in the tab.](docs/readme/build-grown.jpg) | ![The approve pane after one approve: +5,996 nodes.](docs/readme/approve-after.jpg) | ![The Relate canvas: the whole graph, coloured by label.](docs/readme/relate-canvas.jpg) |
| **Build.** A replayed plan; Relate grows the graph in the tab. | **Approve.** One approve, and the shared graph grows. | **Relate.** The whole graph, with the 12 sections the agent picked. |
| ![Vegan struck on the page and the ads after the swap.](docs/readme/swap-design.jpg) | ![The Model screen: 25 styles squeezed into two numbers.](docs/readme/model.jpg) | ![The MCP connect section.](docs/readme/mcp-connect.jpg) |
| **The swap.** Pea to whey: Vegan is struck everywhere. | **Model.** 25 styles to two numbers; Relate finds the nearest real sections. | **MCP.** Connect your own agent; you approve on the page. |

## Why it matters

When AI agents write your page and your ads, each works from its own copy of the brand, and the copies drift. When a recipe changes, the words stay wrong, and nobody can say which ones. In food that is costly: in FDA recalls for major food allergens from fiscal years 2013 to 2019, labelling errors caused 71.1% of the recalls with a known root cause (914 of 1,286) (J. Food Protection 2023, https://doi.org/10.1016/j.jfp.2023.100069). Of the 320 FDA and USDA food recalls in 2025, undeclared allergens were the top cause at 38.8%, and milk was the most common one (U.S. PIRG data via [Statista, 2 Jun 2026](https://www.statista.com/chart/36281/fda-and-usda-food-recalls-in-the-united-states/)). Of 100 products bought online, 15 listed allergens that did not match the pack ([Food Safety News, 1 May 2024](https://www.foodsafetynews.com/2024/05/researchers-assess-allergen-information-on-food-bought-online)).

Whyform does not check your pack. It keeps your page and ads in step with the recipe you give it. Nobody we found asked for Whyform; these are public signals, read on 9 Dec 2026.

## How it works

```mermaid
flowchart TD
    note["Brand note"] --> agent["Domain agent: Claude Opus 5.5 plans the needs,<br/>Claude Sonnet 5.5 maps the fields"]
    agent --> prop["Proposed sources"]
    prop -->|"owner approves each one in the app"| build
    off["Open Food Facts ingredient taxonomy"] --> build
    fda["openFDA recall records"] --> build
    sec["Real web page sections"] --> build
    build["python -m whyform build<br/>pinned, sha256-checked"] --> rl[("whyform.rl<br/>single-file Relate store")]
    rl --> cli["CLI: python -m whyform<br/>relate-db 1.5.0 Python package"]
    rl --> lmcp["Local MCP server, stdio, 8 tools"]
    rl -->|"export"| json["docs/data/graph.json"]
    json --> tab["Browser tab: @relate/relate-wasm 1.5.0<br/>Cypher on every drag frame"]
    json --> hmcp["Hosted graph MCP: Worker and Durable Object, 6 tools"]
    amcp["Hosted planning MCP and planner Worker"] --> agent
    tab --> out["Page, ads, search result, AI answer, email<br/>Claim USES Fact FROM_SOURCE Source"]
```

The domain agent is the only place a model runs. Everything below the store is Cypher on Relate, with no model and no key.

## Use case

AI tools write a page, ads and search text in minutes. Nothing ties those words to the facts behind them. Whyform builds them from one Relate graph of facts that every agent reads. You pick a taste and drag a ring across a map of real web page sections, and the layout follows. Change a fact and only the lines that depend on it are rewritten, each with its path. Lines you approved that are still true are kept. Grow hands you the page as HTML and the ads as CSV.

Food is the pack today: a fictional brand on real Open Food Facts data, a real bar by code from a 1,000-bar slice, or your own product file in the shape of the [sample file](docs/data/sample-product.json), read in your tab and never sent anywhere. Food is where we can measure the problem on public data.

## How it uses Relate

**Mode: single file.** `whyform.rl` is committed (built by `python -m whyform build`).

**Why this mode.** A judge can copy one file and query it, with no server. The same schema and Cypher run in the browser tab (`@relate/relate-wasm` 1.5.0 on `docs/data/graph.json`: 10,395 nodes, 23,497 relationships, where each edit and each drag is a Cypher statement), in the CLI (`relate-db` 1.5.0 on `whyform.rl`), in the MCP servers (hosted and local) and in the hosted beta's run object. The node counts differ for one reason: the browser copy keeps 221 of 1,574 recalls. A drag asks the graph on every frame, so the engine has to be in the tab.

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

**Sources and approvals.** Sources only go in after the owner approves them in the app. Each approval is an `Approval` node under its `Run`, and every fact points to its `Source`, so a line's path ends at the decision that let its source in. How the committed store's approvals read today: `results/DETAILS.md`, "The approval join".

**The console and its guards.** Under the hood shows each statement the page runs, with its time and rows, and has a Cypher console on the tab's copy. Read-only: writes and `CALL` are refused, a query is at most 2,048 characters, a variable-length path at most 8 hops, a result at most 200 rows and 2 s. The hosted MCP server's `cypher` tool and `python -m whyform cypher` apply the same guards.

**The flat tie, stated.** A flat script that recomputes every fact and diffs gets the same lines right. From one run it does not give you three things: the path on each rewritten line, the impact before you edit, and the cause of a change. In batches of 5 changes, the graph names the correct cause for 87.7% of rewritten lines (9,770 of 11,138, n = 40 batches, `results/EVALS.md`, section 2); a full flat recompute names none. What a graph does not win: the flat script ties on correctness in both evaluations, and running it once per change, each change alone, names the cause for 98.8% (11,005 of 11,138), more than the graph. The graph's edge is cost, the path and the impact walk, not correctness. On 200 changes to 1,000 real bars, Whyform recomputes 5.4% of the products a full flat recompute does (10,822 of 200,000, run 2026-12-07).

## Where the data lives

| Path | What |
|---|---|
| `whyform.rl` | The Relate store, single file, committed |
| `docs/vendor/relate/` | `@relate/relate-wasm` 1.5.0, vendored unmodified. The page and both Workers import it from here |
| `docs/data/graph.json` | The browser export of that store (221 of the 1,574 recalls) |
| `data/sources.lock.json` | Each source's url, pinned ref, licence and sha256 |
| `data/sources/` | Pinned snapshots: Open Food Facts taxonomy, a derived openFDA file with no free text, the design slice |
| `data/catalogue/bars.json` | 1,000 real Open Food Facts bars (ODbL) |
| `data/demo/`, `data/packs/` | Demo products (fictional brand) and the food pack |
| `data/sections/`, `docs/data/latent.json` | Section structure for 1,876 sections on 179 public pages (the US model is fit to 865), and the design model's weights |
| `results/` | Each measurement as JSON, and a real bar's page and ads in `real-bar/` |
| `runs/` | Domain agent runs and briefs |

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

## Limits

- Output is a draft for a person to approve. It is not a legal label and not an allergy safety check. Open Food Facts says its data "must not be used for medical purposes"; the brand's own recipe and supplier specifications stay the source of truth.
- Nobody outside the team has used Whyform yet. The domain agent runs on one domain, food. The owner's own run, `food-001`, is not committed yet, so the builder numbers above come from fixture runs.
- The recorded plan proposed 10 sources: 3 import data, 5 reference only, 2 not found. The design slice is prior work, pinned, not something a run fetched.
- The held-out evaluation uses synthetic products. The catalogue evaluation uses real products with synthetic supplier links. Seeded faults are easier than real ones. The recall lists are partial: a walk sees only what was printed.
- A flat recompute ties with the graph on correctness, and a flat recompute run once per change names causes more often. In Python the graph is slower at p95.
- The design model is a small linear model, PCA, our autoencoder. On the US map its reconstruction error is 41% lower than predicting the average section, on 173 held-out sections; its two axes explain 23% and 16% of the variation. It has not been tested with people. The demo brand's reviews are sample numbers, labelled as such.
- A drag frame on a map cell not yet visited takes 33.87 ms at p50 and 103.26 ms at p95 (n = 200 frames, Node 22, no browser, `results/canvas.json`, 2026-12-09), so the first sweep over new ground steps. A visited cell runs no query.
- The pinned taxonomy gives `en:soya` no allergen: of the 1,000 bars, 41 list it and the walk reaches no soybeans on 20 of those 41. The studio says so on the label and in both downloads.
- Whyform hands you files: a product page as HTML, ads as CSV and text, schema, a brand kit. It does not host, and it has no visual editor. More limits and timings: `results/DETAILS.md`.

## Built during the hackathon, and prior work

- **Before the contest (prior work, disclosed):** the Iris visual taxonomy in `ak9381/visual-taxonomy` at commit `d5b077c`, same author: its canonical ids, page captures, the design data slice in `data/sources/vt/design.json` and its palette code (`docs/js/palette.js`), licensed by the author under Apache-2.0 (NOTICE).
- **During the contest:** everything else. The first commit of this repo is 7 Dec 2026.
- **Third-party:** Relate (`relate-db` 1.5.0 and `@relate/relate-wasm` 1.5.0, Apache-2.0, Neo4j). Open Food Facts ingredient taxonomy (ODbL 1.0). openFDA food enforcement records (public domain). Four OFL typefaces. 12 reference screenshots of public pages, 10 Dec 2026. All in NOTICE.
- **Inspiration:** the canvas was inspired by MIT Media Lab's Realtime LLM vector steering demo. Whyform's canvas retrieves real page sections from the graph; it changes no model.

## AI use

- **In the product:** Anthropic models run in the domain agent only (the local builder's planning step and the hosted planner's Worker): `claude-opus-5-5` plans the needs, `claude-sonnet-5-5` maps the fields. No model planned the imported data in the committed store; the graph adds the 12 section picks of one real run, food-refs-001. No model runs in the site, the CLI (`python -m whyform`) or any MCP server.
- **To build it:** code, tests and copy were written with Claude Code (Opus and Fable models), Grok and Google Antigravity, under the author's direction and review.
- **Video:** Runway: the video's narration voice and labelled AI intro footage; no music.

## Licence

Code: Apache-2.0 (`LICENSE`). Ingredient data and data derived from it: ODbL 1.0 (`NOTICE`).
