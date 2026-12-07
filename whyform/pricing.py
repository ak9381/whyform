"""Pricing fact pack: base facts a shop sets, and facts derived from them."""

BASE = ['mrp', 'sale_pct', 'code_pct', 'ship_threshold', 'ship_fee', 'emi_months', 'return_days']


def amount(f, x):
    """Whole rupees in India; cents in the US. A whole amount stays an int, so $32 exports as 32, not 32.0."""
    if f.get('market') != 'us':
        return round(x)
    r = round(x, 2)
    return int(r) if r == int(r) else r


# name: (inputs, formula). Order is topological: each formula only reads facts above it.
DERIVED = {
    'sale_price': (['mrp', 'sale_pct', 'market'], lambda f: amount(f, f['mrp'] * (1 - f['sale_pct'] / 100))),
    'code_price': (['sale_price', 'code_pct', 'market'], lambda f: amount(f, f['sale_price'] * (1 - f['code_pct'] / 100))),
    'savings': (['mrp', 'code_price', 'market'], lambda f: amount(f, f['mrp'] - f['code_price'])),
    'savings_pct': (['savings', 'mrp'], lambda f: round(100 * f['savings'] / f['mrp'])),
    'ships_free': (['code_price', 'ship_threshold'], lambda f: f['code_price'] >= f['ship_threshold']),
    'delivered': (['code_price', 'ships_free', 'ship_fee', 'market'],
                  lambda f: amount(f, f['code_price'] + (0 if f['ships_free'] else f['ship_fee']))),
    'emi': (['delivered', 'emi_months', 'market'], lambda f: amount(f, f['delivered'] / f['emi_months'])),
}


def derive(values, only=None):
    """Fill derived facts in order. `only`: recompute just these names (the reachable set)."""
    out = dict(values)
    for name, (_, fn) in DERIVED.items():
        if only is None or name in only:
            out[name] = fn(out)
    return out
