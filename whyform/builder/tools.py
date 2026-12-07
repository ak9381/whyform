"""The builder's import tools (data/domains/tools.json): thin wrappers over whyform.sources. Fixed code, no model, no key.

fetch_* tools are the only ones that use the network, once, to refresh a committed snapshot and its lock entry.
import_* tools verify the locked sha256 first and read only the committed snapshot."""
from . import client
from .. import engine, sources

OFF, FDA = 'off', 'openfda-food-enforcement'


def _fetch(source_id):
    if client.is_dry():
        raise ValueError(f'dry run: {source_id} is not fetched; its snapshot is committed in data/sources/')
    e = sources.fetch(source_id)
    return {'source': source_id, 'file': e['file'], 'bytes': e['bytes'], 'sha256': e['sha256']}


def _import(c, source_id, citations):
    lock = sources.verify()
    entry = next(e for e in lock if e['id'] == source_id)
    if not engine.q(c, 'MATCH (s:Source {id: $s}) RETURN s.id AS id', s=source_id):
        sources.write_sources(c, [entry])
    nodes, rels = sources.PARSERS[entry['parser']](c, entry, lock)
    return {'source': source_id, 'sha256': entry['sha256'], 'nodes': nodes, 'rels': rels, 'citations': citations}


def fetch_off_taxonomy():
    return _fetch(OFF)


def fetch_openfda_recalls():
    return _fetch(FDA)


def import_off_taxonomy(c):
    return _import(c, OFF, ['Ingredient.src', 'Ingredient.line', 'IS_A.src', 'IS_A.line', 'CARRIES.src', 'CARRIES.line'])


def import_openfda_recalls(c):
    """Needs the taxonomy in the store first: LISTS edges point at its Ingredient nodes."""
    return _import(c, FDA, ['(:Recall)-[:CITED_IN {record}]->(:Source)', 'LISTS.token', 'LISTS.pos', 'UNDECLARED.text'])


TOOLS = {'fetch_off_taxonomy': fetch_off_taxonomy, 'import_off_taxonomy': import_off_taxonomy,
         'fetch_openfda_recalls': fetch_openfda_recalls, 'import_openfda_recalls': import_openfda_recalls}
