// Port of whyform/claims.py: every line Whyform writes, per surface, and the facts it uses. null hides the line.

import { pyRound } from './pricing.js';

const tail = x => x.split(':').slice(1).join(':').replaceAll('-', ' '); // en:sesame-seeds -> sesame seeds
const us = f => f.market === 'us';

// $32, $9.50 in the US; ₹479 in India.
export function money(f, v) {
  if (us(f)) return Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
  return `₹${pyRound(v)}`;
}

function allergens(f) {
  return f.allergens.length ? f.allergens.map(tail).join(', ') : '';
}

// No gluten in the walk is not proof (oats are often cross-contaminated): the claim also needs the product's certificate.
const glutenFree = f => !f.allergens.includes('en:gluten') && Boolean(f.certified_gluten_free);

// Animal allergens: the only reasons the vegan answer gives for "No" (Python: claims.ANIMAL).
const ANIMAL = ['en:milk', 'en:eggs', 'en:fish', 'en:crustaceans', 'en:molluscs'];

// "No ... ingredients", never "...-free": the graph holds the recipe, not cross-contact facts.
function badges(f) {
  return [['Vegan', f.vegan === 'yes'], ['No dairy ingredients', !f.allergens.includes('en:milk')],
    ['No nut ingredients', !f.allergens.includes('en:nuts') && !f.allergens.includes('en:peanuts')],
    ['Gluten-free', glutenFree(f)]].filter(([, ok]) => ok).map(([b]) => b).join(' · ');
}

function veganAnswer(f) {
  if (f.vegan === 'yes') return 'Yes. ' + (allergens(f) ? `It contains ${allergens(f)}.` : 'No major allergens in the recipe.');
  const animal = f.allergens.filter(a => ANIMAL.includes(a)).map(tail);
  return 'No. ' + (animal.length ? `It contains ${animal.join(', ')}.` : 'Some ingredients are not plant-based, or may not be.');
}

// Diet facts as Product additionalProperty entries (schema.org suitableForDiet is not a Product property).
export function dietValues(f) {
  return [['Vegan', f.vegan === 'yes'], ['Vegetarian', f.vegetarian === 'yes'], ['Gluten-free', glutenFree(f)]].filter(([, ok]) => ok).map(([d]) => d);
}
const dietProps = f => dietValues(f).map(d => `{"@type": "PropertyValue", "name": "Diet", "value": "${d}"}`).join(', ');

function rival(f) {
  if (!f.rival_name) return null;
  const ours = new Set(f.allergens);
  const diffs = [...new Set(f.rival_allergens)].filter(x => !ours.has(x)).sort().map(tail);
  const bits = [];
  if (diffs.length) bits.push('no ' + diffs.join(', '));
  if (f.vegan === 'yes' && f.rival_vegan !== 'yes') bits.push('fully plant-based');
  if (!bits.length) {
    return f.code_price !== f.rival_price ? `Same allergens as ${f.rival_name}, ${f.code_price > f.rival_price ? '+' : '-'}`
      + `${money(f, Math.abs(f.code_price - f.rival_price))} on price.` : null;
  }
  return `Unlike ${f.rival_name} (${money(f, f.rival_price)}): ` + bits.join(' and ') + '.';
}

// id: [surface, facts used, render]
export const CLAIMS = {
  'hero.badges': ['page', ['vegan', 'allergens', 'certified_gluten_free'], badges],
  'hero.tagline': ['page', ['vegan'], f => ({ yes: 'Nothing in it comes from an animal.', no: 'Made with an animal ingredient.' })[f.vegan]
    ?? 'Some ingredients may come from an animal.'],
  'hero.price': ['page', ['code_price', 'mrp', 'market'], f => us(f)
    ? money(f, f.code_price) + (f.mrp > f.code_price ? ` (was ${money(f, f.mrp)})` : '')
    : `${money(f, f.code_price)} (MRP ${money(f, f.mrp)})`],
  'offer.savings': ['page', ['savings', 'savings_pct', 'market'],
    f => f.savings_pct > 0 ? `You save ${money(f, f.savings)} (${f.savings_pct}% off)` : null],
  'offer.shipping': ['page', ['ships_free', 'ship_threshold', 'ship_fee', 'market'],
    f => f.ships_free ? 'Ships free' : `Shipping ${money(f, f.ship_fee)} (free over ${money(f, f.ship_threshold)})`],
  'pricing.emi': ['page', ['emi', 'emi_months', 'market'],
    f => us(f) ? `Or ${f.emi_months} interest-free payments of ${money(f, f.emi)}` : `Or ${money(f, f.emi)}/month for ${f.emi_months} months`],
  'faq.allergens': ['page', ['allergens'], f => allergens(f) ? `Contains: ${allergens(f)}.` : 'Contains no major allergens listed in our recipe.'],
  'faq.vegan': ['page', ['vegan'], f => f.vegan === 'yes' ? 'Yes, every ingredient is plant-based.'
    : 'No. Some ingredients are not plant-based, or may not be.'],
  'faq.returns': ['page', ['return_days'], f => `${f.return_days}-day easy returns.`],
  'ad.diet': ['ads', ['vegan', 'allergens', 'certified_gluten_free'], f => badges(f) ? badges(f) + '. Snack without the guesswork.' : null],
  'ad.price': ['ads', ['savings_pct', 'ships_free'],
    f => [f.savings_pct > 0 && `${f.savings_pct}% off today.`, f.ships_free && 'Ships free.'].filter(Boolean).join(' ') || null],
  'seo.title': ['seo', ['vegan', 'allergens', 'certified_gluten_free', 'name'], f => '{name}' + (badges(f) ? ` | ${badges(f)}` : '')],
  'seo.description': ['seo', ['code_price', 'allergens', 'market'],
    f => `${money(f, f.code_price)}.` + (allergens(f) ? ` Contains ${allergens(f)}.` : '')],
  'jsonld.offer': ['schema', ['code_price', 'market', 'in_stock'],
    f => `"offers": {"@type": "Offer", "price": "${f.code_price}", "priceCurrency": "${us(f) ? 'USD' : 'INR'}", `
      + `"availability": "https://schema.org/${f.in_stock ?? true ? 'InStock' : 'OutOfStock'}"}`],
  'jsonld.diet': ['schema', ['vegan', 'vegetarian', 'allergens', 'certified_gluten_free'], f => `"additionalProperty": [${dietProps(f)}]`],
  'aeo.answer': ['aeo', ['vegan', 'allergens', 'name'], f => 'Is {name} vegan? ' + veganAnswer(f)],
  'proof.reviews': ['page', ['review_avg', 'review_count', 'demo'],
    f => f.review_count >= 20 ? `${f.demo ? 'Sample numbers for a fictional brand: rated' : 'Rated'} ${f.review_avg} out of 5 by ${f.review_count} buyers` : null],
  'compare.rival': ['page', ['allergens', 'vegan', 'rival_allergens', 'rival_vegan', 'rival_price', 'code_price', 'rival_name', 'market'], rival],
  'email.subject': ['email', ['savings_pct', 'vegan', 'name'], f => (f.savings_pct > 0 ? `${f.savings_pct}% off ` : '') + '{name}' + (f.vegan === 'yes' ? ' (vegan)' : '')],
};

export function render(cid, facts, name) {
  const text = CLAIMS[cid][2](facts);
  return text === null ? null : text.replaceAll('{name}', () => name);
}
