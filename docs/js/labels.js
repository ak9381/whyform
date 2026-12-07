// What a person reads in place of a system id. The canonical id stays in data, downloads, the CLI and a title attribute.
export const LINE_NAMES = {
  'hero.badges': 'Badges',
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
};
export const lineName = id => LINE_NAMES[id] ?? id;
// en:whey-protein-isolate -> whey protein isolate (any two-letter taxonomy prefix)
export const nice = id => String(id).replace(/^[a-z]{2}:/, '').replace(/-/g, ' ');
