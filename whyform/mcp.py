"""Whyform as an MCP server: python -m whyform.mcp (stdio, one JSON-RPC 2.0 message per line).

Store: $WHYFORM_RL, else whyform.rl at the repo root. Relate rewrites the file even when you only read it,
so the server works on a temp copy unless WHYFORM_WRITE=1.
"""
import atexit, json, os, re, shutil, sys, tempfile
import relate
from . import engine, pack

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PROTOCOL = '2025-06-18'
WRITES = re.compile(r'\b(CREATE|INSERT|MERGE|SET|DELETE|REMOVE|DROP|LOAD|CALL|FOREACH)\b', re.IGNORECASE)
TEXT = re.compile(r"'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"|`[^`]*`|//[^\n]*|/\*.*?\*/", re.DOTALL)  # strings, names, comments

_s = lambda **props: {'type': 'object', 'properties': props, 'required': list(props), 'additionalProperties': False}
STR = {'type': 'string'}
PRODUCT = {'type': 'string', 'description': 'product id, e.g. daybreak-bar'}
LINES = sorted(c['id'] for c in pack.load()['claims'])

TOOLS = [
    {'name': 'grow', 'description': 'Every line Whyform has written for a product, grouped by surface '
                                    '(page, ads, seo, schema, aeo, email). Shows approved wording where a person approved it.',
     'inputSchema': _s(product=PRODUCT)},
    {'name': 'plan_page', 'description': "The page sections in the order this viewer needs them (heaviest worry first), "
                                         "each with its concern, role, reason and lines. Viewers: allergy-parent, student, gift-buyer, ...",
     'inputSchema': _s(product=PRODUCT, viewer={'type': 'string', 'description': 'viewer id from data/packs/viewers.json'})},
    {'name': 'edit_fact', 'description': f'Change one base fact ({", ".join(engine.EDITABLE)}). Re-derives only the facts that '
                                         'depend on it and returns every line that changed, with the path that explains why.',
     'inputSchema': _s(product=PRODUCT, fact={'type': 'string', 'enum': engine.EDITABLE},
                       value={'type': ['number', 'string'], 'description': 'new value: a number, or text for name'})},
    {'name': 'change_recipe', 'description': 'Swap, add or remove an ingredient (an Open Food Facts id like en:ghee), at the top '
                                             'of the recipe or inside a part. Re-walks the taxonomy and returns the lines that changed, '
                                             'each with its IS_A path.',
     'inputSchema': {'type': 'object', 'additionalProperties': False, 'required': ['product', 'action', 'ingredient'],
                     'properties': {'product': PRODUCT, 'action': {'type': 'string', 'enum': ['swap', 'add', 'remove']},
                                    'ingredient': {'type': 'string', 'description': 'the ingredient to add or remove, or the one swapped out'},
                                    'with': {'type': 'string', 'description': 'swap only: the ingredient that comes in'},
                                    'part': {'type': 'string', 'description': 'a part name, e.g. "chocolate chips"; omit for the top level'}}}},
    {'name': 'why', 'description': 'Why a line reads the way it does: the path from the last change in this session that rewrote it, '
                                   'or else the facts it is built from.',
     'inputSchema': _s(product=PRODUCT, claim={'type': 'string', 'enum': LINES})},
    {'name': 'approve_line', 'description': 'A person approves a line, optionally in their own wording. It stays as written until '
                                            'a change makes it untrue.',
     'inputSchema': {'type': 'object', 'additionalProperties': False, 'required': ['product', 'claim'],
                     'properties': {'product': PRODUCT, 'claim': {'type': 'string', 'enum': LINES},
                                    'wording': {'type': 'string', 'description': 'optional custom wording'}}}},
    {'name': 'set_taste', 'description': "Set the client's taste leans, each 0..1 between two poles (voice, density, colour, copy, "
                                         "texture, signal). Returns the canonical technique id each one leans to.",
     'inputSchema': _s(product=PRODUCT, values={'type': 'object', 'additionalProperties': {'type': 'number', 'minimum': 0, 'maximum': 1}})},
    {'name': 'cypher', 'description': 'Run a read-only Cypher query on the Relate graph (Ingredient IS_A, Product/Part CONTAINS, '
                                      'Fact DERIVES_FROM, Claim USES, Viewer WORRIES Concern). Writes are refused.',
     'inputSchema': {'type': 'object', 'additionalProperties': False, 'required': ['query'],
                     'properties': {'query': STR, 'params': {'type': 'object'}}}},
]


class Server:
    def __init__(self, path):
        self.conn = relate.connect(path)
        self.c = self.conn.cursor()
        self.last = {}  # (product, claim) -> line from the last edit that rewrote it

    def _product(self, pid):
        if not engine.q(self.c, 'MATCH (p:Product {id: $p}) WHERE p.rival IS NULL RETURN p.id AS id', p=pid):
            raise ValueError(f'no product {pid!r}')
        return pid

    def _edit(self, pid, change):
        res = engine.edit(self.c, self._product(pid), change)
        for l in res['lines']:
            self.last[(pid, l['claim'])] = dict(l, change=change)
        return res

    def grow(self, product):
        out = {}
        for r in engine.q(self.c, 'MATCH (cl:Claim {product: $p}) RETURN cl.surface AS s, cl.key AS k, cl.shown AS shown, '
                                  'cl.approved AS a ORDER BY s, k', p=self._product(product)):
            out.setdefault(r['s'], {})[r['k']] = {'line': r['shown'], 'approved': r['a']}
        return out

    def plan_page(self, product, viewer):
        return engine.page_plan(self.c, self._product(product), viewer)

    def edit_fact(self, product, fact, value):
        return self._edit(product, {'fact': fact, 'value': value})

    def change_recipe(self, product, action, ingredient, part=None, **kw):
        if action not in ('swap', 'add', 'remove'):
            raise ValueError(f'action must be swap, add or remove, not {action!r}')
        change = {action: ingredient}
        if action == 'swap':
            if not kw.get('with'):
                raise ValueError('swap needs "with"')
            change['with'] = kw['with']
        if part:
            change['part'] = part
        try:
            return self._edit(product, change)
        except ValueError as e:
            if action == 'add' or ' is not in ' not in str(e):
                raise
            holder, label = (f'{product}/{part}', 'Part') if part else (product, 'Product')
            have = engine.q(self.c, f'MATCH (:{label} {{id: $h}})-[r:CONTAINS]->(i:Ingredient) RETURN i.id AS id '
                                    'ORDER BY coalesce(r.at, id(r))', h=holder)
            raise ValueError(f'{e}. Its ingredients: {", ".join(r["id"] for r in have)}') from None

    def why(self, product, claim):
        if (product, claim) in self.last:
            l = self.last[(product, claim)]
            return {'claim': claim, 'path': l['path'], 'change': l['change'], 'before': l['before'], 'after': l['after']}
        uses = engine.q(self.c, 'MATCH (cl:Claim {id: $c})-[:USES]->(f:Fact) OPTIONAL MATCH (f)-[:FROM_SOURCE]->(s:Source) '
                                'RETURN f.key AS fact, f.value AS value, collect(s.id) AS src ORDER BY fact',
                        c=f'{self._product(product)}:{claim}')
        return {'claim': claim, 'no_change_yet': True,  # a fact from a source: the path ends at that Source node
                'uses': [dict({'fact': u['fact'], 'value': json.loads(u['value'])}, **({'from_sources': sorted(u['src'])} if u['src'] else {}))
                         for u in uses]}

    def approve_line(self, product, claim, wording=None):
        return {'claim': claim, 'shown': engine.approve(self.c, self._product(product), claim, wording or None)}

    def set_taste(self, product, values):
        dims = {r['d'] for r in engine.q(self.c, 'MATCH (d:TasteDim) RETURN d.id AS d')}
        for d, v in values.items():
            if d not in dims:
                raise ValueError(f'unknown taste {d!r}; tastes: {", ".join(sorted(dims))}')
            if not isinstance(v, (int, float)) or isinstance(v, bool) or not 0 <= v <= 1:
                raise ValueError(f'taste {d} must be a number from 0 to 1, not {v!r}')
        return engine.save_taste(self.c, self._product(product), values)

    def cypher(self, query, params=None):
        bad = WRITES.search(TEXT.sub(' ', query))
        if bad:
            raise ValueError(f'read-only: {bad.group(1).upper()} is not allowed')
        self.conn.autocommit = False  # and whatever slips past the word check is rolled back
        try:
            return engine.q(self.c, query, **(params or {}))
        finally:
            self.conn.rollback()
            self.conn.autocommit = True

    def handle(self, msg):
        """One JSON-RPC message in, one response dict out (None for notifications)."""
        mid, method, params = msg.get('id'), msg.get('method'), msg.get('params') or {}
        if mid is None:
            return None  # notifications/initialized and friends need no answer
        if not isinstance(params, dict):
            return _error(mid, -32602, 'params must be an object')
        if method == 'initialize':
            result = {'protocolVersion': PROTOCOL, 'capabilities': {'tools': {}},
                      'serverInfo': {'name': 'whyform', 'version': '0.1.0'}}
        elif method == 'ping':
            result = {}
        elif method == 'tools/list':
            result = {'tools': TOOLS}
        elif method == 'tools/call':
            name, args = params.get('name'), params.get('arguments') or {}
            tool = next((t for t in TOOLS if t['name'] == name), None)
            if tool is None:
                return _error(mid, -32602, f'unknown tool {name!r}')
            bad = _bad_args(tool['inputSchema'], args)
            if bad:
                return _error(mid, -32602, f'{name}: {bad}')
            try:
                text, failed = json.dumps(getattr(self, name)(**args), ensure_ascii=False, default=str), False
            except Exception as e:  # a tool failure is a result the agent can read, not a protocol error
                text, failed = f'{type(e).__name__}: {e}', True
            result = {'content': [{'type': 'text', 'text': text}], 'isError': failed}
        else:
            return _error(mid, -32601, f'method not found: {method}')
        return {'jsonrpc': '2.0', 'id': mid, 'result': result}


def _bad_args(schema, args):
    """What is wrong with these arguments for this input schema, in plain words, or None."""
    if not isinstance(args, dict):
        return 'arguments must be an object'
    props = schema['properties']
    missing = [k for k in schema['required'] if k not in args]
    extra = [k for k in args if k not in props]
    if missing or extra:
        return '; '.join(x for x in (missing and f'missing {", ".join(missing)}', extra and f'unknown {", ".join(extra)}') if x)
    for k, v in args.items():
        p = props[k]
        if 'enum' in p and v not in p['enum']:
            return f'{k} must be one of {", ".join(map(str, p["enum"]))}, not {v!r}'
        if p.get('type') == 'string' and not isinstance(v, str):
            return f'{k} must be a string'
        if p.get('type') == 'object' and not isinstance(v, dict):
            return f'{k} must be an object'
    return None


def _error(mid, code, message):
    return {'jsonrpc': '2.0', 'id': mid, 'error': {'code': code, 'message': message}}


def open_store():
    path = os.environ.get('WHYFORM_RL', os.path.join(ROOT, 'whyform.rl'))
    if not os.path.exists(path):
        raise SystemExit(f'no store at {path}: run python -m whyform build')
    if os.environ.get('WHYFORM_WRITE') == '1':
        return path
    tmp = tempfile.mkdtemp(prefix='whyform-mcp-')
    atexit.register(shutil.rmtree, tmp, True)
    copy = os.path.join(tmp, 'whyform.rl')
    (shutil.copytree if os.path.isdir(path) else shutil.copy2)(path, copy)
    return copy


def main():
    server = Server(open_store())
    for line in sys.stdin:
        if not line.strip():
            continue
        try:
            msg = json.loads(line)
            out = server.handle(msg) if isinstance(msg, dict) else _error(None, -32600, 'invalid request')
        except json.JSONDecodeError as e:
            out = _error(None, -32700, f'parse error: {e}')
        except Exception as e:  # never die on one bad message
            out = _error(msg.get('id') if isinstance(msg, dict) else None, -32603, f'internal error: {type(e).__name__}: {e}')
        if out is not None:
            sys.stdout.write(json.dumps(out, ensure_ascii=False, default=str) + '\n')
            sys.stdout.flush()


if __name__ == '__main__':
    main()
