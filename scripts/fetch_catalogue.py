"""Fetch about 1,000 Open Food Facts bars into data/catalogue/bars.json (ODbL 1.0 / DbCL 1.0, see NOTICE).

  python scripts/fetch_catalogue.py              public search API, 7 s between requests, at most 30 pages
  python scripts/fetch_catalogue.py --more 15    add energy and protein bars to bars.json, at most 15 more pages
  python scripts/fetch_catalogue.py --synthetic  1,000 seeded recipes from eval/run_eval.py POOL, labelled synthetic
"""
import datetime, json, os, random, re, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from whyform.catalogue import keep, ROOT, BARS
from whyform.off import parse

# world.openfoodfacts.org/api/v2/search now answers 'Page accessible to users with an Open Food Facts account' (7 Dec 2026),
# so this uses the public Search-a-licious API. It names allergens_tags 'allergens' and has no ingredients_original_tags,
# so that field is rebuilt from the parsed 'ingredients' tree (every id at every level, no taxonomy parents added).
API = ('https://search.openfoodfacts.org/search?q=categories:%22en:{cat}%22'
       '&fields=code,product_name,ingredients,ingredients_tags,allergens&page_size=100&page={page}')
CATS = ['cereal-bars', 'energy-bars', 'protein-bars']
UA = 'whyform-hackathon/1.0 (+https://github.com/ak9381/whyform)'
WANT, MAX_PAGES = 1000, 30


def get(url):
    for attempt in range(4):  # one try plus 3 retries
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': UA}), timeout=60) as r:
                return json.load(r)
        except Exception as e:
            print(f'  attempt {attempt + 1} failed: {e}', file=sys.stderr)
            time.sleep(7 * (attempt + 1))
    raise SystemExit('fetch failed; rerun with --synthetic')


def flat(ings):
    return [x for i in ings or [] for x in [i.get('id')] + flat(i.get('ingredients')) if x]


def norm(hit):
    """A Search-a-licious hit in the field names keep() reads."""
    out = {'code': hit.get('code'), 'product_name': hit.get('product_name'), 'ingredients_tags': hit.get('ingredients_tags'),
           'allergens_tags': hit.get('allergens')}
    if hit.get('ingredients'):
        out['ingredients_original_tags'] = flat(hit['ingredients'])
    return out


def fetch(known, cats=CATS, budget=MAX_PAGES, prior=()):
    raw, urls, pages = {}, [], 0
    have = {p['code'] for p in prior}
    for cat in cats:
        page = 1
        while pages < budget and len(have | {p['code'] for p in keep(list(raw.values()), known)}) < WANT:
            if pages:
                time.sleep(7)
            url = API.format(cat=cat, page=page)
            urls.append(url)
            got = [norm(p) for p in get(url).get('hits') or []]
            pages += 1
            for p in got:
                raw.setdefault(str(p.get('code') or ''), p)
            print(f'{cat} page {page}: {len(got)} products, {len(raw)} raw so far', file=sys.stderr)
            if len(got) < 100:
                break
            page += 1
    return list(raw.values()), urls


def synthetic():
    from eval.run_eval import POOL
    r = random.Random(13)
    return [{'code': f'synthetic-{n:04d}', 'product_name': f'Synthetic bar {n}',
             'ingredients_original_tags': r.sample(POOL, r.randint(6, 14))} for n in range(WANT)], []


def main(argv):
    known = set(parse(os.path.join(ROOT, 'data', 'sources', 'off-ingredients', 'ingredients.txt')))
    syn = '--synthetic' in argv
    old = {'raw': 0, 'ids_listed': 0, 'ids_kept': 0, 'urls': [], 'products': []}
    if '--more' in argv:  # extend the real fetch already on disk with the categories it did not reach
        with open(BARS, encoding='utf-8') as fh:
            old = json.load(fh)
        raw, urls = fetch(known, CATS[1:], int(argv[argv.index('--more') + 1]), old['products'])
        raw = [p for p in raw if str(p.get('code')) not in {q['code'] for q in old['products']}]
    else:
        raw, urls = synthetic() if syn else fetch(known)
    kept = keep(raw, known)
    kept = sorted({p['code']: p for p in old['products'] + kept}.values(), key=lambda p: p['code'])[:WANT]
    urls = old['urls'] + urls
    today = datetime.date.today().isoformat()
    if syn:
        for p in kept:
            p['src'] = 'synthetic'
    tags = lambda p: p.get('ingredients_original_tags') or p.get('ingredients_tags') or []
    out = {'source': 'synthetic recipes from real Open Food Facts ingredient ids' if syn else
           'Open Food Facts Search-a-licious API, categories ' + ', '.join(dict.fromkeys(re.search(r'en:([a-z-]+)', u).group(1) for u in urls)),
           'license': 'ODbL 1.0 (database), DbCL 1.0 (contents)', 'fetched': old.get('fetched', today),
           'urls': urls, 'synthetic': syn, 'raw': old['raw'] + len(raw), 'n': len(kept),
           'ids_listed': old['ids_listed'] + sum(len(set(tags(p))) for p in raw),
           'ids_kept': old['ids_kept'] + sum(len(set(tags(p)) & known) for p in raw),
           'products': kept}
    if '--more' in argv:
        out['fetched_more'] = today
    os.makedirs(os.path.dirname(BARS), exist_ok=True)
    with open(BARS, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(out, fh, separators=(',', ':'), ensure_ascii=False)
    print(f"wrote {BARS}: {out['n']} kept of {out['raw']} raw, ids kept {out['ids_kept']}/{out['ids_listed']}"
          + (' (SYNTHETIC)' if syn else ''))


if __name__ == '__main__':
    main(sys.argv[1:])
