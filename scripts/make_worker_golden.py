"""Replies of the local MCP server (whyform/mcp.py) to ten fixed calls, for the hosted Worker's parity test.

Run: python scripts/make_worker_golden.py  (writes tests/golden/worker_mcp.json from whyform.rl)
Reads of a product come before its edit: the local server keeps edits, the hosted one undoes them.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ.pop('WHYFORM_WRITE', None)  # always a temp copy of the store
from whyform import mcp  # noqa: E402

CALLS = [
    ['grow', {'product': 'daybreak-bar'}],
    ['why', {'product': 'daybreak-bar', 'claim': 'faq.allergens'}],
    ['why', {'product': 'daybreak-bar-us', 'claim': 'trust.sources'}],
    ['cypher', {'query': 'MATCH (:Ingredient {id: $i})-[:IS_A]->(p) RETURN p.id AS id', 'params': {'i': 'en:ghee'}}],
    ['cypher', {'query': 'MATCH (cl:Claim)-[:USES]->(f:Fact) WHERE cl.product = "daybreak-bar" RETURN cl.key AS k, count(f) AS n ORDER BY k'}],
    ['change_recipe', {'product': 'daybreak-bar', 'action': 'swap', 'ingredient': 'en:coconut-oil', 'with': 'en:ghee'}],
    ['why', {'product': 'daybreak-bar', 'claim': 'faq.allergens'}],
    ['grow', {'product': 'daybreak-bar-us'}],
    ['edit_fact', {'product': 'daybreak-bar-us', 'fact': 'mrp', 'value': 10}],
    ['why', {'product': 'daybreak-bar-us', 'claim': 'hero.price'}],
]


def main():
    server = mcp.Server(mcp.open_store())
    out = []
    for i, (name, args) in enumerate(CALLS, 1):
        res = server.handle({'jsonrpc': '2.0', 'id': i, 'method': 'tools/call', 'params': {'name': name, 'arguments': args}})['result']
        assert not res['isError'], res
        out.append({'name': name, 'arguments': args, 'reply': json.loads(res['content'][0]['text'])})
    tools = server.handle({'jsonrpc': '2.0', 'id': 0, 'method': 'tools/list'})['result']['tools']
    path = os.path.join(ROOT, 'tests', 'golden', 'worker_mcp.json')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump({'calls': out, 'tools': tools}, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print(f'{len(out)} calls -> {os.path.relpath(path, ROOT)}')


if __name__ == '__main__':
    main()
