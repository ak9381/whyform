The owner's real run, food-001, is not committed yet. These results score the committed fixture runs: hand-written model responses and approvals by a script. No model was called and the owner approved nothing here.

# Builder harness results

Preregistration: `eval/PREREG-builder.md`, with its note of 8 Dec 2026. Run 2026-12-08, offline (sockets blocked, no key, no model call). Raw numbers: `results/builder.json`. Rerun: `python eval/run_builder.py`.

## Which runs were scored

| Run | Folder | Kind | Status |
|---|---|---|---|
| run-min | `tests/fixtures/` | fixture | planned |
| run-loop | `tests/fixtures/` | fixture | complete |
| run-revise | `tests/fixtures/` | fixture | complete |

The owner's real run `food-001`: not committed yet. The seeded faults and the dry-run replay use `run-loop`. A fixture run is not evidence about Claude or the owner. Every run-level number below is about the fixtures until the real run is committed.

## H1. Citation precision

Every imported fact in the committed store `whyform.rl` (n = 19,118 facts, 2026-12-08): 5,895 Ingredient, 6,348 IS_A, 76 CARRIES, 503 diet, 6,296 Recall field.

| Reading | Confirmed | Precision | Completeness (edges found) | Pass (100%) |
|---|---|---|---|---|
| Preregistered | 19,050 of 19,118 | 99.64% | 6,355 of 6,463 | fail |
| Synonym reading (after the first run, not preregistered) | 19,118 of 19,118 | 100.00% | 6,424 of 6,424 | pass |

Prediction: 100%. Result under the preregistered rule: fail. All 68 misses are `IS_A` edges whose `<` line names the parent by one of its synonyms, not by its id. The synonym reading accepts a `<` line that gives any name on the parent's own stanza. `check` uses the synonym reading. Completeness under the synonym reading leaves out 39 `<` names that are no entry's name in the snapshot, so there is no node to point at.

