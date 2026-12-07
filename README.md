# Whyform

Whyform builds the lines on your product page, ads, SEO tags, schema and email from a Relate graph of facts. When one fact changes, every line that depends on it is re-derived, and lines you approved stay as they were unless they became untrue.

Shown on food, where a wrong claim can hurt someone: swap coconut oil for ghee, and "Vegan" and "Dairy-free" disappear from every line that said so, with the path that explains why:

```
recipe -> en:ghee -> en:butterfat -> en:milkfat -> en:dairy -> faq.allergens
```

**Status (7 Dec 2026): work in progress for the Relate by Neo4j Hackathon.** The engine, the store and the CLI work and are tested. The page and ad builder, browser demo, MCP tools and measured results are coming before 11 Dec.

## Try it (Python 3.12, no API key, offline)

```bash
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt            # relate-db==1.5.0
python -m whyform show daybreak-bar        # every line, read from the committed whyform.rl
cp -R whyform.rl /tmp/demo.rl
WHYFORM_RL=/tmp/demo.rl python -m whyform edit daybreak-bar 'en:coconut-oil=>en:ghee'
WHYFORM_RL=/tmp/demo.rl python -m whyform edit daybreak-bar mrp=449
python -m unittest                         # 8 tests
```

Rebuild the store from source: `bash scripts/fetch_off.sh && python -m whyform build`.

## How it uses Relate

- **Mode:** single file, `whyform.rl`, committed so you can open and query it.
- **What the graph models:**
  - `(:Ingredient)-[:IS_A]->(:Ingredient)`: the Open Food Facts ingredient taxonomy, 5,895 ingredients and 6,348 links. Allergen and vegan facts usually sit on an ancestor, not on the ingredient itself.
  - `(:Product)-[:CONTAINS]->(:Part)-[:CONTAINS]->(:Ingredient)`: the brand's recipe, nested.
  - `(:Fact)-[:DERIVES_FROM]->(:Fact | :Product)`: pricing formulas (MRP, sale price, price with code, ships free, EMI) and food facts derived from the recipe.
  - `(:Claim)-[:USES]->(:Fact)`: every generated line, on every surface.
- An edit walks `DERIVES_FROM*` (prices) or `CONTAINS*` then `IS_A*` (recipes), recomputes only the reachable facts, and re-renders only the lines whose facts changed.

## Honest limits

- Output is a draft for human approval. It is not a legal label and not an allergy safety check. Open Food Facts says its data "must not be used for medical purposes"; the brand's own recipe and supplier specs stay the source of truth.
- A flat script that recomputes every fact and diffs gets the same lines for computable facts. Results against today's methods (find-and-replace, regenerate everything) and against that flat script will be published here.

## Data and licences

Code: Apache-2.0 (LICENSE). Ingredient data: Open Food Facts, ODbL 1.0, see NOTICE. The demo brand "Daybreak" is fictional; its ingredient ids are real.
