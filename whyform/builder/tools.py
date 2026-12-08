"""The builder's import tools (data/domains/tools.json): thin wrappers over whyform.sources and the engine's product
loader. Fixed code, no model, no key. Same input, same graph.

Every tool takes a run and one source id from that run's plan. It refuses a source or a mapping with no approve line from
the owner, a source the plan maps to another tool, and a plan URL that is not the locked snapshot's URL. import_* tools
verify the locked sha256 first and read only the committed snapshot. fetch_* tools are the only ones that use the network,
once, to refresh a committed snapshot and its lock entry; they refuse in a dry run."""
import glob, json, os, urllib.parse
from . import client, runs
from .. import engine, sources

OFF, FDA = 'off', 'fda'
LOCK_OF = {'import_off_taxonomy': OFF, 'fetch_off_taxonomy': OFF, 'import_openfda_recalls': FDA,
           'fetch_openfda_recalls': FDA}
IMPORT_OF = {'fetch_off_taxonomy': 'import_off_taxonomy', 'fetch_openfda_recalls': 'import_openfda_recalls'}
# Plan source ids that name a lock entry under another id: the template and the fixture predate the short id "fda".
PLAN_TO_LOCK = {'openfda-food-enforcement': FDA}


class Refused(ValueError):
    pass


def same_endpoint(a, b):
    """Same scheme, host and path. The query is ignored: imports read the locked snapshot, fetched with the lock's own
    pinned query, never the plan URL's."""
    pa, pb = urllib.parse.urlsplit(a), urllib.parse.urlsplit(b)
    return (pa.scheme, pa.hostname, pa.path.rstrip('/')) == (pb.scheme, pb.hostname, pb.path.rstrip('/'))


def lock_id(source_id, url=None):
    """The lock entry a plan source names. Its URL decides when it equals a locked URL: a planner may name the same
    snapshot with any id."""
    if url:
        e = next((e for e in sources.read_lock() if same_endpoint(e['url'], url)), None)
        if e:
            return e['id']
    return PLAN_TO_LOCK.get(source_id, source_id)


def decisions(run_id):
    """The owner's latest decision per item. Append-only file: a later line overrides an earlier one."""
    p = runs.folder(run_id) / 'approvals.jsonl'
    out = {}
    for raw in (p.read_text(encoding='utf-8').splitlines() if p.exists() else []):
        if raw.strip():
            x = json.loads(raw)
            out[x['item']] = x['decision']
    return out


def plan_source(run_id, source_id):
    p = runs.read_json(runs.folder(run_id) / 'plan.json')
    return next((s for n in p['needs'] for s in n['sources'] if s['source_id'] == source_id), None)


def gate(run_id, tool, source_id):
    """The plan's source, if the owner approved it and its mapping to this tool. Raises Refused otherwise."""
    s = plan_source(run_id, source_id)
    if s is None:
        raise Refused(f'{tool}: {source_id!r} is not a source in the plan for {run_id}')
    said = decisions(run_id)
    if said.get(source_id) != 'approve':
        raise Refused(f'{tool}: the owner has not approved source {source_id}')
    want = IMPORT_OF.get(tool, tool)
    m = s.get('mapping')
    if not m or m['tool'] != want:
        raise Refused(f'{tool}: the plan maps {source_id} to {m["tool"] if m else "no tool"}, not {want}')
    if said.get(f'{source_id}.mapping') != 'approve':
        raise Refused(f'{tool}: the owner has not approved the mapping for {source_id}')
    if tool in LOCK_OF:
        if lock_id(source_id, s['url']) != LOCK_OF[tool]:
            raise Refused(f'{tool}: source {source_id} is not the {LOCK_OF[tool]} snapshot')
        entry = next(e for e in sources.read_lock() if e['id'] == LOCK_OF[tool])
        if not same_endpoint(s['url'], entry['url']):
            raise Refused(f'{tool}: the approved URL {s["url"]} is not the locked URL {entry["url"]}')
    return s


def _has_taxonomy(c):
    return engine.q(c, 'MATCH (i:Ingredient {src: $s}) RETURN count(i) AS n', s=OFF)[0]['n'] > 0


def _fetch(run_id, tool, source_id):
    gate(run_id, tool, source_id)
    if client.is_dry():
        raise Refused(f'dry run: {source_id} is not fetched; its snapshot is committed in data/sources/')
    e = sources.fetch(LOCK_OF[tool])
    return {'source': source_id, 'file': e['file'], 'bytes': e['bytes'], 'sha256': e['sha256']}


def _import(c, run_id, tool, source_id, citations):
    gate(run_id, tool, source_id)
    lock = sources.verify()
    entry = next(e for e in lock if e['id'] == LOCK_OF[tool])
    if not engine.q(c, 'MATCH (s:Source {id: $s}) RETURN s.id AS id', s=entry['id']):
        sources.write_sources(c, [entry])
    nodes, rels = sources.PARSERS[entry['parser']](c, entry, lock)
    return {'source': source_id, 'lock': entry['id'], 'sha256': entry['sha256'], 'nodes': nodes, 'rels': rels,
            'citations': citations}


def fetch_off_taxonomy(run_id, source_id='off'):
    return _fetch(run_id, 'fetch_off_taxonomy', source_id)


def fetch_openfda_recalls(run_id, source_id='openfda-food-enforcement'):
    return _fetch(run_id, 'fetch_openfda_recalls', source_id)


def import_off_taxonomy(c, run_id, source_id='off'):
    return _import(c, run_id, 'import_off_taxonomy', source_id,
                   ['Ingredient.src', 'Ingredient.line', 'IS_A.src', 'IS_A.line', 'CARRIES.src', 'CARRIES.line'])


def import_openfda_recalls(c, run_id, source_id='openfda-food-enforcement'):
    """Needs the taxonomy in the store first: LISTS edges point at its Ingredient nodes."""
    gate(run_id, 'import_openfda_recalls', source_id)
    if not _has_taxonomy(c):
        raise Refused('import_openfda_recalls: run import_off_taxonomy first; LISTS edges point at its ingredients')
    return _import(c, run_id, 'import_openfda_recalls', source_id,
                   ['(:Recall)-[:CITED_IN {record}]->(:Source)', 'LISTS.token', 'LISTS.pos', 'UNDECLARED.text'])


def load_products(c, run_id, source_id='off-products'):
    """The demo brand's products from data/demo/*.json, each recipe linked to taxonomy ingredients."""
    gate(run_id, 'load_products', source_id)
    if not _has_taxonomy(c):
        raise Refused('load_products: run import_off_taxonomy first; recipes point at its ingredients')
    files = sorted(glob.glob(os.path.join(runs.ROOT, 'data', 'demo', '*.json')))
    for f in files:
        engine.add_product(c, runs.read_json(f))
    return {'source': source_id, 'products': len(files),
            'citations': [os.path.relpath(f, runs.ROOT) for f in files]}


def check(run_id):
    from . import steps  # the check step, as a tool
    return steps.check(run_id)


IMPORTS = {'import_off_taxonomy': import_off_taxonomy, 'import_openfda_recalls': import_openfda_recalls,
           'load_products': load_products}
TOOLS = {'fetch_off_taxonomy': fetch_off_taxonomy, 'fetch_openfda_recalls': fetch_openfda_recalls, **IMPORTS,
         'check': check}
