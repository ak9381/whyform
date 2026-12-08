# The FDA recall replay

On 40 FDA recall records that name undeclared milk and print an ingredient list (26 recall events, openFDA snapshot of 2026-12-07), the walk derives the allergen FDA says was undeclared in 20 records (12 events). One hop derives it in 0 records (0 events). Pass rule: **pass**.

Governed by `eval/PREREG-recalls.md`, including its clarifications of 8 Dec 2026. Rerun: `python eval/run_recalls.py` (offline, deterministic). Raw numbers: `results/recalls.json`. Run 2026-12-08.

## Disclosure of the pilot

Pilot numbers were seen before the preregistration was written. On 7 Dec 2026 a throwaway script outside this repo, with its own one-hop rule, found milk by the walk in 24 of 41 list-bearing milk records (14 events) and by one hop in 0. Those numbers are exploratory. Everything below is the preregistered rerun with the repo's own functions on the data the builder imports.

## Data

- Snapshot: the openFDA query pinned in `data/sources.lock.json`, 1,574 records, fetched 2026-12-07T20:14:20Z, sha256 `5c160546f6b639bee7e506e808fcb1078d8167a083bc10775dbe9be98c3020d9`. It holds FDA free text, so it is not committed.
- Committed instead: `data/sources/openfda-food-enforcement/derived.json`, sha256 `3c518ae1286a809dc8d24c6881b9fcdd34c9dee72b817091157a3d67a5a2b083`. Per record it holds only the recall number, event, class, report date, whether a list is printed, the printed tokens that equal a taxonomy name, and which fixed allergen, nut and sulphite words the reason and the other tokens hold. `python scripts/fetch_sources.py --fda` re-fetches the snapshot into a gitignored path, checks its sha256 and re-derives. openFDA edits old records, so a later download can differ; the script then stops.
- Taxonomy: `data/sources/off-ingredients/ingredients.txt`, sha256 `89402aa615dc7647b370f64d9199941302a74e557fa2ed11af7e5f93cd64313b` (the preregistered file).
- Recall nodes, LISTS edges (printed tokens that map) and the taxonomy are read from a copy of `whyform.rl`.
- One hop and the walk are `miss_rate`'s `own` and `walk` sets in `eval/run_catalogue.py`, called on its `Model`.

## Funnel: milk (primary)

| Row | Records | Events |
|---|---|---|
| 1. Records imported with "undeclared" in the reason | 1,574 | 708 |
| 2. Not sulphite, naming milk | 432 | 182 |
| 3. With a printed list | 48 | 31 |
| 4. Guard: the printed list has the word "milk" (left out below) (walk 3, one hop 1) | 8 | 7 |
| 5. List-bearing records (row 3 minus row 4) | 40 | 26 |
| 6. At least one token maps | 35 | 23 |
| 7. The walk derives milk | 20 | 12 |
| 8. One hop derives milk | 0 | 0 |
| 9a. Not derived: a milk source token did not map | 2 | 2 |
| 9b. Not derived: no token mapped to a milk source | 18 | 13 |

An event is in a row when at least one of its records is. Every count carries the snapshot date above.

## Pass rule

The walk derives milk in at least 40% of row 5 records and one hop in under 10%. Both must hold. Fewer than 20 records in row 5 is inconclusive.

- Walk: 20 of 40 (50.0%) records; 12 of 26 (46.2%) events.
- One hop: 0 of 40 (0.0%) records; 0 of 26 (0.0%) events.
- Result: **pass**. The records decide (clarification b).
- Predictions (section 7): the walk in 15 to 30 records, one hop in under 5. Observed 20 and 0.

## Where the walk derives milk

No text from FDA records is reproduced here: no reason, product, firm or code text. Look up any recall by its number in openFDA food enforcement. "Matched tokens" are printed tokens that equal a taxonomy name exactly. "Hand read": the author read each record's reason and printed list in the snapshot after the replay and gave one verdict from a fixed list (ok: milk source printed; doubt: milk source printed, reason names another allergen; doubt: printed token is not a milk source). Doubts: 0 of 20.

