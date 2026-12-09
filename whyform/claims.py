"""Every line Whyform writes, per surface, and the facts it uses. A render returning None hides the line.
Template lines (data/packs/food.claims.json) render with fill(); the code renders below stay as code."""
import re


def money(f, v):
    """$32, $9.50 in the US; ₹479 in India."""
    if f.get('market') == 'us':
        return f'${v:.2f}' if v != int(v) else f'${int(v)}'
    return f'₹{round(v)}'


def _word(x):
    """en:sesame-seeds -> sesame seeds"""
    return x.split(':', 1)[1].replace('-', ' ')


def _allergens(f):
    a = f['allergens']
    return ', '.join(_word(x) for x in a) if a else ''


def _gluten_free(f):
    """No gluten in the walk is not proof (oats are often cross-contaminated): the claim also needs the product's own
    certified_gluten_free fact."""
    return 'en:gluten' not in f['allergens'] and bool(f.get('certified_gluten_free'))


# The "No nut ingredients" badge's allergens. Every reader who avoids nuts avoids exactly these (data/packs/viewers.json, AVOIDS
# in the graph), so the badge and the reader's warning cannot disagree; tests/test_qa_wave2.py checks it on the graph.
# The badge names the recipe only: the graph holds no cross-contact facts, so it never says "free".
NUTS = ('en:nuts', 'en:peanuts')
# Allergens that come from an animal: the only reasons the vegan answer gives for "No".
ANIMAL = ('en:milk', 'en:eggs', 'en:fish', 'en:crustaceans', 'en:molluscs')


def _badge_list(f):
    """f['listed'] (a real bar: all we hold is its published ingredient list) says so in the words: "... listed"."""
    listed = ' listed' if f.get('listed') else ''
    return [b for b, ok in (('Vegan', f['vegan'] == 'yes'), ('No dairy ingredients' + listed, 'en:milk' not in f['allergens']),
                            ('No nut ingredients' + listed, not set(NUTS) & set(f['allergens'])),
                            ('Gluten-free', _gluten_free(f))) if ok]


def _badges(f):
    return ' · '.join(_badge_list(f))


# Google Ads Help, "About responsive search ads" (support.google.com/google-ads/answer/7684791, read 8 Dec 2026):
# 3 to 15 headlines of up to 30 characters, 2 to 4 descriptions of up to 90 characters.
HEADLINE, DESCRIPTION = 30, 90
MIN_HEADLINES, MIN_DESCRIPTIONS = 3, 2
SLOGAN = 'Snack without the guesswork'
LISTED = 'Read from the ingredient list'  # in the slogan's place on a product known only by its published list
NOT_ENOUGH = 'Not enough true lines for an ad yet'


def _fit(cands, limit):
    """The first candidate (longest first) that fits, else None. Never cut mid-word."""
    return next((c for c in cands if len(c) <= limit), None)


def _pack(items, limit):
    """Headlines from whole items: each takes as many next items as fit, joined by '. '. An item that fits nowhere is dropped."""
    out, i = [], 0
    while i < len(items):
        j = next((j for j in range(len(items), i, -1) if len('. '.join(items[i:j])) <= limit), None)
        if j:
            out.append('. '.join(items[i:j]))
        i = j or i + 1
    return out


def _ad(heads, desc):
    """One string per claim, so each stays one line in the evals: headlines joined by ' | ', a newline, the description."""
    return ' | '.join(heads) + ('\n' + desc if desc else '')


def _ad_diet(f):
    b = _badge_list(f)
    if not b:
        return None
    slogan = LISTED if f.get('listed') else SLOGAN
    return _ad((_pack(b, HEADLINE) + [slogan])[:2], _fit(['. '.join(b) + f'. {slogan}.', '. '.join(b) + '.'], DESCRIPTION))


def _ad_price(f):
    """Headline 3 is the offer; description 2 adds the stated return policy, so it never repeats the headline."""
    p = ([f"{f['savings_pct']}% off today"] if f['savings_pct'] > 0 else []) + (['Ships free'] if f['ships_free'] else [])
    r = [f"{f['return_days']}-day easy returns"] if f['return_days'] > 0 else []
    return _ad(_pack(p, HEADLINE)[:1], _fit(['. '.join(p + r) + '.', '. '.join(p) + '.'], DESCRIPTION)) if p else None


