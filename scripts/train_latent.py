"""Train Whyform's design model: a linear autoencoder (PCA, 2 components) over real marketing-page sections.

Each section is a row of 0/1 over the canonical technique ids it shows. data/sections/slice.json holds 1,876 sections
on 179 pages; the US model trains on 865 of them from 103 pages and the India model on 978 from 113.
Encode: latent = (row - mean) . W, decode: row' = mean + latent . W^T. W is found by power iteration with deflation,
so this needs only the standard library. Writes data/sections/latent.json and prints how much better the 2D model
reconstructs held-out sections than predicting the average section. Deterministic.
"""
import json, os, random, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SLICE = os.path.join(ROOT, 'data', 'sections', 'slice.json')
OUT = os.path.join(ROOT, 'data', 'sections', 'latent.json')


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def train(rows, k=2, iters=300, seed=7):
    n, d = len(rows), len(rows[0])
    mean = [sum(r[j] for r in rows) / n for j in range(d)]
    x = [[r[j] - mean[j] for j in range(d)] for r in rows]
    rng = random.Random(seed)
    comps, variances = [], []
    for _ in range(k):
        v = [rng.random() - 0.5 for _ in range(d)]
        for _ in range(iters):
            # v <- X^T X v, minus what earlier components already explain
            xv = [dot(r, v) for r in x]
            v = [sum(x[i][j] * xv[i] for i in range(n)) for j in range(d)]
            for c in comps:
                p = dot(v, c)
                v = [vj - p * cj for vj, cj in zip(v, c)]
            norm = dot(v, v) ** 0.5 or 1.0
            v = [vj / norm for vj in v]
        j = max(range(d), key=lambda j: abs(v[j]))
        if v[j] < 0:  # sign convention: the heaviest loading is positive
            v = [-vj for vj in v]
        comps.append(v)
        variances.append(sum(dot(r, v) ** 2 for r in x) / n)
    return mean, comps, variances


def encode(row, mean, comps):
    c = [rj - mj for rj, mj in zip(row, mean)]
    return [dot(c, w) for w in comps]


def decode(z, mean, comps):
    return [mean[j] + sum(z[i] * comps[i][j] for i in range(len(comps))) for j in range(len(mean))]


def sq_err(a, b):
    return sum((x - y) ** 2 for x, y in zip(a, b))


MARKETS = {  # which homepages each market's model learns from
    'us': {'regions': ['us', 'global'], 'label': 'US and global English-language homepages (India and EU excluded)'},
    'in': {'regions': ['in', 'global'], 'label': 'India and global homepages (US and EU excluded)'},
}


MARKETING = {'homepage', 'pricing', 'product', 'listing', 'cart', 'about', 'careers', 'blog'}  # app screens are left out


def fit_market(sl, market):
    spec = MARKETS[market]
    region = {s['id']: s['region'] for s in sl['sites'] if s.get('page_type', 'homepage') in MARKETING}
    techs = sorted({t for s in sl['sections'] for t in s['techniques']})
    secs = [s for s in sl['sections'] if s['techniques'] and region.get(s['site']) in spec['regions']]
    sites = {s['site'] for s in secs}
    rows = [[1.0 if t in s['techniques'] else 0.0 for t in techs] for s in secs]
    # held-out check: train on 80%, measure reconstruction on 20% against "predict the mean section"
    order = list(range(len(rows)))
    random.Random(13).shuffle(order)
    cut = int(len(order) * 0.8)
    tr, te = [rows[i] for i in order[:cut]], [rows[i] for i in order[cut:]]
    m_tr, c_tr, _ = train(tr)
    err_model = sum(sq_err(r, decode(encode(r, m_tr, c_tr), m_tr, c_tr)) for r in te) / len(te)
    err_mean = sum(sq_err(r, m_tr) for r in te) / len(te)
    # final model on every section
    mean, comps, var = train(rows)
    total = sum(sum((r[j] - mean[j]) ** 2 for j in range(len(techs))) for r in rows) / len(rows)
    coords = {s['id']: [round(v, 4) for v in encode(r, mean, comps)] for s, r in zip(secs, rows)}
    axes = []
    for w in comps:
        ranked = sorted(zip(techs, w), key=lambda x: x[1])
        axes.append({'low': [t for t, _ in ranked[:3]], 'high': [t for t, _ in ranked[::-1][:3]]})
    model = {
        'model': f'whyform-latent-{market}', 'market': market, 'kind': 'linear autoencoder (PCA, 2 components), power iteration',
        'trained_on': f'{len(rows)} sections from {len(sites)} {spec["label"].replace("homepages", "marketing pages")}',
        'techniques': techs, 'mean': [round(v, 5) for v in mean], 'components': [[round(v, 5) for v in w] for w in comps],
        'explained_variance': [round(v / total, 4) for v in var], 'axes': axes,
        'heldout': {'sections': len(te), 'sq_error_model': round(err_model, 4), 'sq_error_mean_section': round(err_mean, 4),
                    'error_reduction': round(1 - err_model / err_mean, 4)},
        'coords': coords,
    }
    print(f"[{market}] trained on {len(rows)} sections from {len(sites)} sites x {len(techs)} techniques; explained variance {model['explained_variance']}")
    print(f"[{market}] held-out reconstruction error: model {err_model:.3f} vs mean-section {err_mean:.3f} ({model['heldout']['error_reduction']:.0%} lower)")
    for i, a in enumerate(axes):
        print(f"[{market}] axis {i}: {', '.join(a['low'])}  <->  {', '.join(a['high'])}")
    return model


def main():
    with open(SLICE, encoding='utf-8') as fh:
        sl = json.load(fh)
    out = {'models': {m: fit_market(sl, m) for m in MARKETS}}
    with open(OUT, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(out, fh)
    for copy in ('docs/data/latent.json', 'hf/latent.json'):  # the page's copy and the model repo's copy stay byte-identical
        shutil.copyfile(OUT, os.path.join(ROOT, *copy.split('/')))


if __name__ == '__main__':
    main()
