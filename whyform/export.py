"""Export a Relate store to JSON for the browser engine (docs/js/engine.js).

  python -m whyform.export [store] [out]     defaults: whyform.rl -> docs/data/graph.json

Format: {"nodes": [[labels, props], ...], "rels": [[type, from_key, to_key, props], ...]}
Recall nodes without a printed list (has_list false) and their edges stay in the store only (size guard).
A node key is "<first label>|<id property>". Both lists are in internal id order, so a reload
creates nodes and relationships in the same order and queries return rows in the same order.
"""
import json, os, sys
import relate
from .engine import q

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def export(c):
    nodes = q(c, 'MATCH (n) RETURN id(n) AS i, labels(n) AS l, properties(n) AS p ORDER BY i')
    rels = q(c, 'MATCH (a)-[r]->(b) RETURN id(r) AS i, type(r) AS t, labels(a)[0] AS la, a.id AS a, '
                'labels(b)[0] AS lb, b.id AS b, properties(r) AS p ORDER BY i')
    # size guard: the browser gets only recalls with a printed list; the store keeps every recall for the Python evals
    skip = {n['p']['id'] for n in nodes if n['l'] == ['Recall'] and not n['p'].get('has_list')}
    nodes = [n for n in nodes if not (n['l'] == ['Recall'] and n['p']['id'] in skip)]
    rels = [r for r in rels if not (r['la'] == 'Recall' and r['a'] in skip)]
    # points (Embedding.loc) are dropped: JSON has no point type, and the browser rebuilds them from x, y
    return {'nodes': [[n['l'], {k: v for k, v in n['p'].items() if k != 'loc'}] for n in nodes],
            'rels': [[r['t'], f"{r['la']}|{r['a']}", f"{r['lb']}|{r['b']}", r['p']] for r in rels]}


def write(c, out):
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(export(c), fh, ensure_ascii=False, separators=(',', ':'))


def main(argv):
    store = argv[0] if argv else os.environ.get('WHYFORM_RL', os.path.join(ROOT, 'whyform.rl'))
    out = argv[1] if len(argv) > 1 else os.path.join(ROOT, 'docs', 'data', 'graph.json')
    write(relate.connect(store, read_only=True).cursor(), out)
    print(f'wrote {out}: {os.path.getsize(out):,} bytes')


if __name__ == '__main__':
    main(sys.argv[1:])
