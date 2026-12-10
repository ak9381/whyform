// What a person reads in place of a system id. The canonical id stays in data, downloads, the CLI and a title attribute.
export const LINE_NAMES = {
  'hero.badges': 'Badges',
  'hero.tagline': 'Tagline',
  'hero.price': 'Price',
  'offer.savings': 'Offer',
  'offer.shipping': 'Shipping offer',
  'pricing.emi': 'Monthly payments',
  'faq.allergens': 'Allergy answer',
  'faq.vegan': 'Vegan answer',
  'faq.returns': 'Returns answer',
  'ad.diet': 'Ad',
  'ad.price': 'Price ad',
  'seo.title': 'Google title',
  'seo.description': 'Google description',
  'jsonld.offer': 'Price schema',
  'jsonld.diet': 'Diet schema',
  'aeo.answer': 'AI answer',
  'proof.reviews': 'Reviews',
  'compare.rival': 'Comparison',
  'email.subject': 'Email subject',
  'trust.sources': 'Sources',
};
export const lineName = id => LINE_NAMES[id] ?? id;
// en:whey-protein-isolate -> whey protein isolate (any two-letter taxonomy prefix)
export const nice = id => String(id).replace(/^[a-z]{2}:/, '').replace(/-/g, ' ');
// A design technique in a shop owner's words, for every switch, readout and axis. The technique id stays in data, Cypher and the title.
export const PLAIN = {
  'alignment-axis': 'Lined up neatly', 'colour-contrast': 'Colours that pop', 'common-region': 'Boxed together', continuation: 'Leads the eye',
  'crop-tension': 'Tight crop', 'cultural-reference': 'Nods to culture', 'festive-codes': 'Festival look', 'gaze-direction': 'Eyes point the way',
  'grid-discipline': 'Tidy grid', isolation: 'Stands alone', 'maximal-density': 'Packed full', 'motion-cue': 'Sense of movement',
  'negative-space-figure': 'Shape in empty space', 'pattern-break': 'Breaks the pattern', 'progressive-disclosure': 'Reveal step by step',
  'proximity-grouping': 'Kept close together', 'reading-path': 'Clear reading order', reduction: 'Stripped back', repetition: 'Same thing repeated',
  'scale-contrast': 'Big vs small', 'semantic-contrast': 'Opposite meanings', 'sequenced-reveal': 'Shown in order', 'similarity-echo': 'Matching looks',
  'single-focus': 'One main thing', 'typographic-hierarchy': 'Headline stands out',
};
export const plainName = id => PLAIN[id] ?? nice(id);
// What a person reads in place of a fact key (stored facts, editable or worked out from others).
export const FACT_NAMES = {
  mrp: 'List price', sale_pct: 'Sale', code_pct: 'Code discount', ship_threshold: 'Free shipping threshold', ship_fee: 'Shipping fee',
  emi_months: 'Payments', return_days: 'Return days', sale_price: 'Sale price', code_price: 'Price with code', savings: 'Savings',
  savings_pct: 'Savings percent', ships_free: 'Free shipping', delivered: 'Delivered price', emi: 'Monthly payment',
  allergens: 'Allergens', vegan: 'Vegan', vegetarian: 'Vegetarian', market: 'Market', review_avg: 'Rating', review_count: 'Reviews',
  demo: 'Sample data', listed: 'Known from its published list', certified_gluten_free: 'Gluten free certificate', rival_price: 'Rival price', rival_name: 'Rival',
  rival_allergens: 'Rival allergens', rival_vegan: 'Rival vegan', name: 'Product name', in_stock: 'In stock', sources: 'Sources',
};
export const factName = k => FACT_NAMES[k] ?? nice(k);
// A price path, fact by fact: the first one changed, each next one is worked out from the one before.
export const factSteps = path => path.map((k, i) => ({ id: k, label: factName(k), rel: i ? `worked out from ${factName(path[i - 1]).toLowerCase()}` : 'changed' }));
// An engine error in a reader's words: names for fact keys and ingredient ids, "the bar" for the product id.
// shortcut: product ids are matched by the two demo ids; a third product needs its id here.
const FACT_RE = new RegExp(`\\b(${Object.keys(FACT_NAMES).filter(k => k !== 'name').join('|')})\\b`, 'g');
export function plainError(msg) {
  const s = String(msg).replace(/'([^']*)'/g, (_, x) => nice(x)).replace(/\b(?:daybreak-bar(?:-us)?|my-product)\/([^.:]+)/g, 'the $1')
    .replace(/\b(?:daybreak-bar(?:-us)?|my-product)\b/g, 'the bar').replace(FACT_RE, k => factName(k));
  return (s[0].toUpperCase() + s.slice(1)).replace(/([^.])$/, '$1.');
}
// The reader cards and the Reading menu, in the copy deck's words (PROBLEM-AND-UX.md 5.2). The graph keeps its own names.
export const READER_NAMES = {
  'allergy-parent': 'A parent buying for a child with a milk allergy',
  'gym-regular': 'A gym regular',
  'gift-buyer': 'A gift buyer who avoids nuts',
  student: 'A student',
};
export const readerName = v => READER_NAMES[v.id] ?? v.name;
// The reader cards' short form: icon, short name, and a one-word label for the worry the page answers first.
// worry is that concern's id; tests/js/labels.test.mjs checks it against the live page plan, so the two cannot drift.
export const READER_SHORT = {
  'allergy-parent': { name: 'Parent', icon: 'pram', worry: 'allergy', word: 'Milk?', worryIcon: 'shield' },
  'gym-regular': { name: 'Gym regular', icon: 'dumbbell', worry: 'diet', word: 'Diet?', worryIcon: 'leaf' },
  'gift-buyer': { name: 'Gift buyer', icon: 'gift', worry: 'allergy', word: 'Nuts?', worryIcon: 'shield' },
  student: { name: 'Student', icon: 'backpack', worry: 'price', word: 'Price?', worryIcon: 'coin' },
};
// The design map's labels: a section pattern in plain words. The pattern id stays in the label's title.
export const PATTERN_NAMES = {
  'split-hero': 'split headline', 'statement-hero': 'big headline', 'campaign-hero': 'campaign band', 'faq-accordion': 'questions',
  'feature-grid': 'feature grid', 'bento-grid': 'tile grid', 'zigzag-features': 'alternating rows', 'compare-slider': 'side by side',
  'review-summary': 'review score', 'horizontal-rail': 'swipe row', 'testimonial-wall': 'quote wall', 'stats-band': 'numbers row',
  'steps-band': 'steps row', 'trust-badges': 'trust badges', 'pricing-table': 'price table', 'cta-band': 'buy band',
};
export const patternName = id => PATTERN_NAMES[id] ?? nice(id);
export const slotName = slot => ({ proof: 'Reviews' })[slot] ?? slot[0].toUpperCase() + slot.slice(1);