| Recall | Event | Class | Report date | Matched tokens | Walk path | One hop | Hand read |
|---|---|---|---|---|---|---|---|
| F-0421-2025 | 96111 | Class II | 2025-01-29 | brown sugar · honey · almonds · butter · olive oil · cashews · coconut flakes · chia seeds · vanilla extract · kosher salt | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| F-0422-2025 | 96039 | Class II | 2025-01-29 | peas · corn · butter · sugar · salt · corn starch | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| F-0604-2025 | 96284 | Class II | 2025-03-12 | wheat flour · water · sugar · coconut · butter · shortening · eggs · yeast · salt | en:butter -> en:dairy -> carries en:milk | en:eggs | ok: milk source printed |
| F-0674-2025 | 96575 | Class II | 2025-04-09 | whey · water | en:whey -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| F-0710-2025 | 96614 | Class II | 2025-04-23 | rice · wheat flour · soy · eggs · sugar · butter · baking powder · salt · water · sour cream · sesame seeds | en:butter -> en:dairy -> carries en:milk | en:eggs | ok: milk source printed |
| F-0749-2025 | 96432 | Class II | 2025-05-07 | sugar · cashews · coconut · corn syrup · brown sugar · butter · salt | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| F-0750-2025 | 96432 | Class II | 2025-05-07 | sugar · corn syrup · peanuts · butter · pure vanilla extract | en:butter -> en:dairy -> carries en:milk | en:peanuts | ok: milk source printed |
| F-0751-2025 | 96432 | Class II | 2025-05-07 | sugar · pecans · corn syrup · butter · salt · vanilla | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| F-0926-2023 | 92122 | Class II | 2023-05-31 | cream cheese · salt · paprika | en:cream-cheese -> en:cheese -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| F-1251-2024 | 94311 | Class II | 2024-05-29 | cream cheese · avocado · cucumber · wheat · soybeans · alcohol · soy · peanuts · tree nuts · eggs | en:cream-cheese -> en:cheese -> en:dairy -> carries en:milk | en:eggs, en:gluten, en:nuts, en:peanuts, en:soybeans | ok: milk source printed |
| F-1824-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · butter · vegetable oil · sugar · salt | en:butter -> en:dairy -> carries en:milk | en:eggs | ok: milk source printed |
| F-1825-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · butter · vegetable oil · sugar · salt · onion · pepper | en:butter -> en:dairy -> carries en:milk | en:eggs | ok: milk source printed |
| F-1826-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · butter · vegetable oil · sugar · salt · carrot · sauerkraut · onion · pepper | en:butter -> en:dairy -> carries en:milk | en:eggs | ok: milk source printed |
| H-0491-2025 | 97347 | Class II | 2025-08-20 | butter · water · sugar · yeast · salt · chocolate chips · chocolate | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| H-0498-2026 | 98356 | Class II | 2026-02-18 | cocoa butter · soy lecithin · butter · cream · natural flavor | en:butter -> en:dairy -> carries en:milk | en:soybeans | ok: milk source printed |
| H-0505-2026 | 98279 | Class II | 2026-02-18 | gram flour · butter · sugar · almonds · cardamom | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| H-0506-2026 | 98279 | Class II | 2026-02-18 | wheat flour · butter · sugar · almonds · vegetable shortening | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| H-0507-2026 | 98279 | Class II | 2026-02-18 | gram flour · butter · pistachio · almonds | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| H-0508-2026 | 98279 | Class II | 2026-02-18 | wheat flour · butter · almonds · vegetable shortening | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |
| H-0509-2026 | 98279 | Class II | 2026-02-18 | wheat flour · butter · almonds · sugar · flax seeds · ginger powder | en:butter -> en:dairy -> carries en:milk | nothing | ok: milk source printed |

## Miss list (20 records)

Every row 5 record where the walk does not derive milk. Records with no mapped token are misses, not exclusions.

