"""Preregistered FDA recall replay (eval/PREREG-recalls.md): on real FDA recall records that print their ingredients,
does the taxonomy walk derive the allergen FDA says was undeclared, and does a one-hop read?

  python eval/run_recalls.py     writes results/recalls.json, results/RECALLS.md and docs/data/recall.json

Offline and deterministic. Recall nodes, their LISTS edges (mapped tokens) and the taxonomy come from a copy of
whyform.rl. Recall nodes hold no FDA free text, so reason_for_recall and product_description are read from the
committed snapshot by recall number, after its sha256 is checked against data/sources.lock.json.
"""
import hashlib, json, os, re, sys
from collections import defaultdict

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.path.insert(0, os.path.join(ROOT, 'eval'))
from whyform import catalogue, engine, off, sources  # noqa: E402
from run_catalogue import Model, TAX_Q, nearest  # noqa: E402  the repo's own one hop and walk (PREREG section 5)

DATE = '2026-12-08'  # the date the replay was run; fixed so the output is byte-stable
SULPHITE = re.compile(r'sulfit|sulphit', re.I)  # section 4: any form
# Tree nuts (section 4): the specific nut words looked for in the reason. Chosen before the replay was first run.
NUTS = ('almond', 'almonds', 'cashew', 'cashews', 'pecan', 'pecans', 'walnut', 'walnuts', 'hazelnut', 'hazelnuts',
        'pistachio', 'pistachios', 'macadamia', 'macadamias', 'brazil nut', 'brazil nuts', 'pine nut', 'pine nuts',
        'coconut', 'coconuts')
# Firm, brand and address text inside FDA's reason text, replaced by [name] in published quotes. Read by hand from
# every quoted reason; tests/test_recalls_eval.py checks no recalling_firm value is left in published text.
NAMES = ('Savannah Bee Company', 'Aldi', 'Savory 6 Cut Crinkle Cut Wedge')
UPC = re.compile(r'\(UPC[^)]*\)')  # product codes in reason text, replaced by [code]
ALLERGENS = {  # key: (taxonomy value, guard words for row 4, words for the miss sub-row)
    'milk': ('en:milk', ('milk',), sources.MILK),
    'wheat': ('en:gluten', ('wheat',), ('wheat',)),
    'egg': ('en:eggs', ('egg', 'eggs'), ('egg', 'eggs')),
}
MISS = {'unmapped': 'a milk source token did not map', 'none': 'no token mapped to a milk source'}


def strip(text):
    """Lowercased text with the clarification (a) phrases removed."""
    text = text.lower()
    for phrase in sources.NOT_ALLERGEN:
        text = re.sub(rf'\b{phrase}\b', ' ', text)
    return text


def has_word(text, words):
    t = strip(text)
    return any(re.search(rf'\b{w}\b', t) for w in words)


def redact(reason):
    reason = UPC.sub('[code]', reason)
    for n in NAMES:
        reason = re.sub(rf'(?<!\w){re.escape(n)}(?!\w)', '[name]', reason, flags=re.I)
    return reason


def nice(i):
    return i.split(':', 1)[1].replace('-', ' ')


def walk_path(m, ing, value):
    """The IS-A path from ing to the nearest node whose allergens equal value (the node nearest() read)."""
    prev, front = {ing: None}, [ing]
    for _ in range(9):
        hit = sorted(x for x in front if m.tax[x]['al'] == value)
        if hit:
            out, x = [], hit[0]
            while x is not None:
                out.append(x)
                x = prev[x]
            return out[::-1]
        nxt = []
        for x in front:
            for p in m.tax[x]['parents']:
                if p in m.tax and p not in prev:
                    prev[p] = x
                    nxt.append(p)
        front = nxt
    return None


def ancestors(m, ing):
    """ing and every node within 8 IS-A hops."""
    seen, front = {ing}, [ing]
    for _ in range(8):
        front = [p for x in front for p in m.tax[x]['parents'] if p in m.tax and p not in seen]
        seen.update(front)
    return seen


