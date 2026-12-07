// Port of whyform/pricing.py. Keep the two in step: tests/js/parity.test.mjs checks them against each other.

export const BASE = ['mrp', 'sale_pct', 'code_pct', 'ship_threshold', 'ship_fee', 'emi_months', 'return_days'];

// Python's round(): halves go to the even neighbour.
export function pyRound(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

// name: [inputs, formula]. Order is topological: each formula only reads facts above it.
export const DERIVED = {
  sale_price: [['mrp', 'sale_pct'], f => pyRound(f.mrp * (1 - f.sale_pct / 100))],
  code_price: [['sale_price', 'code_pct'], f => pyRound(f.sale_price * (1 - f.code_pct / 100))],
  savings: [['mrp', 'code_price'], f => f.mrp - f.code_price],
  savings_pct: [['savings', 'mrp'], f => pyRound(100 * f.savings / f.mrp)],
  ships_free: [['code_price', 'ship_threshold'], f => f.code_price >= f.ship_threshold],
  delivered: [['code_price', 'ships_free', 'ship_fee'], f => f.code_price + (f.ships_free ? 0 : f.ship_fee)],
  emi: [['delivered', 'emi_months'], f => pyRound(f.delivered / f.emi_months)],
};

// Fill derived facts in order. `only`: recompute just these names (the reachable set).
export function derive(values, only = null) {
  const out = { ...values };
  for (const [name, [, fn]] of Object.entries(DERIVED)) {
    if (only === null || only.has(name)) out[name] = fn(out);
  }
  return out;
}
