"""Export the structure-only training slice from anatomy captures (prior work, not in this repo).

Reads every capture JSON in $WHYFORM_CAPTURES (one page each: homepage, pricing, product, ...) and writes
data/sections/slice.json: page id, page type, industry, region; each section's order, pattern id and canonical
technique ids, plus its breakdown: box on the 1440-wide page, density, role, layout id, confidence, component types
with counts and image roles with counts. Copy, headlines, labels and images are never read into the output. A provisional
section type (prov-*) is stored without its prefix, so ids stay stable, and is listed in `candidates` (pattern id ->
prov- id) so it is never shown as canonical; provisional component types go to `component_candidates` the same way.
Evidence and coverage files are skipped. A page already in slice.json that has no capture file in the folder is kept as
it is (no breakdown), in its old place, so a partial capture folder never drops pages. A section already in slice.json
keeps its pattern and technique ids; the run only merges the breakdown into it by section id.
"""
import glob, json, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.environ.get('WHYFORM_CAPTURES')
ROLE_TO_SERVES = 'data/sections/slice.json'


def coarse(s):  # same section typing as the capture pipeline's v12 loader
    t = (s.get('section_type') or 'unknown').replace('prov-', '')
    if t == 'content-section':
        if s.get('role'):
            return 'content:' + s['role'].split('-')[0]
        if sum(i.get('count', 1) for i in s.get('images') or []) >= 3:
            return 'content:media'
        return 'content'
    return t


def breakdown(s, comp_cands):
    """The section's structure only: no copy, no label text."""
    out = {}
    b = s.get('bbox') or {}
    if b.get('w') and b.get('h'):
        out['bbox'] = [b.get('x', 0), b.get('y', 0), b['w'], b['h']]
    for k, src in (('density', 'density'), ('role', 'role'), ('layout', 'layout_id'), ('confidence', 'confidence')):
        if s.get(src) is not None:
            out[k] = s[src]
    comps = {}
    for c in s.get('components') or []:
        t = c['type'].replace('prov-component-', '')
        if t != c['type']:
            comp_cands[t] = c['type']
        x = comps.setdefault(t, {'type': t, 'count': 0})
        x['count'] += c.get('count') or 1
        if c.get('variant'):
            x['variant'] = c['variant']
    imgs = {}
    for i in s.get('images') or []:
        imgs[i['role']] = imgs.get(i['role'], 0) + (i.get('count') or 1)
    out['components'] = list(comps.values())
    out['images'] = [{'role': r, 'count': n} for r, n in imgs.items()]
    return out


def main():
    if not SRC or not os.path.isdir(SRC):
        sys.exit('set WHYFORM_CAPTURES to the folder of anatomy capture JSON files')
    old = json.load(open(os.path.join(ROOT, ROLE_TO_SERVES), encoding='utf-8'))
    sites, sections, cands, comp_cands = [], [], {}, {}
    for f in sorted(glob.glob(os.path.join(SRC, '*.json'))):
        if os.path.basename(f) in ('evidence.json', 'coverage.json'):
            continue
        try:
            d = json.load(open(f, encoding='utf-8'))
        except Exception:
            continue
        secs = sorted(d.get('sections') or [], key=lambda x: x.get('order', 0))
        if not secs:
            continue
        pid = d.get('site_id') or os.path.basename(f)[:-5]
        if any(s['id'] == pid for s in sites):
            pid = os.path.basename(f)[:-5]
        sites.append({'id': pid, 'industry': d.get('industry') or 'unknown', 'region': d.get('region') or 'global',
                      'page_type': d.get('page_type') or 'homepage'})
        for k, s in enumerate(secs):
            if (s.get('section_type') or '').startswith('prov-'):
                cands[coarse(s)] = s['section_type']
            sections.append({'id': f'{pid}:{k}', 'site': pid, 'ord': k, 'pattern': coarse(s),
                             'techniques': sorted(set(s.get('style_ids') or [])), **breakdown(s, comp_cands)})
    # pages with no capture file here keep their old rows; old rows keep their order, so graph ids do not move
    new_s, new_x = {s['id']: s for s in sites}, {x['id']: x for x in sections}
    kept = [s['id'] for s in old['sites'] if s['id'] not in new_s]
    old_s, old_x = [s['id'] for s in old['sites']], [x['id'] for x in old['sections']]
    sites = [new_s.pop(s['id'], s) for s in old['sites']] + [s for s in sites if s['id'] not in old_s]
    # a section already in slice.json keeps its pattern and techniques (the design model was fit to them): only the
    # breakdown is merged in. 12 sections are typed differently in today's capture folder than in the committed slice.
    base = ('id', 'site', 'ord', 'pattern', 'techniques')
    merged = lambda x: {**new_x.pop(x['id']), **{k: x[k] for k in base}} if x['id'] in new_x else x
    cands = {**cands, **old['candidates']} if old['sections'] else cands
    sections = ([merged(x) for x in old['sections'] if x['site'] in kept or x['id'] in new_x]
                + [x for x in sections if x['id'] not in old_x])
    note = old['note'].replace('115 public homepages', f'{len(sites)} public pages (homepages, pricing, product and more)')
    if 'breakdown' not in note:
        note += (' Sections with a capture file also carry a breakdown: box, density, role, layout id, component types'
                 ' and image roles with counts. No label text.')
    out = {'note': note,
           'sites': sites, 'sections': sections, 'pattern_serves_role': old['pattern_serves_role'],
           'candidates': dict(sorted(cands.items())), 'component_candidates': dict(sorted(comp_cands.items()))}
    json.dump(out, open(os.path.join(ROOT, ROLE_TO_SERVES), 'w', encoding='utf-8', newline='\n'), indent=0)
    print(f'{len(sites)} pages, {len(sections)} sections, {sum(1 for s in sections if s["techniques"])} with techniques, '
          f'{sum(1 for s in sections if "components" in s)} with a breakdown, {len(kept)} pages kept without a capture file')


if __name__ == '__main__':
    main()