def load():
    lock = {e['id']: e for e in sources.read_lock()}
    snap, tax_e = lock['fda'], lock['off']
    data = sources.path(snap).read_bytes()
    assert hashlib.sha256(data).hexdigest() == snap['sha256'], 'the recall snapshot does not match the lock'
    raw = {r['recall_number']: r for r in json.loads(data)}
    c = catalogue.open_store()
    recalls = engine.q(c, 'MATCH (r:Recall) RETURN r.id AS id, r.event_id AS event, r.classification AS cls, '
                          'r.report_date AS date, r.has_list AS has_list ORDER BY id')
    lists = defaultdict(list)
    for e in engine.q(c, 'MATCH (r:Recall)-[l:LISTS]->(i:Ingredient) RETURN r.id AS r, l.token AS t, l.pos AS pos, '
                         'i.id AS i ORDER BY r, pos'):
        lists[e['r']].append(e)
    m = Model(engine.q(c, TAX_Q), [], [])
    _, names = off.parse_cited(sources.path(tax_e))
    return snap, tax_e, raw, recalls, lists, m, names


def replay():
    snap, tax_e, raw, recalls, lists, m, names = load()
    memo = {}
    recs = []
    for r in recalls:
        src = raw[r['id']]
        text = sources.printed_list(src.get('product_description'))
        toks = sources.tokens(text) if text is not None else []
        mapped = lists[r['id']]
        assert [toks[e['pos'] - 1] for e in mapped] == [e['t'] for e in mapped], r['id']  # the store and the snapshot agree
        ids = list(dict.fromkeys(e['i'] for e in mapped))
        own = {x.strip() for i in ids if m.tax[i]['al'] for x in m.tax[i]['al'].split(',')}
        walk = {x.strip() for i in ids if nearest(m, i, memo).get('al') for x in nearest(m, i, memo)['al'].split(',')}
        mpos = {e['pos'] for e in mapped}
        recs.append({**r, 'reason': src['reason_for_recall'], 'tokens': toks, 'mapped': mapped, 'ids': ids, 'own': own,
                     'walk': walk, 'unmapped': [t for p, t in enumerate(toks, 1) if p not in mpos],
                     'sulphite': bool(SULPHITE.search(src['reason_for_recall'])),
                     'named': {a for a, _ in sources.undeclared(src['reason_for_recall'])}})
    out = {'snapshot': {'file': 'data/sources/' + snap['file'], 'sha256': snap['sha256'], 'fetched_at': snap['fetched_at'],
                        'records': len(raw)},
           'taxonomy': {'file': 'data/sources/' + tax_e['file'], 'sha256': tax_e['sha256']}, 'date': DATE,
           'funnels': {}, 'records': {}}
    for key, (val, guard, words) in ALLERGENS.items():
        out['funnels'][key], out['records'][key] = funnel(m, recs, val, guard, words)
    out['funnels']['tree_nuts'], out['records']['tree_nuts'] = nuts(m, recs, names)
    f = out['funnels']['milk']
    n5, w, h = f['5_list_bearing']['records'], f['7_walk']['records'], f['8_one_hop']['records']
    walk_share, hop_share = (w / n5, h / n5) if n5 else (None, None)
    status = ('inconclusive, n too small' if n5 < 20 else
              'pass' if walk_share >= 0.4 and hop_share < 0.1 else 'fail')
    out['pass_rule'] = {'rule': 'walk derives milk in at least 40% of row 5 records and one hop in under 10%; '
                                'fewer than 20 records in row 5 is inconclusive',
                        'n': n5, 'walk': w, 'one_hop': h, 'walk_share': round(walk_share, 3) if n5 else None,
                        'one_hop_share': round(hop_share, 3) if n5 else None,
                        'events': f['5_list_bearing']['events'], 'walk_events': f['7_walk']['events'],
                        'one_hop_events': f['8_one_hop']['events'], 'result': status}
    out['example'] = example(out['records']['milk'])
    return out


