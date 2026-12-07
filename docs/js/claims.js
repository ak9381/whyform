// Port of whyform/claims.py: every line Whyform writes, per surface, and the facts it uses. null hides the line.

const tail = x => x.split(':').slice(1).join(':');

function allergens(f) {
  return f.allergens.length ? f.allergens.map(tail).join(', ') : '';
}

function badges(f) {
  return [['Vegan', f.vegan === 'yes'], ['Dairy-free', !f.allergens.includes('en:milk')],
    ['Nut-free', !f.allergens.includes('en:nuts') && !f.allergens.includes('en:peanuts')],
    ['Gluten-free', !f.allergens.includes('en:gluten')]].filter(([, ok]) => ok).map(([b]) => b).join(' · ');
}

function dietTypes(f) {
  const out = [];
  if (f.vegan === 'yes') out.push('"https://schema.org/VeganDiet"');
  if (f.vegetarian === 'yes') out.push('"https://schema.org/VegetarianDiet"');
  if (!f.allergens.includes('en:gluten')) out.push('"https://schema.org/GlutenFreeDiet"');
  return out.join(', ');
}

function rival(f) {
  if (!f.rival_name) return null;
  const ours = new Set(f.allergens);
  const diffs = [...new Set(f.rival_allergens)].filter(x => !ours.has(x)).sort().map(tail);
  const bits = [];
  if (diffs.length) bits.push('no ' + diffs.join(', '));
  if (f.vegan === 'yes' && f.rival_vegan !== 'yes') bits.push('fully plant-based');
  if (!bits.length) {
    const d = f.code_price - f.rival_price;
    return f.code_price !== f.rival_price ? `Same allergens as ${f.rival_name}, ₹${d >= 0 ? '+' : '-'}${Math.abs(d)} on price.` : null;
  }
  return `Unlike ${f.rival_name} (₹${f.rival_price}): ` + bits.join(' and ') + '.';
}

// id: [surface, facts used, render]
export const CLAIMS = {
  'hero.badges': ['page', ['vegan', 'allergens'], badges],
  'hero.price': ['page', ['code_price', 'mrp'], f => `₹${f.code_price} (MRP ₹${f.mrp})`],
  'offer.savings': ['page', ['savings', 'savings_pct'], f => `You save ₹${f.savings} (${f.savings_pct}% off)`],
  'offer.shipping': ['page', ['ships_free', 'ship_threshold', 'ship_fee'],
    f => f.ships_free ? 'Ships free' : `Shipping ₹${f.ship_fee} (free over ₹${f.ship_threshold})`],
  'pricing.emi': ['page', ['emi', 'emi_months'], f => `Or ₹${f.emi}/month for ${f.emi_months} months`],
  'faq.allergens': ['page', ['allergens'], f => allergens(f) ? `Contains: ${allergens(f)}.` : 'Contains no major allergens listed in our recipe.'],
  'faq.vegan': ['page', ['vegan'], f => f.vegan === 'yes' ? 'Yes, every ingredient is plant-based.'
    : 'No. Some ingredients are not plant-based, or may not be.'],
  'faq.returns': ['page', ['return_days'], f => `${f.return_days}-day easy returns.`],
  'ad.diet': ['ads', ['vegan', 'allergens'], f => badges(f) ? badges(f) + '. Snack without the guesswork.' : null],
  'ad.price': ['ads', ['savings_pct', 'ships_free'], f => `${f.savings_pct}% off today.` + (f.ships_free ? ' Ships free.' : '')],
  'seo.title': ['seo', ['vegan', 'allergens'], f => '{name}' + (badges(f) ? ` | ${badges(f)}` : '')],
  'seo.description': ['seo', ['code_price', 'allergens'],
    f => `₹${f.code_price}.` + (allergens(f) ? ` Contains ${allergens(f)}.` : '')],
  'jsonld.offer': ['schema', ['code_price'], f => `"offers": {"@type": "Offer", "price": "${f.code_price}", "priceCurrency": "INR"}`],
  'jsonld.diet': ['schema', ['vegan', 'vegetarian', 'allergens'], f => `"suitableForDiet": [${dietTypes(f)}]`],
  'aeo.answer': ['aeo', ['vegan', 'allergens'], f => `Is {name} vegan? ${f.vegan === 'yes' ? 'Yes' : 'No'}. `
    + (allergens(f) ? `It contains ${allergens(f)}.` : 'No major allergens in the recipe.')],
  'proof.reviews': ['page', ['review_avg', 'review_count'],
    f => f.review_count >= 20 ? `Rated ${f.review_avg} out of 5 by ${f.review_count} buyers` : null],
  'compare.rival': ['page', ['allergens', 'vegan', 'rival_allergens', 'rival_vegan', 'rival_price', 'code_price', 'rival_name'], rival],
  'email.subject': ['email', ['savings_pct', 'vegan'], f => `${f.savings_pct}% off {name}` + (f.vegan === 'yes' ? ' (vegan)' : '')],
};

export function render(cid, facts, name) {
  const text = CLAIMS[cid][2](facts);
  return text === null ? null : text.replaceAll('{name}', name);
}
