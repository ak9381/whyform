"""Export the structure-only training slice from anatomy captures (prior work, not in this repo).

Reads every capture JSON in $WHYFORM_CAPTURES (one page each: homepage, pricing, product, ...) and writes
data/sections/slice.json: page id, page type, industry, region; each section's order, pattern id and canonical
technique ids. Copy, headlines and images are never read into the output. A provisional section type (prov-*) is stored
without its prefix, so ids stay stable, and is listed in `candidates` (pattern id -> prov- id) so it is never shown as
canonical.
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


def main():
    if not SRC or not os.path.isdir(SRC):
        sys.exit('set WHYFORM_CAPTURES to the folder of anatomy capture JSON files')
    old = json.load(open(os.path.join(ROOT, ROLE_TO_SERVES)))
    sites, sections, cands = [], [], {}
    for f in sorted(glob.glob(os.path.join(SRC, '*.json'))):
        try:
            d = json.load(open(f))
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
                             'techniques': sorted(set(s.get('style_ids') or []))})
    out = {'note': old['note'].replace('115 public homepages', f'{len(sites)} public pages (homepages, pricing, product and more)'),
           'sites': sites, 'sections': sections, 'pattern_serves_role': old['pattern_serves_role'],
           'candidates': dict(sorted(cands.items()))}
    json.dump(out, open(os.path.join(ROOT, ROLE_TO_SERVES), 'w'), indent=0)
    print(f'{len(sites)} pages, {len(sections)} sections, {sum(1 for s in sections if s["techniques"])} with techniques')


if __name__ == '__main__':
    main()