| Recall | Event | Class | Report date | Matched tokens | One hop | Miss |
|---|---|---|---|---|---|---|
| F-0216-2023 | 91289 | Class I | 2023-01-11 | pumpkin · sunflower · flax · mung bean protein · alkalized cocoa powder · guar gum · pink himalayan sea salt · natural flavor | nothing | no token mapped to a milk source |
| F-0438-2024 | 93169 | Class I | 2023-11-22 | natural flavor | nothing | no token mapped to a milk source |
| F-0466-2025 | 95890 | Class I | 2025-02-12 | sugar · onions · salt · eggs | en:eggs | no token mapped to a milk source |
| F-0467-2025 | 95890 | Class I | 2025-02-12 | sugar · onions · salt · eggs | en:eggs | no token mapped to a milk source |
| F-0534-2025 | 96148 | Class I | 2025-02-12 | rice · enzyme | nothing | no token mapped to a milk source |
| F-0808-2025 | 96846 | Class II | 2025-05-21 | sago · sugar · salt · green chilli · treenuts · wheat · sesame · mustard | en:gluten, en:mustard, en:nuts, en:sesame-seeds | no token mapped to a milk source |
| F-0809-2025 | 96846 | Class II | 2025-05-21 | rice flakes · groundnuts · sugar · salt · green chilli · asafoetida · treenuts · wheat · sesame · mustard | en:gluten, en:mustard, en:nuts, en:peanuts, en:sesame-seeds | no token mapped to a milk source |
| F-0842-2023 | 92123 | Class II | 2023-05-03 | iceberg lettuce · sugar · soy sauce · water · wheat · soybean · pineapple juice concentrate · soybean oil · distilled vinegar · molasses · salt · spice · cane sugar · flour · non-gmo soybean oil · barley flour | en:gluten, en:soybeans | no token mapped to a milk source |
| F-1143-2024 | 94151 | Class I | 2024-04-17 | vanilla · spices | nothing | no token mapped to a milk source |
| F-1292-2023 | 92661 | Class II | 2023-08-02 | wheat flour · enzyme · water · potatoes · egg · onions · canola oil · dextrose · corn starch · salt · sugar · garlic · onion powder · soy lecithin · spices · soy · wheat | en:eggs, en:gluten, en:soybeans | no token mapped to a milk source |
| F-1830-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · water · oil · soybean · salt | en:eggs, en:soybeans | a milk source token did not map |
| H-0029-2026 | 97648 | Class I | 2025-10-15 | none | nothing | no token mapped to a milk source |
| H-0030-2026 | 97648 | Class I | 2025-10-15 | none | nothing | no token mapped to a milk source |
| H-0278-2025 | 97101 | Class II | 2025-07-16 | sugar · chocolate liquor · corn starch · soy lecithin · natural flavor | en:soybeans | no token mapped to a milk source |
| H-0461-2026 | 98336 | Class II | 2026-02-11 | none | nothing | no token mapped to a milk source |
| H-0462-2026 | 98336 | Class II | 2026-02-11 | none | nothing | no token mapped to a milk source |
| H-0542-2026 | 98427 | Class I | 2026-03-11 | date paste · organic cane sugar · cocoa butter · peanuts · oat flour · vanilla extract · alcohol · flax · cinnamon · sea salt · baking powder · tree nuts · almond · coconut · sesame | en:nuts, en:peanuts, en:sesame-seeds | no token mapped to a milk source |
| H-0543-2026 | 98427 | Class I | 2026-03-11 | date paste · organic cane sugar · cocoa butter · almonds · oat flour · cocoa powder · orange zest · vanilla extract · alcohol · flax · cinnamon · sea salt · baking powder · almond · coconut | nothing | no token mapped to a milk source |
| H-0646-2026 | 98669 | Class II | 2026-04-08 | coconut water | nothing | a milk source token did not map |
| H-1329-2026 | 99368 | Class I | 2026-09-09 | none | nothing | no token mapped to a milk source |

## The guard row (row 4), apart

These printed lists already have the word milk, so the label shown may be a corrected one. They are left out of the pass rule and the headline.

