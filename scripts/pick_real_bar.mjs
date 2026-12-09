// Picks the sample real bar for "Try a real bar" and results/real-bar/, and counts the soya gap, on the browser engine.
// Run: node scripts/pick_real_bar.mjs   (writes results/real-bar/selection.json)
// A bar qualifies when, with our sample prices and the existing ad rule (claims.js adParts, not loosened):
//   1. every published ingredient id is in the graph (so "Ingredient list as published" is true);
//   2. the taxonomy walk gives exactly the allergens the bar itself declares, and at least one;
//   3. it does not list en:soya without the walk reaching soybeans (the gap counted below);
//   4. it earns a search ad.
// The pick is the qualifying bar with the lowest code. No graph data is changed.
import fs from 'node:fs';
import { Whyform, OWN } from '../docs/js/engine.js';
import { loadCatalogue, facts, realProduct, soyaGap } from '../docs/js/catalogue.js';
import { adParts } from '../docs/js/claims.js';

const root = new URL('../', import.meta.url);
const read = p => fs.readFileSync(new URL(p, root));
const wf = await Whyform.load({ graphJson: read('docs/data/graph.json').toString(), wasmBytes: read('docs/vendor/relate/relate_bg.wasm') });
const data = JSON.parse(read('docs/data/catalogue.json'));
const bars = [...data.products].sort((a, b) => (a[0] < b[0] ? -1 : 1));
const same = (a, b) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

// the walk for every bar, as the catalogue eval runs it (catalogue.js facts)
loadCatalogue(wf, data);
const walk = facts(wf, bars.map(b => 'off:' + b[0]));
const al = code => walk['off:' + code].allergens;

// the soya gap: bars that list en:soya, and those where the walk reaches no soybeans
const listSoya = bars.filter(b => b[2].includes('en:soya'));
const missed = listSoya.filter(b => soyaGap(b[2], al(b[0])));
const soya = { list_en_soya: listSoya.length, walk_misses_soybeans: missed.length,
  of_those_declare_soybeans: missed.filter(b => b[3].includes('en:soybeans')).length, missed_codes: missed.map(b => b[0]) };

const counts = { bars: bars.length, walk_equals_declared_and_not_empty: 0, and_no_soya_gap: 0, and_every_id_in_graph: 0, and_earns_an_ad: 0 };
const qualify = [];
for (const b of bars) {
  const [code, , recipe, declared] = b;
  if (!(declared.length && same(al(code), declared))) continue;
  counts.walk_equals_declared_and_not_empty += 1;
  if (soyaGap(recipe, al(code))) continue;
  counts.and_no_soya_gap += 1;
  const [product, flagged] = wf.readProduct(JSON.stringify(realProduct(data, code)));
  if (flagged.length) continue;
  counts.and_every_id_in_graph += 1;
  wf.replaceOwn(product, 'daybreak-bar-us'); // the same path the studio takes
  const ad = adParts(wf.lines(OWN));
  if (!same(wf.facts(OWN).allergens, declared)) throw new Error(`${code}: the own-product walk differs from the catalogue walk`);
  if (!ad) continue;
  counts.and_earns_an_ad += 1;
  qualify.push({ code, allergens: al(code), ingredients: recipe.length, headlines: ad.headlines.length, descriptions: ad.descriptions.length });
}
wf.dropProduct(OWN);
const out = { made_by: 'node scripts/pick_real_bar.mjs', source: data.source, fetched: data.fetched, rule: 'lowest code among the qualifying bars', counts,
  picked: qualify[0] ?? null, qualifying_codes: qualify.map(q => q.code), soya };
fs.writeFileSync(new URL('results/real-bar/selection.json', root), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({ counts, picked: out.picked, soya: { ...soya, missed_codes: undefined } }, null, 1));
