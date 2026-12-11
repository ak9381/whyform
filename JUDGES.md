# Whyform: a judge's walk-through

Every screenshot below is the live site, https://whyform.pages.dev, taken on 11 Dec 2026 at 1440 by 860. Nothing to install, no key and no sign-in for steps 1 to 10. Back to the [README](README.md).

Two words used below. **Replay**: a real plan the domain agent made earlier, played back with no model call; the page says so in its top label. **Live**: Relate running in your tab now, as WebAssembly.

## The four demo screens (about 3 minutes)

### 1. Grow the graph

Open https://whyform.pages.dev/show?ours=1. On **1 Build**, press **Grow the graph**. The left column is the replayed plan (label "Replay · domain agent plan, recorded 10 Dec 2026"); the canvas is Relate, live, adding each source's nodes in your tab. The counters at the bottom count nodes, relationships and statements as they run.

`?ours=1` swaps the reference screenshots of third-party pages for our own renders. Without it the page shows those 12 screenshots.

![Build while growing: Ingredients, Recalls and Products are in; the counters read 6,288 nodes and 43 statements.](docs/readme/build-growing.jpg)

### 2. The grown graph

When it stops, the canvas holds 10,395 nodes and 23,497 relationships, grouped as Ingredients, Design, Model, Recalls, Products and the run's Record. The strip under it is the 12 page sections the domain agent picked on 10 Dec 2026, out of 1,776 with a capture (1,876 in all). The chip "Owner approval: not yet" is honest: this replayed plan was not approved by the owner. Press **Design**.

![Build, grown: 10,395 nodes, 23,497 relationships, 147 statements in 1.6 seconds, and the 12 picked sections.](docs/readme/build-grown.jpg)

### 3. Design by dragging

On **3 Design**, press the red ring on the map and drag it. The map's corners are bold, quiet, packed and airy; each dot is a real page section. The page in the middle and the three ads under the map are rebuilt from the sections nearest the ring. The words do not change, only the layout and the type.

Watch the **Neo4j Relate · live** pane on the right: it counts every query this drag runs and the network requests (0). The graph under it draws the nodes those queries touched, and the list at the bottom is the newest statements with their times.

![Design mid-drag: 283 Relate queries, 0 network; the hero changed from a split headline to a big headline.](docs/readme/design-drag.jpg)

### 4. The whole graph