| Recall | Event | Class | Report date | Matched tokens | Walk | One hop |
|---|---|---|---|---|---|---|
| F-0067-2025 | 95417 | Class II | 2024-10-23 | peanuts · soy | no | no |
| F-1136-2024 | 94151 | Class I | 2024-04-17 | milk products · spices | derives milk | derives milk |
| H-0027-2026 | 97594 | Class I | 2025-10-01 | wheat flour · chickpea protein · wheat protein · spinach · kale · pumpkin · sweet potato · sunflower seed · cranberry · chlorella · maitake mushroom · natural flavor · nutritional yeast · tapioca flour · pea protein · garlic | no | no |
| H-0364-2026 | 97937 | Class II | 2025-12-24 | malted barley flour · butter · milk · salt · granulated sugar · eggs · whole eggs · raspberry filling · raspberries · corn syrup · sugar · water · guar gum · natural flavor · vanilla | derives milk | no |
| H-0440-2026 | 98271 | Class II | 2026-02-11 | water · rice flour · potato starch · rice starch · tapioca starch · cane sugar · modified rice starch · potato flour · pea fiber · yeast · salt · extra virgin olive oil · garlic powder · spices · brown rice flour | no | no |
| H-0488-2025 | 97347 | Class II | 2025-08-20 | malted barley flour · sugar · salt · yeast · chocolate · cocoa butter · milkfat · soy lecithin · vanillin · artificial flavor · milk | derives milk | no |
| H-0673-2026 | 98761 | Class II | 2026-04-29 | milk substitute | no | no |
| H-0674-2026 | 98761 | Class II | 2026-04-29 | milk substitute | no | no |

## The example record

Rule: the Class I milk record with the shortest walk path of at least 2 hops, lowest recall number on ties. No Class I record in row 7 has such a path, so the same rule ran over every class. Shown: F-0926-2023 (Class II, event 92122), `en:cream-cheese -> en:cheese -> en:dairy -> carries en:milk`. One hop finds nothing.

## Secondary: wheat, egg and tree nuts (reported only)

None of these changes the pass rule. Wheat is scored as en:gluten and egg as en:eggs. Tree nuts count only when the walk reaches the node of the nut FDA names, not the category en:nuts.

### Wheat

| Row | Records | Events |
|---|---|---|
| 1. Records imported with "undeclared" in the reason | 1,574 | 708 |
| 2. Not sulphite, naming wheat | 313 | 124 |
| 3. With a printed list | 44 | 28 |
| 4. Guard: the printed list has the word "wheat" (left out below) (walk 2, one hop 0) | 8 | 4 |
| 5. List-bearing records (row 3 minus row 4) | 36 | 24 |
| 6. At least one token maps | 32 | 20 |
| 7. The walk derives wheat | 0 | 0 |
| 8. One hop derives wheat | 0 | 0 |
| 9a. Not derived: a wheat source token did not map | 0 | 0 |
| 9b. Not derived: no token mapped to a wheat source | 36 | 24 |