def ad_parts(lines):
    """The responsive search ad from the two ad lines: {'headlines', 'descriptions'}, or None when too few true lines fit.
    A part over its limit (an approved wording, say) is left out, so no ad part is ever over Google's limits."""
    heads, descs = [], []
    for cid in ('ad.diet', 'ad.price'):
        h, _, d = (lines.get(cid) or '').partition('\n')
        heads += [x for x in h.split(' | ') if x and len(x) <= HEADLINE]
        descs += [d] if d and len(d) <= DESCRIPTION else []
    return {'headlines': heads, 'descriptions': descs} if len(heads) >= MIN_HEADLINES and len(descs) >= MIN_DESCRIPTIONS else None


def _vegan_answer(f):
    if f['vegan'] == 'yes':
        return 'Yes. ' + (f"It contains {_allergens(f)}." if _allergens(f) else 'No major allergens in the recipe.')
    animal = [_word(x) for x in f['allergens'] if x in ANIMAL]
    return 'No. ' + (f"It contains {', '.join(animal)}." if animal else 'Some ingredients are not plant-based, or may not be.')


def _diet_props(f):
    """Diet facts as Product additionalProperty entries (schema.org suitableForDiet is not a Product property)."""
    out = [d for d, ok in (('Vegan', f['vegan'] == 'yes'), ('Vegetarian', f['vegetarian'] == 'yes'), ('Gluten-free', _gluten_free(f))) if ok]
    return ', '.join(f'{{"@type": "PropertyValue", "name": "Diet", "value": "{d}"}}' for d in out)


def _rival(f):
    ours, theirs = set(f['allergens']), set(f['rival_allergens'])
    if not f.get('rival_name'):
        return None
    diffs = [_word(x) for x in sorted(theirs - ours)]
    bits = []
    if diffs:
        bits.append('no ' + ', '.join(diffs))
    if f['vegan'] == 'yes' and f['rival_vegan'] != 'yes':
        bits.append('fully plant-based')
    if not bits:
        return f"Same allergens as {_rival_name(f)}, {'+' if f['code_price'] > f['rival_price'] else '-'}{money(f, abs(f['code_price'] - f['rival_price']))} on price." if f['code_price'] != f['rival_price'] else None
    return f"Unlike {_rival_name(f)} ({money(f, f['rival_price'])}): " + ' and '.join(bits) + '.'


def _rival_name(f):
    """Mid-sentence, a rival name that starts with "The " reads lowercase (JS: claims.js rivalName)."""
    n = str(f['rival_name'])
    return 'the ' + n[4:] if n.startswith('The ') else n


