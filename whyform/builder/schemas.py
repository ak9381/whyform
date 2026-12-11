"""The shapes the planner must return (as JSON schemas for structured output) and the checks on plan.json.
Structured output fixes the shape; the checks here fix the meaning: real tools, real facts, real claims, and a
source counts only if its URL returned 200 in this run."""
import json, re
from ..claims import CLAIMS
from . import fetch, runs

TOOLS_FILE = runs.ROOT / 'data' / 'domains' / 'tools.json'
SOURCE_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,60}$')
NO_TOOL = 'none'
MAX_NEEDS, MAX_SOURCES = 6, 3  # 18 fetches a pass at most: the hosted planner's free-plan subrequest budget


def tool_names():
    return [t['name'] for t in json.loads(TOOLS_FILE.read_text(encoding='utf-8'))['tools']]


def facts():
    return sorted({f for _, uses, _ in CLAIMS.values() for f in uses})


def claims():
    return [{'id': cid, 'surface': s, 'uses': uses} for cid, (s, uses, _) in CLAIMS.items()]


def _obj(props, **extra):
    return {'type': 'object', 'properties': props, 'required': list(props), 'additionalProperties': False, **extra}


STR = {'type': 'string'}
STRS = {'type': 'array', 'items': STR}

NEEDS_SCHEMA = _obj({
    'needs': {'type': 'array', 'items': _obj({
        'id': STR, 'what': STR, 'why': STR, 'note': STR,
        'sources': {'type': 'array', 'items': _obj({'source_id': STR, 'url': STR, 'licence': STR, 'why_this': STR})},
    })},
    'answers': {'type': 'array', 'items': _obj({'item': STR, 'question': STR, 'answer': STR})},
})

MAPPING_SCHEMA = _obj({
    'mappings': {'type': 'array', 'items': _obj({
        'source_id': STR, 'tool': STR, 'note': STR,
        'fields': {'type': 'array', 'items': _obj({'from': STR, 'to': STR})},
        'feeds_facts': STRS, 'used_by_claims': STRS,
    })},
})


def _text(x):
    return isinstance(x, str) and bool(x.strip())


def check_needs(out):
    """Errors in the planner's needs and sources."""
    errs, ids, sids = [], set(), set()
    needs = out.get('needs') if isinstance(out, dict) else None
    if not needs:
        return ['the plan has no needs']
    if len(needs) > MAX_NEEDS or any(len(n.get('sources') or []) > MAX_SOURCES for n in needs):
        errs.append(f'at most {MAX_NEEDS} needs and {MAX_SOURCES} sources per need')
    for n in needs:
        if not _text(n.get('id')) or n['id'] in ids:
            errs.append(f'need id {n.get("id")!r} is empty or repeated')
        ids.add(n.get('id'))
        for k in ('what', 'why'):
            if not _text(n.get(k)):
                errs.append(f'need {n.get("id")}: {k} is empty')
        if not n.get('sources') and not _text(n.get('note')):
            errs.append(f'need {n.get("id")}: no source and no note; say "no source found"')
        for s in n.get('sources', []):
            sid = s.get('source_id', '')
            if not SOURCE_ID.match(sid or '') or sid in sids:
                errs.append(f'source id {sid!r} is not lowercase-with-hyphens or is repeated')
            sids.add(sid)
            problem = fetch.url_problem(s.get('url', ''))
            if problem:
                errs.append(f'source {sid}: {problem}')
            for k in ('licence', 'why_this'):
                if not _text(s.get(k)):
                    errs.append(f'source {sid}: {k} is empty; write "unknown" if the licence is not stated')
    return errs


def check_mapping(m, where):
    errs = []
    tools = tool_names()
    if m.get('tool') == NO_TOOL:
        if m.get('fields') or not _text(m.get('note')):
            errs.append(f'{where}: tool "none" needs no fields and a note, for example "no tool for this source"')
    elif m.get('tool') not in tools:
        errs.append(f'{where}: tool {m.get("tool")!r} is not one of the builder tools {tools}')
    for f in m.get('fields', []):
        if not (_text(f.get('from')) and _text(f.get('to'))):
            errs.append(f'{where}: a field mapping is empty')
    known_facts, known_claims = set(facts()), {c['id'] for c in claims()}
    errs += [f'{where}: unknown fact {f!r}' for f in m.get('feeds_facts', []) if f not in known_facts]
    errs += [f'{where}: unknown claim {c!r}' for c in m.get('used_by_claims', []) if c not in known_claims]
    return errs


def check_mappings(out, counted_ids):
    if not isinstance(out, dict) or not isinstance(out.get('mappings'), list):
        return ['no mappings list']
    got = [m.get('source_id') for m in out['mappings']]
    errs = [f'mapping for {s!r}, which is not a counted source' for s in got if s not in counted_ids]
    errs += [f'no mapping for source {s!r}' for s in counted_ids if s not in got]
    errs += [f'two mappings for source {s!r}' for s in set(got) if got.count(s) > 1]
    for m in out['mappings']:
        errs += check_mapping(m, f'mapping {m.get("source_id")}')
    return errs


BY = ('claude', 'builder', 'client')  # client: the user's own AI client planned it, through the hosted MCP agent


def validate_plan(p):
    """Every error in a plan.json, from Claude or the template. An empty list means valid."""
    errs = check_needs(p)
    if p.get('proposed_by') not in BY:
        errs.append('proposed_by must be claude, builder or client')
    for n in p.get('needs', []):
        if n.get('proposed_by') not in BY:
            errs.append(f'need {n.get("id")}: proposed_by missing')
        for s in n.get('sources', []):
            sid, f = s.get('source_id'), s.get('fetch')
            ok = f is None or f.get('status') == 200
            if s.get('counted') is not ok:
                errs.append(f'source {sid}: counted must be {ok} (a source counts only if its URL returned 200)')
            if s.get('proposed_by') not in BY or not isinstance(s.get('reused'), bool):
                errs.append(f'source {sid}: proposed_by or reused missing')
            m = s.get('mapping')
            if m is None:
                if s.get('counted'):
                    errs.append(f'source {sid}: a counted source needs a mapping')
                continue
            if not s.get('counted'):
                errs.append(f'source {sid}: a source that did not return 200 cannot have a mapping')
            if m.get('proposed_by') not in BY:
                errs.append(f'source {sid}: mapping proposed_by missing')
            errs += check_mapping(m, f'source {sid}')
    return errs