| Recall | Event | Class | Report date | Matched tokens | Guard | Walk | One hop |
|---|---|---|---|---|---|---|---|
| F-0001-2025 | 95311 | Class II | 2024-10-09 | gram flour · refined palmolein oil · pepper · asafoetida · corn flour · tree nuts · soy · milk | yes | no | no |
| F-0002-2025 | 95311 | Class II | 2024-10-09 | gram flour · refined palmolein oil · peanuts · salt · asafoetida · tree nuts · soy · milk | yes | no | no |
| F-0003-2025 | 95311 | Class II | 2024-10-09 | rice flour · refined palmolein oil · salt · tree nuts · soy · milk | yes | no | no |
| F-0132-2025 | 95651 | Class II | 2024-11-20 | potatoes · vegetable oil · soybean · food starch-modified · paprika oleoresin · corn starch · dextrose · garlic powder · leavening · onion powder · rice flour · salt · spices | no | no | no |
| F-0334-2023 | 91575 | Class II | 2023-02-08 | butter · egg · flour · water · milk · sugar · salt | no | no | no |
| F-0335-2023 | 91575 | Class II | 2023-02-08 | cream cheese · cheese · butter · milk · sugar · salt · water · yeast · flour | no | no | no |
| F-0336-2023 | 91575 | Class II | 2023-02-08 | butter · flour · sugar · salt · yeast · egg · milk | no | no | no |
| F-0338-2023 | 91437 | Class I | 2023-02-08 | none | no | no | no |
| F-0438-2024 | 93169 | Class I | 2023-11-22 | natural flavor | no | no | no |
| F-0687-2025 | 96502 | Class II | 2025-04-09 | flour · vegetable oil · sugar · milk · sour cream · butter · cinnamon · vanilla | no | no | no |
| F-0729-2025 | 96657 | Class I | 2025-04-30 | rice flour | no | no | no |
| F-0749-2023 | 92014 | Class I | 2023-05-03 | vegetable oil · palm · soybean · sunflower · salt · dextrose | no | no | no |
| F-0802-2025 | 96717 | Class II | 2025-05-21 | soybean · flour · salt · water | no | no | no |
| F-0929-2023 | 92122 | Class I | 2023-05-31 | mayonnaise · salt | no | no | no |
| F-0938-2025 | 96886 | Class I | 2025-06-25 | corn flour · sugar · vegetable oil · eggs · milk | no | no | no |
| F-0990-2023 | 92381 | Class I | 2023-06-28 | fish protein · pollock · water · potato starch · modified food starch · salt · natural and artificial flavors · hydrolyzed soy protein | no | no | no |
| F-0991-2023 | 92381 | Class I | 2023-06-28 | fish protein · water · potato starch · modified food starch · liquid egg white · salt · natural and artificial flavors · hydrolyzed soy protein · crab extract | no | no | no |
| F-0992-2023 | 92381 | Class I | 2023-06-28 | fish protein · pollock · water · potato starch · modified food starch · salt · natural and artificial flavors · hydrolyzed soy protein · crab extract | no | no | no |
| F-1083-2024 | 94031 | Class II | 2024-03-27 | granulated sugar · wheat flour · refined coconut oil · soy milk · vegetable oil · soy lecithin · water · potato starch · tapioca flour · corn starch · kosher salt · cinnamon | yes | derives it | no |
| F-1084-2024 | 94031 | Class II | 2024-03-27 | granulated sugar · wheat flour · refined coconut oil · soy milk · vegetable oil · soy lecithin · water · potato starch · tapioca flour · corn starch · kosher salt · cinnamon | yes | derives it | no |
| F-1253-2024 | 94311 | Class I | 2024-05-29 | nori · avocado · cucumber · shrimp · soy protein · vinegar · sugar · salt · seaweed · sesame oil · horseradish · soy · peanuts · tree nuts · eggs · corn starch · corn flour · modified starch · baking powder | yes | no | no |
| F-1263-2024 | 94669 | Class II | 2024-05-29 | none | no | no | no |
| F-1382-2023 | 92638 | Class I | 2023-08-16 | brown rice flour · potato starch · rice flour · water | no | no | no |
| F-1454-2023 | 92734 | Class I | 2023-08-23 | salt · soybean | no | no | no |
| F-1822-2024 | 95251 | Class II | 2024-10-02 | flour · low fat milk · eggs · margarine · sugar · salt · cherries | no | no | no |
| F-1823-2024 | 95251 | Class II | 2024-10-02 | flour · low fat milk · eggs · margarine · sugar · salt | no | no | no |
| F-1824-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · butter · vegetable oil · sugar · salt | no | no | no |
| F-1825-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · butter · vegetable oil · sugar · salt · onion · pepper | no | no | no |
| F-1826-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · butter · vegetable oil · sugar · salt · carrot · sauerkraut · onion · pepper | no | no | no |
| F-1827-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · water · oil · soybean · salt · sugar | no | no | no |
| F-1828-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · water · oil · soybean · salt · fried onion | no | no | no |
| F-1829-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · water · oil · soybean · salt · mushroom · fried onion | no | no | no |
| F-1830-2024 | 95251 | Class II | 2024-10-02 | flour · eggs · water · oil · soybean · salt | no | no | no |
| F-1836-2024 | 95381 | Class II | 2024-10-09 | greek yogurt · cream · nonfat milk · eggs · raspberries · brown rice flour · unsalted butter · milk · natural flavoring · sorghum flour · potato starch · lemon juice · tapioca flour · lemon zest · baking powder · corn starch · sea salt · powdered sugar · cane sugar · water · raspberry jam · food starch | no | no | no |
| H-0111-2026 | 97645 | Class III | 2025-10-15 | soybean · water | no | no | no |
| H-0227-2026 | 97927 | Class II | 2025-12-10 | skim milk · sugar · cocoa processed with alkali · chocolate · soy lecithin · vanilla extract · coconut oil · soybean oil | no | no | no |
| H-0417-2026 | 98151 | Class II | 2026-02-04 | none | no | no | no |
| H-0491-2025 | 97347 | Class II | 2025-08-20 | butter · water · sugar · yeast · salt · chocolate chips · chocolate | no | no | no |
| H-0575-2026 | 98499 | Class I | 2026-03-25 | none | no | no | no |
| H-0582-2025 | 97418 | Class I | 2025-09-24 | milk chocolate · sugar · whole milk powder · cocoa mass · cocoa butter · flavour · sunflower oil · skimmed milk powder · glucose syrup · spices · lactose · flavours · sesame | no | no | no |
| H-0613-2026 | 98522 | Class II | 2026-03-18 | water · starch · salt · soybean oil | yes | no | no |
| H-0614-2026 | 98522 | Class II | 2026-03-18 | water · starch · salt | yes | no | no |
| H-0615-2026 | 98500 | Class II | 2026-04-01 | mustard · distilled vinegar · water · mustard seed · salt · spices · natural flavor · garlic · honey · sugar · tomato concentrate · onion | no | no | no |
| H-1330-2026 | 99636 | Class I | 2026-09-16 | broccoli · cauliflower · tapioca flour · coconut oil · salt | no | no | no |