Press **2 Neo4j Relate live**. With **Graph** chosen, the canvas draws every node and relationship, coloured by label (the key on the right shows each label's count; press one to hide it). The framed pictures on the ring are the 12 picked sections. Type `whey` in the search box to find a node. The line at the bottom is the statement that drew it.

![The Relate canvas: 10,395 nodes and 23,497 relationships, labels on the right, relationship types on the left.](docs/readme/relate-canvas.jpg)

### 5. Swap pea for whey

Press **Recipe**, then **Swap pea for whey**. The dashed red route is the reason: whey protein isolate, `IS_A` whey protein, `IS_A` milk proteins, which `CARRIES` milk. One hop from whey protein isolate finds no allergen; the walk finds milk. **Undo** puts the recipe back.

![After the swap: the red route from whey protein isolate through whey protein and milk proteins to milk.](docs/readme/swap-relate.jpg)

### 6. Vegan comes off the page and every ad

Press **3 Design** again. The page and the ads strike the lines that are no longer true: Vegan and No dairy ingredients are struck on all three ads, "Nothing in it comes from an animal" becomes "Made with an animal ingredient", and the allergy section now reads "Contains milk. Not for a milk allergy." with its path. The ads as they were stay above, under **Before**. In the Relate pane, `hero.badges` links to the facts `allergens` and `vegan` that changed.

![Design after the swap: Vegan struck on the page and on the three ads, with the ads from before above them.](docs/readme/swap-design.jpg)

### 7. The design model

Press **4 Model**. Flip any of the 25 style switches on the left. A small linear model, PCA, our autoencoder, squeezes them into two numbers, the spot on the map. Relate then runs the statement in the top right box to find the 3 nearest real sections, shown with their parts. Press **decode** and drag the dot to go the other way.

![The Model screen: three switches on, the map spot at -0.35, 0.39, and the 3 nearest real sections found in 3.5 ms.](docs/readme/model.jpg)

## The approve step (about 1 minute)

### 8. Decide on a source

Open https://whyform.pages.dev/app?mock=1. The top label reads "Replay of a real plan, recorded 8 Dec 2026. No model is called now." The domain agent proposed ten sources for a snack bar brand. Press **Decide** on the first card. The dialog shows the source, its host, whether it imports data or is a reference only, and why the agent picked it. The pane on the right is the shared memory graph, empty: 0 nodes, 0 relationships.

![The approve dialog on the first source, OFF ingredients taxonomy; the memory graph on the right is empty.](docs/readme/approve-before.jpg)

### 9. Approve, and the graph grows

Press **Approve**. The pane grows by what that source imports: +5,996 nodes and +6,538 relationships. The dialog moves to the next source. **Set aside** leaves a source out (a live run asks why); **Approve all** approves the rest. **Load approved** at the bottom loads only what you approved. Sources only go in after the owner approves them in the app.

![After one approve: 5,996 nodes and 6,538 relationships in the memory graph; the dialog is on the openFDA source.](docs/readme/approve-after.jpg)

### 10. Connect your own agent

Scroll down on the same page to **Use your own agent. You approve here.** It gives the line to add the agent server to Claude Code or Claude Desktop. The page adds a random id for this visit (`?c=…`, shortened in the picture) so it can show when your agent connects. Your agent plans; the approval link it hands you opens this page, and only you can approve.

![The connect section: Claude Code and Claude Desktop tabs and the claude mcp add line.](docs/readme/mcp-connect.jpg)

## With your own tools

The hosted MCP servers work from any computer. The local commands below were tested on macOS only, not on Windows or Linux.

**Your agent over MCP, no key and no spend.**

1. Read-only graph. Claude Code: `claude mcp add --transport http whyform https://whyform-mcp.told-you-so.workers.dev/mcp`. Claude Desktop (needs Node), in `claude_desktop_config.json`:
   ```json
   {"mcpServers":{"whyform":{"command":"npx","args":["-y","mcp-remote","https://whyform-mcp.told-you-so.workers.dev/mcp"]}}}
   ```
2. Ask: *"List the products, then swap en:pea-protein for en:whey-protein-isolate on daybreak-bar-us and tell me why faq.allergens changed."* The tools are `products`, `grow`, `edit_fact`, `change_recipe`, `why` and a read-only `cypher`. Edits are what-ifs; nothing is kept.
3. The planning agent: `claude mcp add --transport http whyform-agent https://whyform-app.told-you-so.workers.dev/mcp` (Desktop: the same `mcp-remote` form with this URL). Ask *"Plan a page for my granola bar."* and open the approval link. Food briefs only. One open run per network address; an idle run frees after 20 minutes.
4. No client? `node worker/smoke.mjs https://whyform-mcp.told-you-so.workers.dev/mcp` prints `20 calls, 0 failed`.
5. Local, eight tools, from the repo folder after `pip install -r requirements.txt` in `.venv`: `claude mcp add whyform-local -e PYTHONPATH=$PWD -- $PWD/.venv/bin/python -m whyform.mcp`. Use a new name, because `whyform` is already the hosted server.

**The domain agent with your own Anthropic key, about $0.12 a plan.** Food domain only for now.

```bash
git clone https://github.com/ak9381/whyform && cd whyform
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt -r requirements-builder.txt
python -m whyform.builder rehearse        # no key
bash repro.sh                             # no key, about 11 min, ends REPRO OK
cp .env.example .env                      # put your key after ANTHROPIC_API_KEY=
set -a; . ./.env; set +a                  # loads the key into your shell
python -m whyform.builder new my-001 --brief runs/briefs/food-us.json
python -m whyform.builder plan my-001     # 2 model calls, about $0.12
python -m whyform.builder approve my-001
python -m whyform.builder import my-001 --direct
python -m whyform.builder check my-001    # "check passed: status complete"
```

The planning step uses Anthropic `claude-opus-5-5` for the needs and `claude-sonnet-5-5` for the mappings. No other step calls a model. More: `runs/README.md` and `results/DETAILS.md`.
