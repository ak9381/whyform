"""references <run-id>: Claude, as the domain agent, picks which captured reference sections fit the brief's domain.
One call (the mapping model). Input: the brief and a compact catalogue of data/sections/slice.json: per page its id,
industry, region and page type; per section its number, pattern, role and component types with counts. Structure only:
the slice holds no copy. Output references.json: the picked section ids, each with why, and the industries set aside.
The build adds them to the graph as (:Run)-[:PICKED {why, pos}]->(:Section)."""
import json
from . import client, runs
from .plan import MAPPING_MODEL
from .schemas import STR, _obj

STEP = 'plan.references'
SLICE = runs.ROOT / 'data' / 'sections' / 'slice.json'
MAX_PICKS, MAX_WHY, MAX_TOKENS = 12, 200, 2500

SYSTEM = f"""You are the domain agent of the Whyform builder. A business gives a brief. You pick which reference \
sections, captured from real public pages, are worth showing this business as structure to learn from.

The catalogue lists pages. A page starts with a line "page id | industry | region | page type". Each line under it is \
one section: its number, its pattern, its role in brackets when known, then its component types with counts \
(button2 means two buttons). A section id is "<page id>:<number>". The catalogue is structure only, with no copy.

Rules:
- Pick sections whose structure fits what this business sells, in its market, and the note in the brief. A section \
from another industry can fit when its job is the same (for example proof, pricing or an ingredient-like list).
- Pick at most {MAX_PICKS} sections, from at least 3 different pages, covering different jobs on a page.
- section: an exact id from the catalogue. why: one plain sentence for this business, at most {MAX_WHY} characters.
- rejected: industries from the catalogue you set aside for this brief, each with a one-sentence why. It can be empty.
- You never write facts about the business or the pages."""

SCHEMA = _obj({'picked': {'type': 'array', 'items': _obj({'section': STR, 'why': STR})},
               'rejected': {'type': 'array', 'items': _obj({'industry': STR, 'why': STR})}})


def catalogue(sl):
    """(text, {section id: section}, industries): only sections with a breakdown, so every pick can be drawn."""
    by = {}
    for x in sl['sections']:
        if 'components' in x:
            by.setdefault(x['site'], []).append(x)
    num = lambda c: f"{c['type']}{c['count'] if c['count'] > 1 else ''}"
    line = lambda x: (f"{x['ord']} {x['pattern']}" + (f" ({x['role']})" if x.get('role') else '')
                      + (': ' + ' '.join(num(c) for c in x['components']) if x['components'] else ''))
    sites = [s for s in sl['sites'] if s['id'] in by]
    text = '\n\n'.join(f"{s['id']} | {s['industry']} | {s['region']} | {s['page_type']}\n"
                       + '\n'.join(line(x) for x in by[s['id']]) for s in sites)
    return text, {x['id']: x for xs in by.values() for x in xs}, {s['industry'] for s in sites}


def check(out, ids, industries):
    errs, picked = [], out.get('picked', [])
    if not 1 <= len(picked) <= MAX_PICKS:
        errs.append(f'picked has {len(picked)} sections; pick 1 to {MAX_PICKS}')
    seen = set()
    for p in picked:
        if p['section'] not in ids:
            errs.append(f'{p["section"]!r} is not a section id in the catalogue')
        if p['section'] in seen:
            errs.append(f'{p["section"]} is picked twice')
        seen.add(p['section'])
        if not p['why'].strip() or len(p['why']) > MAX_WHY:
            errs.append(f'{p["section"]}: why must be 1 to {MAX_WHY} characters')
    for r in out.get('rejected', []):
        if r['industry'] not in industries:
            errs.append(f'{r["industry"]!r} is not an industry in the catalogue')
        if not r['why'].strip() or len(r['why']) > MAX_WHY:
            errs.append(f'{r["industry"]}: why must be 1 to {MAX_WHY} characters')
    return errs


class ReferencesFailed(Exception):
    pass


def user_text(run_id):
    """(the user message, brief, catalogue text, sections by id, industries). The brief's four fields only."""
    brief = {k: v for k, v in runs.read_json(runs.folder(run_id) / 'brief.json').items() if k in ('domain', 'market', 'sells', 'note')}
    text, ids, industries = catalogue(runs.read_json(SLICE))
    user = 'Brief (JSON):\n' + json.dumps(brief, indent=1, sort_keys=True, ensure_ascii=False) + '\n\nCatalogue:\n\n' + text
    return user, brief, text, ids, industries


def references(run_id, dry=False):
    if dry:
        client.DRY = True
    d = runs.folder(run_id)
    user, brief, text, ids, industries = user_text(run_id)
    if client.is_dry():
        client.seek(run_id, 'calls', STEP)
    out, errs, model = '', [], MAPPING_MODEL
    for attempt in (1, 2):  # one call; one retry with the reason; then fail and keep the output (as plan._ask)
        content = user if attempt == 1 else (f'{user}\n\nYour previous answer was invalid: {"; ".join(errs)}\n'
                                             f'Previous answer:\n{out}\n\nReturn a corrected answer.')
        resp = client.call(run_id, STEP, MAPPING_MODEL, SYSTEM, [{'role': 'user', 'content': content}],
                           max_tokens=MAX_TOKENS, output_schema=SCHEMA, effort='low')
        out, model = client.text_of(resp), resp.get('model', MAPPING_MODEL)
        try:
            got = json.loads(out)
            errs = check(got, ids, industries)
        except ValueError as e:
            errs = [f'not JSON ({e})']
        if resp.get('stop_reason') in ('refusal', 'max_tokens'):
            errs.insert(0, f'stop_reason {resp["stop_reason"]}')
        if not errs:
            break
    else:
        runs.write_json(d / 'references.invalid.json', {'step': STEP, 'errors': errs, 'output': out})
        raise ReferencesFailed(f'{STEP}: invalid output twice: {"; ".join(errs)}. Kept in references.invalid.json.')
    ref = {'run': run_id, 'domain': brief['domain'], 'step': STEP, 'proposed_by': 'claude', 'model': model,
           'catalogue': {'pages': text.count('\n\n') + 1, 'sections': len(ids)},
           'picked': [{'section': p['section'], 'site': ids[p['section']]['site'], 'pattern': ids[p['section']]['pattern'],
                       'why': p['why'], 'proposed_by': 'claude'} for p in got['picked']],
           'rejected': got['rejected']}
    runs.write_json(d / 'references.json', ref)
    return ref
