"""Every line Whyform writes, per surface, and the facts it uses. A render returning None hides the line."""


def _allergens(f):
    a = f['allergens']
    return ', '.join(x.split(':', 1)[1] for x in a) if a else ''


def _badges(f):
    out = [b for b, ok in (('Vegan', f['vegan'] == 'yes'), ('Dairy-free', 'en:milk' not in f['allergens']),
                           ('Nut-free', 'en:nuts' not in f['allergens'] and 'en:peanuts' not in f['allergens']),
                           ('Gluten-free', 'en:gluten' not in f['allergens'])) if ok]
    return ' · '.join(out)


def _diet_types(f):
    out = []
    if f['vegan'] == 'yes':
        out.append('"https://schema.org/VeganDiet"')
    if f['vegetarian'] == 'yes':
        out.append('"https://schema.org/VegetarianDiet"')
    if 'en:gluten' not in f['allergens']:
        out.append('"https://schema.org/GlutenFreeDiet"')
    return ', '.join(out)


def _rival(f):
    ours, theirs = set(f['allergens']), set(f['rival_allergens'])
    if not f.get('rival_name'):
        return None
    diffs = [x.split(':', 1)[1] for x in sorted(theirs - ours)]
    bits = []
    if diffs:
        bits.append('no ' + ', '.join(diffs))
    if f['vegan'] == 'yes' and f['rival_vegan'] != 'yes':
        bits.append('fully plant-based')
    if not bits:
        return f"Same allergens as {f['rival_name']}, ₹{f['code_price'] - f['rival_price']:+d} on price." if f['code_price'] != f['rival_price'] else None
    return f"Unlike {f['rival_name']} (₹{f['rival_price']}): " + ' and '.join(bits) + '.'


# id: (surface, facts used, render)
CLAIMS = {
    'hero.badges': ('page', ['vegan', 'allergens'], _badges),
    'hero.price': ('page', ['code_price', 'mrp'], lambda f: f"₹{f['code_price']} (MRP ₹{f['mrp']})"),
    'offer.savings': ('page', ['savings', 'savings_pct'], lambda f: f"You save ₹{f['savings']} ({f['savings_pct']}% off)"),
    'offer.shipping': ('page', ['ships_free', 'ship_threshold', 'ship_fee'],
                       lambda f: 'Ships free' if f['ships_free'] else f"Shipping ₹{f['ship_fee']} (free over ₹{f['ship_threshold']})"),
    'pricing.emi': ('page', ['emi', 'emi_months'], lambda f: f"Or ₹{f['emi']}/month for {f['emi_months']} months"),
    'faq.allergens': ('page', ['allergens'], lambda f: f"Contains: {_allergens(f)}." if _allergens(f) else 'Contains no major allergens listed in our recipe.'),
    'faq.vegan': ('page', ['vegan'], lambda f: 'Yes, every ingredient is plant-based.' if f['vegan'] == 'yes'
                  else 'No. Some ingredients are not plant-based, or may not be.'),
    'faq.returns': ('page', ['return_days'], lambda f: f"{f['return_days']}-day easy returns."),
    'ad.diet': ('ads', ['vegan', 'allergens'], lambda f: (_badges(f) + '. Snack without the guesswork.') if _badges(f) else None),
    'ad.price': ('ads', ['savings_pct', 'ships_free'], lambda f: f"{f['savings_pct']}% off today." + (' Ships free.' if f['ships_free'] else '')),
    'seo.title': ('seo', ['vegan', 'allergens'], lambda f: '{name}' + (f" | {_badges(f)}" if _badges(f) else '')),
    'seo.description': ('seo', ['code_price', 'allergens'],
                        lambda f: f"₹{f['code_price']}." + (f" Contains {_allergens(f)}." if _allergens(f) else '')),
    'jsonld.offer': ('schema', ['code_price'], lambda f: f'"offers": {{"@type": "Offer", "price": "{f["code_price"]}", "priceCurrency": "INR"}}'),
    'jsonld.diet': ('schema', ['vegan', 'vegetarian', 'allergens'], lambda f: f'"suitableForDiet": [{_diet_types(f)}]'),
    'aeo.answer': ('aeo', ['vegan', 'allergens'], lambda f: f"Is {{name}} vegan? {'Yes' if f['vegan'] == 'yes' else 'No'}. "
                   + (f"It contains {_allergens(f)}." if _allergens(f) else 'No major allergens in the recipe.')),
    'proof.reviews': ('page', ['review_avg', 'review_count'],
                      lambda f: f"Rated {f['review_avg']} out of 5 by {f['review_count']} buyers" if f['review_count'] >= 20 else None),
    'compare.rival': ('page', ['allergens', 'vegan', 'rival_allergens', 'rival_vegan', 'rival_price', 'code_price', 'rival_name'], _rival),
    'email.subject': ('email', ['savings_pct', 'vegan'], lambda f: f"{f['savings_pct']}% off {{name}}"
                      + (' (vegan)' if f['vegan'] == 'yes' else '')),
}


def render(cid, facts, name):
    text = CLAIMS[cid][2](facts)
    return None if text is None else text.replace('{name}', name)