def funnel(m, recs, val, guard, words):
    rows = {}
    rows['1_imported'] = recs
    rows['2_named'] = [r for r in recs if not r['sulphite'] and val in r['named']]
    rows['3_with_list'] = [r for r in rows['2_named'] if r['has_list']]
    rows['4_guard'] = [r for r in rows['3_with_list'] if any(has_word(t, guard) for t in r['tokens'])]
    g = {r['id'] for r in rows['4_guard']}
    rows['5_list_bearing'] = [r for r in rows['3_with_list'] if r['id'] not in g]
    rows['6_mapped'] = [r for r in rows['5_list_bearing'] if r['ids']]
    rows['7_walk'] = [r for r in rows['5_list_bearing'] if val in r['walk']]
    rows['8_one_hop'] = [r for r in rows['5_list_bearing'] if val in r['own']]
    miss = [r for r in rows['5_list_bearing'] if val not in r['walk']]
    rows['9a_source_unmapped'] = [r for r in miss if any(has_word(t, words) for t in r['unmapped'])]
    a = {r['id'] for r in rows['9a_source_unmapped']}
    rows['9b_no_source_mapped'] = [r for r in miss if r['id'] not in a]
    count = {k: {'records': len(v), 'events': len({r['event'] for r in v})} for k, v in rows.items()}
    count['4_guard'].update(walk=sum(val in r['walk'] for r in rows['4_guard']),
                            one_hop=sum(val in r['own'] for r in rows['4_guard']))
    table = []
    for r in rows['3_with_list']:
        row = {'recall_number': r['id'], 'event_id': r['event'], 'classification': r['cls'], 'report_date': r['date'],
               'reason': redact(r['reason']), 'guard': r['id'] in g, 'mapped_tokens': [e['t'] for e in r['mapped']],
               'one_hop': val in r['own'], 'one_hop_found': sorted(r['own']), 'walk': val in r['walk']}
        if row['walk']:
            best = min(((walk_path(m, e['i'], nearest(m, e['i'], {})['al']), e['pos'], e['t'])
                        for e in r['mapped'] if val in {x.strip() for x in nearest(m, e['i'], {}).get('al', '').split(',')}),
                       key=lambda x: (len(x[0]), x[1]))
            row.update(token=best[2], path=best[0], hops=len(best[0]) - 1)
        elif r['id'] not in g:
            row['miss'] = MISS['unmapped'] if r['id'] in a else MISS['none']
        table.append(row)
    return count, table


def nuts(m, recs, names):
    """Tree nuts, section 4: the reason names a specific nut and the walk reaches that nut's own node."""
    rows = {'1_imported': recs}
    named = []
    for r in recs:
        if r['sulphite']:
            continue
        t = strip(r['reason'])
        ws = [w for w in NUTS if re.search(rf'\b{w}\b', t)]
        if ws:
            named.append((r, {w: names.get(off.norm('en', w)) for w in ws}))
    rows['2_named'] = [r for r, _ in named]
    lb = [(r, ws) for r, ws in named if r['has_list']]
    rows['3_with_list'] = [r for r, _ in lb]
    guard = [(r, ws) for r, ws in lb if any(has_word(t, ws) for t in r['tokens'])]
    g = {r['id'] for r, _ in guard}
    rows['4_guard'] = [r for r, _ in guard]
    five = [(r, ws) for r, ws in lb if r['id'] not in g]
    rows['5_list_bearing'] = [r for r, _ in five]
    rows['6_mapped'] = [r for r, _ in five if r['ids']]
    walk = lambda r, ws: any(n and any(n in ancestors(m, i) for i in r['ids']) for n in ws.values())
    hop = lambda r, ws: any(n and n in r['ids'] for n in ws.values())
    rows['7_walk'] = [r for r, ws in five if walk(r, ws)]
    rows['8_one_hop'] = [r for r, ws in five if hop(r, ws)]
    rows['no_nut_node'] = [r for r, ws in five if not any(ws.values())]
    count = {k: {'records': len(v), 'events': len({r['event'] for r in v})} for k, v in rows.items()}
    count['4_guard'].update(walk=sum(walk(r, ws) for r, ws in guard), one_hop=sum(hop(r, ws) for r, ws in guard))
    table = [{'recall_number': r['id'], 'event_id': r['event'], 'classification': r['cls'], 'report_date': r['date'],
              'reason': redact(r['reason']), 'guard': r['id'] in g, 'nut_nodes': ws,
              'mapped_tokens': [e['t'] for e in r['mapped']], 'one_hop': hop(r, ws), 'walk': walk(r, ws)} for r, ws in lb]
    return count, table


def example(milk):
    """The record shown in the studio and README: the Class I milk record with the shortest walk path of at least 2 hops,
    lowest recall number on ties. With no Class I candidate, the same rule over every class (a stated deviation)."""
    c = [r for r in milk if r['walk'] and not r['guard'] and r['hops'] >= 2]
    first = [r for r in c if r['classification'] == 'Class I']
    if not c:
        return None
    r = min(first or c, key=lambda r: (r['hops'], r['recall_number']))
    out = {k: r[k] for k in ('recall_number', 'event_id', 'classification', 'report_date', 'mapped_tokens', 'token',
                             'path', 'hops', 'one_hop', 'one_hop_found', 'walk')}
    out['rule'] = 'Class I' if first else 'no Class I candidate: every class'
    return out