Readings of the text: each fact is read at its own `line` (an edge at the edge's line). Parent lines for completeness are read from the whole stanza, because they sit above the name line. Recall facts are `id`, `classification`, `event_id` and `report_date`; `has_list` is derived and not checked.

Every miss under the preregistered rule (68):

| Fact | Source | Line |
|---|---|---|
| IS_A en:american-anglerfish -> en:monkfish | off | 86400 |
| IS_A en:baby-corn -> en:sweetcorn | off | 31432 |
| IS_A en:beluga-lentils -> en:black-lentils | off | 69806 |
| IS_A en:black-bean-flour -> en:black-bean | off | 67637 |
| IS_A en:blue-lupin -> en:lupin-bean | off | 68252 |
| IS_A en:carob-seed-flour -> en:carob-bean | off | 33123 |
| IS_A en:caroube-dalmate -> en:carob-bean | off | 33118 |
| IS_A en:chicken-broth -> en:chicken | off | 103313 |
| IS_A en:common-morel -> en:morel | off | 84775 |
| IS_A en:crushed-tomato -> en:chopped-tomato | off | 65581 |
| IS_A en:dried-kidney-beans -> en:red-bean | off | 67740 |
| IS_A en:emmer-flour -> en:emmer | off | 26882 |
| IS_A en:european-anglerfish-monkfish -> en:monkfish | off | 86404 |
| IS_A en:extra-fine-sweat-peas -> en:sweet-peas | off | 69288 |
| IS_A en:green-chili-paste -> en:green-chili-pepper | off | 64721 |
| IS_A en:grey-salt-from-guérande -> en:grey-salt | off | 10034 |
| IS_A en:italian-pepper -> en:bell-pepper | off | 64366 |
| IS_A en:large-eggs -> en:egg | off | 97514 |
| IS_A en:leafy-balsam-pear-tips -> en:bitter-melon | off | 58669 |
| IS_A en:malted-wholemeal-rye-flakes -> en:whole-grain-rye-flakes | off | 29070 |
| IS_A en:melted-cheese-preparation -> en:cheese-preparation | off | 9370 |
| IS_A en:modified-tapioca-starch -> en:tapioca | off | 61954 |
| IS_A en:nameko -> en:chestnut-mushroom | off | 84868 |
| IS_A en:parboiled-italian-black-whole-grain-rice -> en:rice-from-italy | off | 32160 |
| IS_A en:parboiled-organic-long-grain-rice -> en:long-grain-parboiled-rice | off | 32298 |
| IS_A en:pasteurised-egg-white-powder -> en:powdered-egg-white | off | 98153 |
| IS_A en:petit-beurre -> en:biscuit | off | 102377 |
| IS_A en:raw-balsam-pear-pods -> en:bitter-melon | off | 58675 |
| IS_A en:raw-winged-bean-tuber -> en:tuber | off | 67224 |
| IS_A en:red-chili-paste -> en:red-chili-pepper | off | 64679 |
| IS_A en:rehydrated-egg-white -> en:powdered-egg-white | off | 98140 |
| IS_A en:roasted-buckwheat-kasha -> en:kasha | off | 27782 |
| IS_A en:sablé -> en:biscuit | off | 100723 |
| IS_A en:sheathed-woodtuft -> en:chestnut-mushroom | off | 84889 |
| IS_A en:sheeps-or-goat-milk -> en:sheep-milk | off | 3453 |
| IS_A en:shortbread -> en:biscuit | off | 100707 |
| IS_A en:shortbread-cookies-from-brittany -> en:shortbread | off | 100733 |
| IS_A en:skimmed-milk-yogurt-powder -> en:yogurt-powder | off | 4260 |
| IS_A en:skimmed-sheeps-milk -> en:sheep-milk | off | 3477 |
| IS_A en:small-red-beans -> en:red-bean | off | 67733 |
| IS_A en:tomato-pulp -> en:chopped-tomato | off | 65616 |
| IS_A en:unhydrogenated-palm-and-coconut-oil -> en:non-hydrogenated-palm-fat | off | 17765 |
| IS_A en:white-lupin -> en:lupin-bean | off | 68243 |
| IS_A en:whole-sheep-milk -> en:sheep-milk | off | 3464 |
| IS_A en:wholemeal-cereal-flakes -> en:cereal-flakes | off | 25424 |
| IS_A en:yellow-lupin -> en:lupin-bean | off | 68260 |
| IS_A es:bifidobacterias-y-otros-fermentos-lácticos -> en:lactic-ferments | off | 1401 |
| IS_A fi:omena--päärynä--ja-rypäletäysmehu-tiivisteestä -> en:pear-juice-concentrate | off | 44261 |
| IS_A fr:arômes-naturels-d'agrumes-avec-autres-arômes-naturels -> en:natural-citrus-flavouring | off | 22871 |
| IS_A fr:blanc-d'oeuf-en-poudre-de-poules-élevées-au-sol -> en:powdered-egg-white | off | 98168 |
| IS_A fr:cheddar-orange-fondu -> en:red-cheddar | off | 6903 |
| IS_A fr:haricots-rouges-précuits -> en:red-bean | off | 67750 |
| IS_A fr:haricots-rouges-réhydratés -> en:red-bean | off | 67753 |
| IS_A fr:lait-de-brebis-thermisé -> en:sheep-milk | off | 3492 |
| IS_A fr:miel-de-carotte-récolté-dans-le-gatinais -> en:honey-from-the-gâtinais | off | 93877 |
| IS_A fr:miel-de-tilleul-de-picardie -> en:linden-honey | off | 94068 |
| IS_A fr:morilles-séchées -> en:morel | off | 84738 |
| IS_A fr:mélanges-de-miels-d'acacia-originaires-et-non-originaires-de-l'union-européenne -> en:blend-of-eu-and-non-eu-honeys | off | 93845 |
| IS_A fr:noisettes-entières-torréfiées -> en:hazelnut-kernel | off | 71038 |
| IS_A fr:poulard-d'australie -> en:rivet-wheat | off | 26473 |
| IS_A fr:poulard-d'auvergne -> en:rivet-wheat | off | 26469 |
| IS_A fr:pulpe-de-tomates-avec-morceaux-et-purée-de-tomates -> en:chopped-tomato | off | 65848 |
| IS_A fr:purée-de-tomates-mi-réduite-reconstituée -> en:tomato-semi-concentrate | off | 65711 |
| IS_A fr:pétanielle-noire-de-nice -> en:rivet-wheat | off | 26477 |
| IS_A fr:riz-long-italien-étuvé -> en:long-grain-parboiled-rice | off | 32294 |
| IS_A fr:viande-et-gras-de-mouton -> en:mutton | off | 12050 |
| IS_A fr:yaourt-britannique-à-faible-teneur-en-matières-grasses -> en:skimmed-yogurt | off | 4331 |
| IS_A la:morchella-conica -> en:morel | off | 84746 |

## H2. Pack binding

`data/packs/food.claims.json` on the committed store (n = 20 claims, 2 products, 2026-12-08). Pass: 0 failures. Result: pass.

| Rule | Bindings checked | Failures |
|---|---|---|
| 1 | 116 | 0 |
| 2 | 12 | 0 |
| 3 | 38 | 0 |
| 4 | 2 | 0 |

## H3. Seeded faults

Each fault applied alone to a fresh copy of the repository holding `run-loop` (fixture), then `python -m whyform.builder check` on the copy, blind (n = 12 faults, 2026-12-08). Control (no fault): check passed.

Caught 12 of 12. Prediction: at least 10 of 12. Result: pass. Missed: none.

First run, with the Task 31 check at 4cacb44 on run-loop: caught 1 of 12, clean control. Missed: 1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12. That check did not read the committed store. The fix and both numbers are in the preregistration note. The new check rules were written after seeing those misses, and seeded faults are easier than real ones, so the number above is an upper bound.

| # | Fault | Applied | Caught | First failure that names it |
|---|---|---|---|---|
| 1 | An IS_A edge to the wrong parent | az:manna-yarması -> en:wheat-groats now points to bg:био-пшенично-брашно | yes | citation: IS_A az:manna-yarması -> bg:био-пшенично-брашно (src off, line 26078): no `<` line in the block names the parent |
| 2 | A removed allergen property | CARRIES en:almond-protein -> en:nuts and its allergens value removed | yes | completeness: CARRIES en:almond-protein -> en:nuts is stated at src off, line 36454, and missing |
| 3 | A citation line shifted by one block | IS_A az:manna-yarması -> en:wheat-groats line 26078 set to 26083 | yes | citation: IS_A az:manna-yarması -> en:wheat-groats (src off, line 26083): no `<` line in the block names the parent |
| 4 | A Source with a changed sha256 | Source off sha256 first character 8 -> 9 | yes | store: Source off sha256 is not the locked value |
| 5 | An invented source URL not in the approvals | Source invented added; az:manna-yarması src set to invented | yes | citation: Ingredient az:manna-yarması (src invented, line 26079): src 'invented' is not a locked taxonomy snapshot |
| 6 | An approval line removed | approvals.jsonl line 1 (approve off) removed | yes | approvals: the store cites source off, but run-loop has no approve line for it and its mapping |
| 7 | A claim bound to a fact that does not exist | claim ad.diet uses no_such_fact | yes | rule 1: ad.diet uses "no_such_fact", but daybreak-bar has no such fact. |
| 8 | A template slot naming an undeclared fact | trust.sources template names {no_such_fact} | yes | rebuild: KeyError: 'no_such_fact' |
| 9 | A Recall with a firm name left in a property | Recall '' gets a firm property (the record's recalling_firm) | yes | citation: Recall field Recall (empty recall number) firm (src fda, line ): the record does not hold the same value in that field |
| 10 | A LISTS edge to an ingredient not in the printed list | LISTS F-0001-2025 -> az:manna-yarması added | yes | store: LISTS F-0001-2025 -> az:manna-yarması is not in a direct import of the approved sources |
| 11 | A non-canonical ingredient id | Ingredient az:manna-yarması renamed 'az:manna-yarması X' | yes | citation: Ingredient az:manna-yarması X (src off, line 26079): the first name line gives 'az:manna-yarması' |
| 12 | A snapshot byte changed after the lock | byte 1,585,526 of data/sources/off-ingredients/ingredients.txt XOR 1 | yes | import: source off: data/sources/off-ingredients/ingredients.txt has sha256 96c2aad478958b310a45fe26ff8009aa95d8a83101efbec4a8ad586f166e4fed, the lock says 89402aa615dc7647b370f64d9199941302a74e557fa2ed11af7e5f93cd64313b |

## H4. Deterministic replay

Two rebuilds from a clean clone (at 1db8a09), sockets blocked, no key, 2026-12-08. Committed `docs/data/graph.json` sha256 `08b0c3290fe9eefb2f389d7f624894a008c6e3b1b18e5e01773e0ac5ecbea548`.

- Build 1: sha256 `08b0c3290fe9eefb2f389d7f624894a008c6e3b1b18e5e01773e0ac5ecbea548`, equal to the committed file.
- Build 2: sha256 `08b0c3290fe9eefb2f389d7f624894a008c6e3b1b18e5e01773e0ac5ecbea548`, equal to the committed file.
- Dry-run replay of `run-loop` (fixture): plan.json, graph-delta.json and check.json are byte-identical.
- Dry-run replay of `run-revise` (fixture): plan.json, graph-delta.json and check.json are byte-identical.

Result: pass, on the fixtures only. The replay of `food-001` is pending.

## D1. The plan, three ways (no pass rule)

One run is not a benchmark. Fixture plans are hand-written, so their numbers only show the harness works.

| Run | Kind | Decided by | Sources: approve, reject, use, ask, undecided | Mappings: approve, reject, use, ask, undecided | Sources that returned 200 | Mappings with a real tool and fields | Sources in both, only plan, only template | Needs in both, only plan, only template |
|---|---|---|---|---|---|---|---|---|
| run-min | fixture | nobody yet | 0, 0, 0, 0, 3 | 0, 0, 0, 0, 2 | 2 of 3 | 2 of 2 | 2, 1, 1 | 2, 0, 1 |
| run-loop | fixture | script | 2, 0, 0, 0, 1 | 2, 0, 0, 0, 0 | 2 of 3 | 2 of 2 | 2, 1, 1 | 2, 0, 1 |
| run-revise | fixture | script | 2, 0, 1, 0, 0 | 2, 0, 0, 0, 0 | 2 of 3 | 2 of 2 | 2, 1, 1 | 2, 0, 1 |

A need is in both plans when it shares a source URL with a need of the other. "Decided by: script" means a test script, not the owner.

## D2. Source reuse on a second plan (no pass rule)

Not run: the owner's run food-001 is not committed as complete yet, so the second brief is not run (clarification 5).

## C1. Cost

From `runs/ledger.jsonl` (not created yet: no paid call has been made, 2026-12-08): 0 settled calls, 0 unsettled reservations, 0.00 dollars in total, against the 60 dollar cap. The real run: 0.00 dollars, against the 5 dollar prediction and the 12 dollar run cap. Fixture calls are hand-written and cost nothing.

## Limits

From the preregistration, "Not measured, and never claimed":

- That Claude's plan is the best plan, or better than the template.
- A second domain.
- Taxonomy reconstruction: the taxonomy is imported from Open Food Facts, not rebuilt by the model.
- Anything about runs that were not made.
- That the system improves by itself over time, stops recalls, or makes any food fit for anyone.

The last item is reworded from the preregistration so this file holds none of the words it rules out.
Also: the fixture runs are hand-written and approved by a script; the synonym reading and the new check rules came after the first run; seeded faults are easier than real ones.
