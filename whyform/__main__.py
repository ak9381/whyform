"""Whyform CLI.

  python -m whyform build                          rebuild whyform.rl (needs data/off/ingredients.txt: scripts/fetch_off.sh)
  python -m whyform show daybreak-bar-us           print every line on every surface
  python -m whyform plan daybreak-bar-us allergy-parent   page sections in the order this reader needs them
  python -m whyform design daybreak-bar-us student '{"density":0.9,"signal":0.8}'   the section patterns this taste retrieves
  python -m whyform edit daybreak-bar-us mrp=36       change a pricing fact
  (show, plan and edit work on a temporary copy of whyform.rl; set WHYFORM_RL to edit a store in place)
  python -m whyform edit daybreak-bar-us +en:milk-solids@"chocolate chips"   add an ingredient (to a part)
  python -m whyform edit daybreak-bar-us en:date=>en:honey                  swap an ingredient
"""
import glob, json, os, shutil, sys
from . import engine

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STORE = os.environ.get('WHYFORM_RL', os.path.join(ROOT, 'whyform.rl'))


def parse_change(arg):
    part = None
    if '@' in arg:
        arg, part = arg.split('@', 1)
    if '=>' in arg:
        old, new = arg.split('=>', 1)
        ch = {'swap': old, 'with': new}
    elif arg.startswith('+'):
        ch = {'add': arg[1:]}
    elif arg.startswith('-'):
        ch = {'remove': arg[1:]}
    elif '=' in arg:
        k, v = arg.split('=', 1)
        ch = {'fact': k, 'value': json.loads(v)}
    else:
        raise SystemExit(f'cannot read change {arg!r}; see python -m whyform --help')
    if part:
        ch['part'] = part
    return ch


def main(argv):
    if not argv or argv[0] in ('-h', '--help'):
        print(__doc__)
        return
    cmd = argv[0]
    if cmd == 'build':
        off = os.path.join(ROOT, 'data', 'off', 'ingredients.txt')
        if not os.path.exists(off):
            raise SystemExit('missing data/off/ingredients.txt: run scripts/fetch_off.sh first')
        if os.path.exists(STORE):
            (shutil.rmtree if os.path.isdir(STORE) else os.remove)(STORE)
        c = engine.connect(STORE)
        n, e = engine.load_taxonomy(c, off)
        engine.load_viewers(c, os.path.join(ROOT, 'data', 'packs', 'viewers.json'))
        engine.load_taste(c, os.path.join(ROOT, 'data', 'packs', 'taste.json'))
        engine.load_sections(c, os.path.join(ROOT, 'data', 'sections', 'slice.json'), os.path.join(ROOT, 'data', 'packs', 'slots.json'))
        for f in sorted(glob.glob(os.path.join(ROOT, 'data', 'demo', '*.json'))):
            engine.add_product(c, json.load(open(f)))
        print(f'built {STORE}: {n} ingredients, {e} IS_A edges, demo products from data/demo/')
        return
    store = STORE
    if 'WHYFORM_RL' not in os.environ:  # Relate rewrites the file on open; keep the committed store clean
        import tempfile
        store = os.path.join(tempfile.mkdtemp(prefix='whyform-'), 'whyform.rl')
        (shutil.copytree if os.path.isdir(STORE) else shutil.copy)(STORE, store)
    c = engine.connect(store)
    products = [r['id'] for r in engine.q(c, 'MATCH (p:Product) WHERE p.rival IS NULL RETURN p.id AS id ORDER BY id')]
    if len(argv) > 1 and argv[1] not in products:
        raise SystemExit(f"Unknown product {argv[1]}. Products: {', '.join(products)}")
    if cmd == 'show':
        for k, v in sorted(engine.lines(c, argv[1]).items()):
            print(f'{k:16} {v}')
    elif cmd == 'plan':
        for sec in engine.page_plan(c, argv[1], argv[2]):
            print(f"\n{sec['question']}  [{sec['concern']}, role {sec['role']}, weight {sec['weight']}]\n  why first: {sec['why']}")
            for k, v in sec['lines'].items():
                print(f'  {k:16} {v}')
    elif cmd == 'design':
        taste = {**{d: 0.5 for d in ('voice', 'density', 'colour', 'copy', 'texture', 'signal')}, **(json.loads(argv[3]) if len(argv) > 3 else {})}
        for slot, d in engine.design(c, argv[1], argv[2], taste).items():
            drv = f"driver: {d['driver']} -> {d['driver_technique']}, " if d['driver'] else ''
            print(f"{slot:9} {d['pattern']:16} from {d['sections']} real sections, e.g. {', '.join(d['example_sites'][:3])}"
                  f"  ({drv}runner-up {d['runner_up']})")
        print('\nSites named here are sources of page structure only. No copy or images are used, and there is no affiliation.')
    elif cmd == 'edit':
        res = engine.edit(c, argv[1], parse_change(argv[2]))
        print('facts changed:', ', '.join(res['changed_facts']) or 'none')
        for l in res['lines']:
            flag = '  (was approved: needs re-approval)' if l['was_approved'] else ''
            print(f"\n{l['claim']}{flag}\n  - {l['before']}\n  + {l['after']}\n  why: {' -> '.join(l['path'])}")
        print('\napproved lines left as they were:', ', '.join(res['untouched_approved']) or 'none')
    else:
        raise SystemExit(f'unknown command {cmd!r}')


if __name__ == '__main__':
    main(sys.argv[1:])
