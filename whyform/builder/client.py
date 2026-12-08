"""The one place the builder calls Claude. Live: count tokens, reserve the worst case in the ledger, call, settle,
and record the request and response bodies (never headers) in calls/NNN.json. Dry run: return the next recorded
response and fail if the request differs. The SDK is imported only in the live branch, and it finds the key in the shell
itself: this module never reads, prints or stores the key."""
import json, os, sys
from . import ledger, runs

DEFAULT_MAX_TOKENS = 16000
NO_KEY = 'Set ANTHROPIC_API_KEY in your shell. See .env.example.'
FALLBACK_BETA = 'server-side-fallback-2026-07-01'
DRY = False
_cursor = {}


class ReplayMismatch(Exception):
    pass


def is_dry():
    return DRY or os.environ.get('WHYFORM_BUILDER_DRY') == '1'


def reset():
    global DRY
    DRY = False
    _cursor.clear()


def position(run, kind):
    """How many recorded files of this kind a dry run has replayed so far."""
    return _cursor.get((run, kind), 0)


def reset_cursor(run):
    for k in [k for k in _cursor if k[0] == run]:
        del _cursor[k]


def seek(run, kind, step):
    """Dry run: start the replay at the first recorded call of this step, unless the cursor is already past it.
    shortcut: a step run live twice replays from its first attempt; replay the second by hand if that happens."""
    files = sorted((runs.folder(run) / kind).glob('[0-9][0-9][0-9].json'))
    first = next((i for i, p in enumerate(files) if runs.read_json(p).get('step') == step), None)
    if first is not None and _cursor.get((run, kind), 0) < first:
        _cursor[(run, kind)] = first


def next_recorded(run, kind):
    """The next calls/ or fetches/ file of a run, in order, for a dry run."""
    n = _cursor.get((run, kind), 0) + 1
    _cursor[(run, kind)] = n
    p = runs.folder(run) / kind / f'{n:03d}.json'
    if not p.exists():
        raise ReplayMismatch(f'dry run: no recorded {kind} {n:03d} in {run}')
    return p, runs.read_json(p)


def body(model, system, messages, tools=None, max_tokens=DEFAULT_MAX_TOKENS, output_schema=None, effort='high'):
    b = {'model': model, 'max_tokens': max_tokens, 'system': system, 'messages': messages,
         'thinking': {'type': 'adaptive'}, 'output_config': {'effort': effort}}
    if output_schema:
        b['output_config']['format'] = {'type': 'json_schema', 'schema': output_schema}
    if tools:
        b['tools'] = tools
    if model in ledger.FALLBACK:  # on a safety decline the API reruns the same request on this model, in the same call
        b['betas'] = [FALLBACK_BETA]
        b['fallbacks'] = [{'model': ledger.FALLBACK[model]}]
    return json.loads(json.dumps(b))


def _live(run, step, b):
    import anthropic  # live branch only
    c = anthropic.Anthropic(max_retries=0)  # a retry would bill outside the reservation; plan.py retries itself
    count = {k: b[k] for k in ('model', 'system', 'messages', 'tools', 'thinking', 'output_config') if k in b}
    try:
        n = c.beta.messages.count_tokens(**count).input_tokens
    except (TypeError, anthropic.AuthenticationError):  # TypeError: the SDK found no credentials
        print(NO_KEY)
        sys.exit(2)
    rid = ledger.reserve(run, step, b['model'], n, b['max_tokens'])
    resp = c.beta.messages.create(**b).model_dump(mode='json', exclude_none=True)
    ledger.settle(rid, resp.get('usage', {}), resp.get('model', b['model']))
    return n, resp


def call(run, step, model, system, messages, tools=None, max_tokens=DEFAULT_MAX_TOKENS, output_schema=None,
         effort='high'):
    b = body(model, system, messages, tools, max_tokens, output_schema, effort)
    if is_dry():
        p, rec = next_recorded(run, 'calls')
        if rec['request'] != b:
            diff = sorted(k for k in set(b) | set(rec['request']) if b.get(k) != rec['request'].get(k))
            raise ReplayMismatch(f'dry run: request for {p.name} differs from the recording in {", ".join(diff)}')
        return rec['response']
    counted, resp = _live(run, step, b)
    runs.write_json(runs.next_file(runs.folder(run) / 'calls'),
                    {'step': step, 'at': runs.now(), 'counted_input_tokens': counted, 'request': b, 'response': resp})
    r = runs.read(run)
    runs.update(run, model_calls=r['model_calls'] + 1, models=sorted(set(r['models']) | {resp.get('model', model)}))
    return resp


def text_of(resp):
    """The JSON text of a structured-output response."""
    return ''.join(blk.get('text', '') for blk in resp.get('content', []) if blk.get('type') == 'text')