### Egg

| Row | Records | Events |
|---|---|---|
| 1. Records imported with "undeclared" in the reason | 1,574 | 708 |
| 2. Not sulphite, naming egg | 144 | 76 |
| 3. With a printed list | 15 | 9 |
| 4. Guard: the printed list has the word "egg" or "eggs" (left out below) (walk 4, one hop 3) | 7 | 5 |
| 5. List-bearing records (row 3 minus row 4) | 8 | 6 |
| 6. At least one token maps | 8 | 6 |
| 7. The walk derives egg | 0 | 0 |
| 8. One hop derives egg | 0 | 0 |
| 9a. Not derived: a egg source token did not map | 0 | 0 |
| 9b. Not derived: no token mapped to a egg source | 8 | 6 |

| Recall | Event | Class | Report date | Matched tokens | Guard | Walk | One hop |
|---|---|---|---|---|---|---|---|
| F-0747-2025 | 96670 | Class I | 2025-05-07 | cod · salmon · shrimp · scallops · onions · olive oil · white wine · parsley · sodium caseinate · spices · garlic · salt · paprika · enzyme | no | no | no |
| F-0889-2023 | 92196 | Class II | 2023-05-24 | yogurt · honey · pure vanilla extract · natural flavor · wheat | yes | no | no |
| F-0928-2023 | 92122 | Class I | 2023-05-31 | cabbage · vinegar · celery seed | no | no | no |
| F-0929-2023 | 92122 | Class I | 2023-05-31 | mayonnaise · salt | yes | no | no |
| F-0990-2023 | 92381 | Class I | 2023-06-28 | fish protein · pollock · water · potato starch · modified food starch · salt · natural and artificial flavors · hydrolyzed soy protein | no | no | no |
| F-0991-2023 | 92381 | Class I | 2023-06-28 | fish protein · water · potato starch · modified food starch · liquid egg white · salt · natural and artificial flavors · hydrolyzed soy protein · crab extract | yes | derives it | no |
| F-0992-2023 | 92381 | Class I | 2023-06-28 | fish protein · pollock · water · potato starch · modified food starch · salt · natural and artificial flavors · hydrolyzed soy protein · crab extract | no | no | no |
| F-1136-2024 | 94151 | Class I | 2024-04-17 | milk products · spices | no | no | no |
| F-1143-2024 | 94151 | Class I | 2024-04-17 | vanilla · spices | no | no | no |
| F-1204-2024 | 94406 | Class I | 2024-05-01 | whole wheat flour · sesame · caraway · soybean · sunflower · salt · water | no | no | no |
| F-1252-2024 | 94311 | Class I | 2024-05-29 | avocado · wheat · soybeans · alcohol · soy · tree nuts · eggs | yes | derives it | derives it |
| F-1254-2024 | 94311 | Class I | 2024-05-29 | nori · avocado · salmon · mayonnaise · sugar · salt · garlic · vinegar · orange juice · alcohol · high fructose corn syrup · water · soy sauce · wheat · soybean · seaweed · sesame oil · horseradish · soy · peanuts · tree nuts · eggs | yes | derives it | derives it |
| F-1255-2024 | 94311 | Class I | 2024-05-29 | nori · avocado · tuna · mayonnaise · sugar · salt · garlic · vinegar · orange juice · alcohol · high fructose corn syrup · water · wheat · soybean · soy protein · seaweed · sesame oil · horseradish · soy · peanuts · tree nuts · eggs | yes | derives it | derives it |
| H-0184-2026 | 97752 | Class I | 2025-10-29 | water · corn starch · salt | no | no | no |
| H-0440-2026 | 98271 | Class II | 2026-02-11 | water · rice flour · potato starch · rice starch · tapioca starch · cane sugar · modified rice starch · potato flour · pea fiber · yeast · salt · extra virgin olive oil · garlic powder · spices · brown rice flour | yes | no | no |