# Brief step 4. Read after the replay, by the implementer: each derived milk record's reason text and printed list.
# No record is removed after the hand read; the count of doubts is published.
HAND_READ = {n: ('ok', why) for n, why in {
    'F-0421-2025': 'butter is printed; FDA names milk', 'F-0422-2025': 'butter is printed; FDA names milk',
    'F-0604-2025': 'butter is printed; FDA names milk', 'F-0674-2025': 'whey is printed; FDA names milk',
    'F-0710-2025': 'butter and sour cream are printed; FDA names milk', 'F-0749-2025': 'butter is printed; FDA names milk',
    'F-0750-2025': 'butter is printed; FDA names milk', 'F-0751-2025': 'butter is printed; FDA names milk',
    'F-0926-2023': 'cream cheese is printed; FDA names milk', 'F-1251-2024': 'cream cheese is printed; FDA names milk',
    'F-1824-2024': 'butter is printed; FDA names milk in sub ingredients',
    'F-1825-2024': 'butter is printed; FDA names milk in sub ingredients',
    'F-1826-2024': 'butter is printed; FDA names milk in sub ingredients',
    'H-0491-2025': 'butter is printed; FDA names milk from sub-ingredients',
    'H-0498-2026': 'butter is printed; FDA names butter and cream', 'H-0505-2026': 'butter is printed; FDA names milk',
    'H-0506-2026': 'butter is printed; FDA names milk', 'H-0507-2026': 'butter is printed; FDA names milk',
    'H-0508-2026': 'butter is printed; FDA names milk', 'H-0509-2026': 'butter is printed; FDA names milk'}.items()}
ROWS = [('1_imported', '1. Records imported with "undeclared" in the reason'),
        ('2_named', '2. Not sulphite, naming {a}'), ('3_with_list', '3. With a printed list'),
        ('4_guard', '4. Guard: the printed list has the word {g} (left out below)'),
        ('5_list_bearing', '5. List-bearing records (row 3 minus row 4)'), ('6_mapped', '6. At least one token maps'),
        ('7_walk', '7. The walk derives {a}'), ('8_one_hop', '8. One hop derives {a}'),
        ('9a_source_unmapped', '9a. Not derived: a {a} source token did not map'),
        ('9b_no_source_mapped', '9b. Not derived: no token mapped to a {a} source'),
        ('no_nut_node', 'No taxonomy node for the nut named')]


def share(k, n):
    return f'{k} of {n} ({100 * k / n:.1f}%)' if n else f'{k} of 0'


def nice_path(path, val):
    return ' -> '.join(path) + f' -> carries {val}'


def q(text):
    return '"' + ' '.join(text.split()).replace('|', '/') + '"'


def funnel_md(f, a, g):
    out = ['| Row | Records | Events |', '|---|---|---|']
    for k, label in ROWS:
        if k in f:
            extra = f" (walk {f[k]['walk']}, one hop {f[k]['one_hop']})" if k == '4_guard' else ''
            out.append(f"| {label.format(a=a, g=g)}{extra} | {f[k]['records']:,} | {f[k]['events']:,} |")
    return out


