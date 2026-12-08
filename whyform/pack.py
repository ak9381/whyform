"""The claim pack: every line a domain writes, the facts it uses, the concerns it answers and how it renders.

  render "code"                    an existing render in whyform/claims.py and docs/js/claims.js
  render {"template", "when"}      a declarative line: {fact} slots and one fact that must be true (claims.fill)

check() applies the four binding rules of eval/PREREG-builder.md H2 and returns plain-language failures.
"""
import json, os, re
from .claims import CLAIMS, SLOT

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOOD = os.path.join(ROOT, 'data', 'packs', 'food.claims.json')
JS = os.path.join(ROOT, 'docs', 'js', 'claims.js')


def load(path=FOOD):
    with open(path, encoding='utf-8') as fh:
        return json.load(fh)


def js_claims(path=JS):
    """id -> uses in the browser engine. Each CLAIMS entry there starts a line: "  'id': ['surface', ['fact', ...],"."""
    with open(path, encoding='utf-8') as fh:
        text = fh.read()
    return {m[1]: re.findall(r"'([a-z_]+)'", m[2]) for m in re.finditer(r"^  '([a-z.]+)': \['[a-z]+', \[([^\]]*)\]", text, re.M)}


def check(pack, c, js=None):
    """[] when the pack binds to this store and both engines; else one plain sentence per failure, led by its rule."""
    from .engine import q
    js = js_claims() if js is None else js
    facts = {r['p']: set(r['ks']) for r in q(c, 'MATCH (p:Product) WHERE p.rival IS NULL OPTIONAL MATCH (f:Fact {product: p.id}) '
                                                'RETURN p.id AS p, collect(f.key) AS ks')}
    concerns = {r['id'] for r in q(c, 'MATCH (k:Concern) RETURN k.id AS id')}
    py = {k: v[1] for k, v in CLAIMS.items()}
    out, seen = [], set()
    for cl in pack['claims']:
        cid, uses, how = cl['id'], cl['uses'], cl['render']
        if cid in seen:
            out.append(f'{cid}: the pack lists this line twice.')
        seen.add(cid)
        out += [f'rule 1: {cid} uses "{u}", but {p} has no such fact.' for p, ks in sorted(facts.items()) for u in uses if u not in ks]
        out += [f'rule 2: {cid} answers "{a}", which is not a concern.' for a in cl['answers'] if a not in concerns]
        if how == 'code':
            for name, table in (('Python', py), ('browser', js)):
                if cid not in table:
                    out.append(f'rule 3: {cid} renders in code, but the {name} engine has no render for it.')
                elif table[cid] != uses:
                    out.append(f'rule 3: the {name} engine says {cid} uses {table[cid]}, the pack says {uses}.')
        elif isinstance(how, dict) and set(how) == {'template', 'when'}:
            out += [f'rule 4: {cid} names "{s}", which is not one of its facts.' for s in SLOT.findall(how['template']) + [how['when']]
                    if s not in uses]
            if re.search(r'[{}<>]', SLOT.sub('', how['template'])):  # no expressions, no code, no HTML
                out.append(f'rule 4: {cid} may hold only words and {{fact}} slots.')
        else:
            out.append(f'{cid}: render must be "code" or a template with "when".')
    out += [f'{cid}: renders in code but is not in the pack.' for cid in CLAIMS if cid not in seen]
    return out


if __name__ == '__main__':  # python -m whyform.pack: check the food pack against a copy of whyform.rl
    import shutil, sys, tempfile
    from .engine import connect
    with tempfile.TemporaryDirectory() as d:
        shutil.copy(os.path.join(ROOT, 'whyform.rl'), os.path.join(d, 'w.rl'))
        fails = check(load(), connect(os.path.join(d, 'w.rl')))
    print('\n'.join(fails) or f"pack ok: {len(load()['claims'])} lines")
    sys.exit(1 if fails else 0)