### Tree nuts

| Row | Records | Events |
|---|---|---|
| 1. Records imported with "undeclared" in the reason | 1,574 | 708 |
| 2. Not sulphite, naming a specific tree nut | 207 | 109 |
| 3. With a printed list | 21 | 18 |
| 4. Guard: the printed list has the word of a named nut (left out below) (walk 2, one hop 2) | 3 | 2 |
| 5. List-bearing records (row 3 minus row 4) | 18 | 16 |
| 6. At least one token maps | 17 | 15 |
| 7. The walk derives a specific tree nut | 0 | 0 |
| 8. One hop derives a specific tree nut | 0 | 0 |
| No taxonomy node for the nut named | 0 | 0 |

| Recall | Event | Class | Report date | Matched tokens | Guard | Walk | One hop |
|---|---|---|---|---|---|---|---|
| F-0067-2025 | 95417 | Class II | 2024-10-23 | peanuts · soy | no | no | no |
| F-0315-2023 | 91421 | Class II | 2023-02-01 | organic cane sugar · organic brown rice · organic honey · natural flavors · sea salt · brazil nuts · coconut · cashews · hazelnuts · pecans · walnuts · soy | yes | no | no |
| F-0417-2023 | 91753 | Class I | 2023-03-15 | milk · sugar · cocoa butter · sunflower lecithin · lactose · vanilla · pecans · canola oil · honey · cherries · sunflower oil · roasted almonds · cranberries · powdered sugar | no | no | no |
| F-0595-2023 | 91605 | Class II | 2023-03-22 | eggs · cream cheese · sugar · butter · cocoa powder · vanilla extract · corn starch | no | no | no |
| F-0636-2025 | 96317 | Class I | 2025-03-19 | sugar · cocoa butter · milk · chocolate · soy lecithin · vanilla · powdered sugar · corn starch · maltodextrin | no | no | no |
| F-0771-2023 | 91896 | Class I | 2023-05-10 | tomatoes · tomato juice · cream · onions · olive oil · basil · garlic · salt · black pepper | no | no | no |
| F-0810-2025 | 96864 | Class I | 2025-05-28 | whole grain rolled oats · maple syrup · coconut · brown sugar · molasses · cinnamon · salt · natural flavor · tree nuts · soy · wheat · sesame | no | no | no |
| F-0813-2023 | 92128 | Class III | 2023-05-10 | wheat flour · malted barley flour · water · liquid sugar · yeast · hazelnuts · molasses · wheat gluten · sea salt · walnuts · vinegar | yes | derives it | derives it |
| F-0814-2023 | 92128 | Class III | 2023-05-10 | wheat flour · malted barley flour · water · walnuts · whole grain oats · sunflower seeds · whole grain triticale · whole grain brown rice · amaranth · whole grain buckwheat flour · whole wheat flour · wheat gluten · liquid sugar · soybean oil · sea salt · molasses · hazelnuts · corn starch · vinegar | yes | derives it | derives it |
| F-0892-2023 | 92125 | Class I | 2023-05-24 | hazelnuts | no | no | no |
| F-0893-2023 | 92125 | Class I | 2023-05-24 | hazelnuts | no | no | no |
| F-0985-2023 | 92392 | Class I | 2023-06-21 | cream · milk · dark brown sugar · cane sugar · wheat flour · malted barley flour · water · cocoa processed with alkali · canola oil · coconut oil · invert sugar · eggs · molasses · tapioca flour · vanilla extract · sea salt · salt · sunflower lecithin · soy lecithin · baking powder · corn starch | no | no | no |
| F-1377-2024 | 94751 | Class II | 2024-06-26 | none | no | no | no |
| F-1819-2024 | 95187 | Class II | 2024-09-25 | pecans · cashews | no | no | no |
| F-1836-2024 | 95381 | Class II | 2024-10-09 | greek yogurt · cream · nonfat milk · eggs · raspberries · brown rice flour · unsalted butter · milk · natural flavoring · sorghum flour · potato starch · lemon juice · tapioca flour · lemon zest · baking powder · corn starch · sea salt · powdered sugar · cane sugar · water · raspberry jam · food starch | no | no | no |
| H-0028-2026 | 97594 | Class I | 2025-10-01 | wheat flour · chickpea protein · wheat protein · spinach · kale · pumpkin · sweet potato · sunflower seed · cranberry · chlorella · maitake mushroom · cultured milk · salt · whey · natural flavor · butter · cream · nonfat dry milk · tapioca flour · nutritional yeast · porcini mushrooms · black pepper · paprika | no | no | no |
| H-0145-2026 | 97635 | Class II | 2025-11-05 | almonds · walnuts · brazil nuts | no | no | no |
| H-0146-2026 | 97635 | Class II | 2025-11-05 | almonds · walnuts · brazil nuts | no | no | no |
| H-0399-2026 | 98195 | Class I | 2026-01-21 | sugar · cocoa butter · cocoa beans · almonds · sunflower lecithin | no | no | no |
| H-0421-2026 | 98173 | Class II | 2026-02-04 | coconut milk · water · coconut cream · modified tapioca starch · strawberries · cane sugar · starch · natural flavor · lemon juice concentrate | no | no | no |
| H-0682-2026 | 98734 | Class I | 2026-04-29 | cream · egg | no | no | no |