def report(o):
    f, p, ex, snap = o['funnels']['milk'], o['pass_rule'], o['example'], o['snapshot']
    day = snap['fetched_at'][:10]
    milk = o['records']['milk']
    derived = [r for r in milk if r['walk'] and not r['guard']]
    doubts = sum(HAND_READ[r['recall_number']][0] == 'doubt' for r in derived)
    L = ['# The FDA recall replay', '',
         f"On {p['n']} FDA recall records that name undeclared milk and print an ingredient list ({p['events']} recall "
         f"events, openFDA snapshot of {day}), the walk derives the allergen FDA says was undeclared in {p['walk']} records "
         f"({p['walk_events']} events). One hop derives it in {p['one_hop']} records ({p['one_hop_events']} events). "
         f"Pass rule: **{p['result']}**.", '',
         'Governed by `eval/PREREG-recalls.md`, including its clarifications of 8 Dec 2026. Rerun: `python eval/run_recalls.py` '
         f"(offline, deterministic). Raw numbers: `results/recalls.json`. Run {o['date']}.", '',
         '## Disclosure of the pilot', '',
         'Pilot numbers were seen before the preregistration was written. On 7 Dec 2026 a throwaway script outside this repo, '
         'with its own one-hop rule, found milk by the walk in 24 of 41 list-bearing milk records (14 events) and by one hop in 0. '
         'Those numbers are exploratory. Everything below is the preregistered rerun with the repo\'s own functions on the '
         'data the builder imports.', '',
         '## Data', '',
         f"- Snapshot: `{snap['file']}`, {snap['records']:,} records, fetched {snap['fetched_at']}, sha256 `{snap['sha256']}`.",
         f"- Taxonomy: `{o['taxonomy']['file']}`, sha256 `{o['taxonomy']['sha256']}` (the preregistered file).",
         '- Recall nodes, LISTS edges (printed tokens that map) and the taxonomy are read from a copy of `whyform.rl`.',
         '- One hop and the walk are `miss_rate`\'s `own` and `walk` sets in `eval/run_catalogue.py`, called on its `Model`.', '',
         '## Funnel: milk (primary)', '', *funnel_md(f, 'milk', '"milk"'), '',
         'An event is in a row when at least one of its records is. Every count carries the snapshot date above.', '',
         '## Pass rule', '',
         'The walk derives milk in at least 40% of row 5 records and one hop in under 10%. Both must hold. Fewer than 20 '
         'records in row 5 is inconclusive.', '',
         f"- Walk: {share(p['walk'], p['n'])} records; {share(p['walk_events'], p['events'])} events.",
         f"- One hop: {share(p['one_hop'], p['n'])} records; {share(p['one_hop_events'], p['events'])} events.",
         f"- Result: **{p['result']}**. The records decide (clarification b).",
         '- Predictions (section 7): the walk in 15 to 30 records, one hop in under 5. '
         f"Observed {p['walk']} and {p['one_hop']}.", '',
         '## Where the walk derives milk', '',
         'FDA\'s reason text is quoted by recall number. Firm, brand and product names inside it are replaced by [name] '
         'and product codes by [code]. "Hand read" is a read of the reason and the printed list: ok or doubt, with one reason. '
         f"Doubts: {doubts} of {len(derived)}.", '',
         '| Recall | Event | Class | FDA\'s reason | Token | Walk path | One hop | Hand read |', '|---|---|---|---|---|---|---|---|']
    for r in derived:
        h = HAND_READ[r['recall_number']]
        L.append(f"| {r['recall_number']} | {r['event_id']} | {r['classification']} | {q(r['reason'])} | {r['token']} | "
                 f"{nice_path(r['path'], 'en:milk')} | {', '.join(r['one_hop_found']) or 'nothing'} | {h[0]}: {h[1]} |")
    miss = [r for r in milk if not r['walk'] and not r['guard']]
    L += ['', f'## Miss list ({len(miss)} records)', '',
          'Every row 5 record where the walk does not derive milk. Records with no mapped token are misses, not exclusions.', '',
          '| Recall | Event | Class | FDA\'s reason | Miss |', '|---|---|---|---|---|']
    L += [f"| {r['recall_number']} | {r['event_id']} | {r['classification']} | {q(r['reason'])} | {r['miss']} |" for r in miss]
    L += ['', '## The guard row (row 4), apart', '',
          'These printed lists already have the word milk, so the label shown may be a corrected one. They are left out of '
          'the pass rule and the headline.', '',
          '| Recall | Event | Class | FDA\'s reason | Walk | One hop |', '|---|---|---|---|---|---|']
    L += [f"| {r['recall_number']} | {r['event_id']} | {r['classification']} | {q(r['reason'])} | "
          f"{'derives milk' if r['walk'] else 'no'} | {'derives milk' if r['one_hop'] else 'no'} |" for r in milk if r['guard']]
    if ex:
        L += ['', '## The example record', '',
              f"Rule: the Class I milk record with the shortest walk path of at least 2 hops, lowest recall number on ties. "
              f"No Class I record in row 7 has such a path, so the same rule ran over every class. Shown: "
              f"{ex['recall_number']} ({ex['classification']}, event {ex['event_id']}), "
              f"`{nice_path(ex['path'], 'en:milk')}`. One hop finds {', '.join(ex['one_hop_found']) or 'nothing'}."
              if ex['rule'] != 'Class I' else
              f"Rule: the Class I milk record with the shortest walk path of at least 2 hops, lowest recall number on ties. "
              f"Shown: {ex['recall_number']}, `{nice_path(ex['path'], 'en:milk')}`."]
    L += ['', '## Secondary: wheat, egg and tree nuts (reported only)', '',
          'None of these changes the pass rule. Wheat is scored as en:gluten and egg as en:eggs. Tree nuts count only when '
          'the walk reaches the node of the nut FDA names, not the category en:nuts.']
    for key, a, g, val in (('wheat', 'wheat', '"wheat"', 'en:gluten'), ('egg', 'egg', '"egg" or "eggs"', 'en:eggs'),
                           ('tree_nuts', 'a specific tree nut', 'of a named nut', None)):
        L += ['', f'### {key.replace("_", " ").capitalize()}', '', *funnel_md(o['funnels'][key], a, g), '',
              '| Recall | Class | FDA\'s reason | Guard | Walk | One hop |', '|---|---|---|---|---|---|']
        L += [f"| {r['recall_number']} | {r['classification']} | {q(r['reason'])} | {'yes' if r['guard'] else 'no'} | "
              f"{'derives it' if r['walk'] else 'no'} | {'derives it' if r['one_hop'] else 'no'} |" for r in o['records'][key]]
    L += ['', '## Deviations', '',
          '- SPEC section 4 puts the reason on the Recall node. Recall nodes hold no FDA free text (Task 29), so the replay '
          'reads `reason_for_recall` and `product_description` from the committed snapshot by recall number, after checking '
          'its sha256 against the lock. Mapped tokens are read from the LISTS edges, and the replay asserts they equal the '
          'snapshot\'s tokens at the same positions.',
          '- Published quotes of FDA\'s reason replace three firm, brand or product names with [name] and product codes with '
          '[code]. Matching ran on the full text.',
          '- Tree nut words are not listed in the preregistration. The replay uses almond, cashew, pecan, walnut, hazelnut, '
          'pistachio, macadamia, brazil nut, pine nut and coconut, singular and plural, fixed before the first run. The '
          'clarification (a) phrases are removed before nut matching too, as written, so "almond butter" names no nut. The '
          'row 4 guard applies to the nut words.',
          '- Clarification (d) ("milk" as a whole word inside a longer token) is applied to the row 4 guard. For wheat and egg '
          'the guard uses their own words.',
          '- The example rule names a Class I record. No Class I record has a walk path of 2 or more hops, so the rule ran '
          'over every class.' if ex and ex['rule'] != 'Class I' else '- None for the example rule.',
          '- The hand read was done by the implementer, after the replay. It removes no record.', '',
          '## Limits', '',
          '- Only about 1 in 10 records carries a printed list, and a list may be partial or a corrected label.',
          '- openFDA says its results should be treated as unvalidated. No USDA data.',
          '- A walk reaches milk only when a milk source was written in the list. No graph sees an ingredient that was never '
          'written down.',
          '- Matching is by whole word. A reason that says "pimento cheese" names milk under section 4. A list cut by the '
          'first "ingredients" word can carry a second heading into a token, and square brackets are not split.',
          '- The walk reads "flour" as a plain node. It derives no gluten from it, which is why the wheat walk count is low.',
          '- Built to catch: a derived allergen is a draft for a person to check, not a safety check.']
    return '\n'.join(L) + '\n'


def panel(o):
    """docs/data/recall.json: the studio panel's one record. No FDA free text: number, date, class, taxonomy tokens, path."""
    ex = o['example']
    return {k: ex[k] for k in ('recall_number', 'classification', 'report_date', 'mapped_tokens', 'one_hop_found', 'path')}


def main():
    out = replay()
    os.makedirs(os.path.join(ROOT, 'results'), exist_ok=True)
    with open(os.path.join(ROOT, 'results', 'recalls.json'), 'w') as fh:
        json.dump(out, fh, indent=1, sort_keys=True)
        fh.write('\n')
    with open(os.path.join(ROOT, 'results', 'RECALLS.md'), 'w') as fh:
        fh.write(report(out))
    with open(os.path.join(ROOT, 'docs', 'data', 'recall.json'), 'w') as fh:
        json.dump(panel(out), fh, indent=1)
        fh.write('\n')
    p = out['pass_rule']
    print(f"recalls: walk {p['walk']} of {p['n']} records ({p['walk_events']} of {p['events']} events), one hop "
          f"{p['one_hop']} ({p['one_hop_events']} events): {p['result'].upper()}")


if __name__ == '__main__':
    main()