# id: (surface, facts used, render)
CLAIMS = {
    'hero.badges': ('page', ['vegan', 'allergens', 'certified_gluten_free'], _badges),
    'hero.tagline': ('page', ['vegan'], lambda f: {'yes': 'Nothing in it comes from an animal.', 'no': 'Made with an animal ingredient.'}
                     .get(f['vegan'], 'Some ingredients may come from an animal.')),
    'hero.price': ('page', ['code_price', 'mrp', 'market'], lambda f: money(f, f['code_price'])
                   + (f" (was {money(f, f['mrp'])})" if f['mrp'] > f['code_price'] else '') if f.get('market') == 'us'
                   else f"{money(f, f['code_price'])} (MRP {money(f, f['mrp'])})"),
    'offer.savings': ('page', ['savings', 'savings_pct', 'market'],
                      lambda f: f"You save {money(f, f['savings'])} ({f['savings_pct']}% off)" if f['savings_pct'] > 0 else None),
    'offer.shipping': ('page', ['ships_free', 'ship_threshold', 'ship_fee', 'market'],
                       lambda f: 'Ships free' if f['ships_free'] else f"Shipping {money(f, f['ship_fee'])} (free over {money(f, f['ship_threshold'])})"),
    'pricing.emi': ('page', ['emi', 'emi_months', 'market'], lambda f: f"Or {f['emi_months']} interest-free payments of {money(f, f['emi'])}"
                    if f.get('market') == 'us' else f"Or {money(f, f['emi'])}/month for {f['emi_months']} months"),
    'faq.allergens': ('page', ['allergens'], lambda f: f"Contains: {_allergens(f)}." if _allergens(f) else 'Contains no major allergens listed in our recipe.'),
    'faq.vegan': ('page', ['vegan'], lambda f: 'Yes, every ingredient is plant-based.' if f['vegan'] == 'yes'
                  else 'No. Some ingredients are not plant-based, or may not be.'),
    'faq.returns': ('page', ['return_days'], lambda f: f"{f['return_days']}-day easy returns."),
    'ad.diet': ('ads', ['vegan', 'allergens', 'certified_gluten_free'], _ad_diet),  # headlines 1 and 2, description 1
    'ad.price': ('ads', ['savings_pct', 'ships_free', 'return_days'], _ad_price),  # headline 3, description 2
    'seo.title': ('seo', ['vegan', 'allergens', 'certified_gluten_free', 'name'], lambda f: '{name}' + (f" | {_badges(f)}" if _badges(f) else '')),
    'seo.description': ('seo', ['code_price', 'allergens', 'market'],
                        lambda f: f"{money(f, f['code_price'])}." + (f" Contains {_allergens(f)}." if _allergens(f) else '')),
    'jsonld.offer': ('schema', ['code_price', 'market', 'in_stock'], lambda f: f'"offers": {{"@type": "Offer", "price": "{f["code_price"]}", '
                     f'"priceCurrency": "{"USD" if f.get("market") == "us" else "INR"}", '
                     f'"availability": "https://schema.org/{"InStock" if f.get("in_stock", True) else "OutOfStock"}"}}'),
    'jsonld.diet': ('schema', ['vegan', 'vegetarian', 'allergens', 'certified_gluten_free'], lambda f: f'"additionalProperty": [{_diet_props(f)}]'),
    'aeo.answer': ('aeo', ['vegan', 'allergens', 'name'], lambda f: 'Is {name} vegan? ' + _vegan_answer(f)),
    'proof.reviews': ('page', ['review_avg', 'review_count', 'demo'],
                      lambda f: ('Sample numbers for a fictional brand: rated' if f.get('demo') else 'Rated')
                      + f" {f['review_avg']} out of 5 by {f['review_count']} buyers" if f['review_count'] >= 20 else None),
    'compare.rival': ('page', ['allergens', 'vegan', 'rival_allergens', 'rival_vegan', 'rival_price', 'code_price', 'rival_name', 'market'], _rival),
    'email.subject': ('email', ['savings_pct', 'vegan', 'name'], lambda f: (f"{f['savings_pct']}% off " if f['savings_pct'] > 0 else '') + '{name}'
                      + (' (vegan)' if f['vegan'] == 'yes' else '')),
}


def render(cid, facts, name):
    text = CLAIMS[cid][2](facts)
    return None if text is None else text.replace('{name}', name)


# ---------- template lines from a claim pack: {fact} slots and one `when` fact, nothing else (JS: fill in claims.js) ----------
SLOT = re.compile(r'\{([a-z_]+)\}')


def _say(v):
    """A fact in words: a list joins with commas and "and", a whole number has no ".0", a boolean is yes or no."""
    if isinstance(v, list):
        w = [_say(x) for x in v]
        return ', '.join(w[:-1]) + ' and ' + w[-1] if len(w) > 1 else ''.join(w)
    if isinstance(v, bool):
        return 'yes' if v else 'no'
    return str(int(v)) if isinstance(v, float) and v.is_integer() else str(v)


def fill(spec, facts):
    """A template line, or None (hidden) when its `when` fact is empty, false, zero or missing."""
    if not facts.get(spec['when']):
        return None
    return SLOT.sub(lambda m: _say(facts[m.group(1)]), spec['template'])
