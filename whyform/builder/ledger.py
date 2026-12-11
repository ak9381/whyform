"""runs/ledger.jsonl: one line when a call is reserved (its worst case) and one when it is settled (real usage).
A call whose worst case would pass a cap is refused before it is made. A line left reserved by a crash counts at
its worst case."""
import json, uuid
from . import runs

CAP_TOTAL_USD = 60.0
CAP_RUN_USD = 12.0

# US dollars per million tokens: (input, output, cache read). From the claude-api skill's model table, cached 2026-11-03.
PRICES_DATE = '2026-11-03'
PRICES = {
    'claude-opus-5-5': (4.0, 20.0, 0.20),
    'claude-sonnet-5-5': (2.0, 10.0, 0.10),
    # refusal fallbacks the client names (server side, same call)
    'claude-opus-4-8': (5.0, 25.0, 0.50),
    'claude-sonnet-5': (2.0, 10.0, 0.20),
}
CACHE_WRITE = 1.25  # times the input price, 5-minute cache
FALLBACK = {'claude-opus-5-5': 'claude-opus-4-8', 'claude-sonnet-5-5': 'claude-sonnet-5'}


class BudgetExceeded(Exception):
    pass


def path():
    return runs.RUNS / 'ledger.jsonl'


def _price(model):
    if model not in PRICES:
        raise ValueError(f'no price for model {model!r}; add it to PRICES from the claude-api skill first')
    return PRICES[model]


def _lines():
    p = path()
    return [json.loads(x) for x in p.read_text(encoding='utf-8').splitlines() if x.strip()] if p.exists() else []


def spent(run=None):
    """Settled dollars, plus worst case for every reservation that was never settled."""
    lines = [x for x in _lines() if run is None or x['run'] == run]
    settled = {x['id'] for x in lines if x['status'] == 'settled'}
    return sum(x['usd'] for x in lines if x['status'] == 'settled' or x['id'] not in settled)


def worst_case(model, input_tokens, max_tokens):
    """Every model in the fallback chain may bill, each at the cache-write input price and the full max_tokens."""
    chain = [model] + ([FALLBACK[model]] if model in FALLBACK else [])
    return sum((input_tokens * _price(m)[0] * CACHE_WRITE + max_tokens * _price(m)[1]) / 1e6 for m in chain)


def _append(line):
    path().parent.mkdir(parents=True, exist_ok=True)
    with path().open('a', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(line) + '\n')
    return line


def reserve(run, step, model, input_tokens, max_tokens, at=None):
    worst = worst_case(model, input_tokens, max_tokens)
    if spent() + worst > CAP_TOTAL_USD:
        raise BudgetExceeded(f'refused: this call could cost {worst:.2f} dollars and the total cap is {CAP_TOTAL_USD:.0f} '
                             f'({spent():.2f} spent)')
    if spent(run) + worst > CAP_RUN_USD:
        raise BudgetExceeded(f'refused: this call could cost {worst:.2f} dollars and the run cap is {CAP_RUN_USD:.0f} '
                             f'({spent(run):.2f} spent on {run})')
    rid = uuid.uuid4().hex[:12]
    _append({'id': rid, 'at': at or runs.now(), 'run': run, 'step': step, 'model': model, 'status': 'reserved',
             'input_tokens': input_tokens, 'max_tokens': max_tokens, 'usd': round(worst, 6),
             'total_usd': round(spent() + worst, 6)})
    return rid


def cost(usage, model):
    p_in, p_out, p_read = _price(model)
    return (usage.get('input_tokens', 0) * p_in + usage.get('cache_creation_input_tokens', 0) * p_in * CACHE_WRITE
            + usage.get('cache_read_input_tokens', 0) * p_read + usage.get('output_tokens', 0) * p_out) / 1e6


def settle(rid, usage, served_model, at=None):
    res = next(x for x in _lines() if x['id'] == rid and x['status'] == 'reserved')
    usd, note = cost(usage, res['model']), ''
    if served_model not in PRICES:  # never lose the record of a paid call over a missing price
        usd, note = res['usd'], f'served by {served_model}, which has no price here; settled at the reserved worst case'
    elif served_model != res['model']:  # a fallback ran: price at both models, an upper bound
        usd += cost(usage, served_model)
        note = f'fallback to {served_model}; priced at both models'
    line = {'id': rid, 'at': at or runs.now(), 'run': res['run'], 'step': res['step'], 'model': res['model'],
            'served_by': served_model, 'status': 'settled',
            **{k: usage.get(k, 0) for k in ('input_tokens', 'output_tokens', 'cache_creation_input_tokens',
                                            'cache_read_input_tokens')},
            'usd': round(usd, 6), 'note': note}
    line['total_usd'] = round(spent() - res['usd'] + usd, 6)
    return _append(line)


def summary():
    """Per run, step and model: calls, tokens and dollars."""
    out = {}
    for x in _lines():
        if x['status'] != 'settled':
            continue
        k = (x['run'], x['step'], x['model'])
        s = out.setdefault(k, {'calls': 0, 'input_tokens': 0, 'output_tokens': 0, 'cache_tokens': 0, 'usd': 0.0})
        s['calls'] += 1
        s['input_tokens'] += x['input_tokens']
        s['output_tokens'] += x['output_tokens']
        s['cache_tokens'] += x['cache_creation_input_tokens'] + x['cache_read_input_tokens']
        s['usd'] += x['usd']
    return out