## Deviations

- Recall nodes hold no FDA free text, so the replay reads what its rules need of `reason_for_recall` and `product_description` from the derived file by recall number, after checking its sha256 against the lock. The derived file is made from the snapshot by the same preregistered functions (list cut, tokens, words); every count equals the run on the snapshot itself. Mapped tokens are read from the LISTS edges, and the replay asserts they equal the derived tokens at the same positions.
- The preregistration (sections 6, 9 and 10) asks for FDA's reason text quoted per record. It is not reproduced: the standing privacy rule keeps all FDA free text out of public files. Each row gives the recall number instead.
- Tree nut words are not listed in the preregistration. The replay uses almond, cashew, pecan, walnut, hazelnut, pistachio, macadamia, brazil nut, pine nut and coconut, singular and plural, fixed before the first run. The clarification (a) phrases are removed before nut matching too, as written, so a nut butter phrase from that list names no nut. The row 4 guard applies to the nut words.
- Clarification (d) ("milk" as a whole word inside a longer token) is applied to the row 4 guard. For wheat and egg the guard uses their own words.
- The example rule names a Class I record. No Class I record has a walk path of 2 or more hops, so the rule ran over every class.
- The hand read was done by the author, after the replay. It removes no record.

## Limits

- Only about 1 in 10 records carries a printed list, and a list may be partial or a corrected label.
- openFDA says its results should be treated as unvalidated. No USDA data.
- A walk reaches milk only when a milk source was written in the list. No graph sees an ingredient that was never written down.
- Matching is by whole word. A reason that names cheese only as part of another food still names milk under section 4. A list cut by the first "ingredients" word can carry a second heading into a token, and square brackets are not split.
- The walk reads "flour" as a plain node. It derives no gluten from it, which is why the wheat walk count is low.
- Built to catch: a derived allergen is a draft for a person to check, not a safety check.
