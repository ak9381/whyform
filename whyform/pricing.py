"""Pricing fact pack: base facts a shop sets, and facts derived from them."""

BASE = ['mrp', 'sale_pct', 'code_pct', 'ship_threshold', 'ship_fee', 'emi_months', 'return_days']

# name: (inputs, formula). Order is topological: each formula only reads facts above it.
DERIVED = {
    'sale_price': (['mrp', 'sale_pct'], lambda f: round(f['mrp'] * (1 - f['sale_pct'] / 100))),
    'code_price': (['sale_price', 'code_pct'], lambda f: round(f['sale_price'] * (1 - f['code_pct'] / 100))),
    'savings': (['mrp', 'code_price'], lambda f: f['mrp'] - f['code_price']),
    'savings_pct': (['savings', 'mrp'], lambda f: round(100 * f['savings'] / f['mrp'])),
    'ships_free': (['code_price', 'ship_threshold'], lambda f: f['code_price'] >= f['ship_threshold']),
    'delivered': (['code_price', 'ships_free', 'ship_fee'], lambda f: f['code_price'] + (0 if f['ships_free'] else f['ship_fee'])),
    'emi': (['delivered', 'emi_months', 'market'],
            lambda f: round(f['delivered'] / f['emi_months'], 2) if f.get('market') == 'us' else round(f['delivered'] / f['emi_months'])),
}


def derive(values, only=None):
    """Fill derived facts in order. `only`: recompute just these names (the reachable set)."""
    out = dict(values)
    for name, (_, fn) in DERIVED.items():
        if only is None or name in only:
            out[name] = fn(out)
    return out
