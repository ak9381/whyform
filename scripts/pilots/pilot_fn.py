# Exploratory pilot, 7 Dec 2026. Not a measurement.
# Shared by pilot.py and drill.py: the nearest-ancestor walk over a parsed Open Food Facts taxonomy, in plain Python.


def near(nodes, i, key, memo):
    k = (i, key)
    if k in memo: return memo[k]
    best, frontier, seen = None, [i], {i}
    for d in range(9):
        vals = [nodes[x]['props'][key] for x in frontier if x in nodes and key in nodes[x]['props']]
        if vals: best = min(vals); break
        nxt = []
        for x in frontier:
            for p in nodes.get(x, {'parents': []})['parents']:
                if p not in seen: seen.add(p); nxt.append(p)
        frontier = nxt
        if not frontier: break
    memo[k] = best; return best


def facts(nodes, recipe, memo):
    al = sorted({x.strip() for i in recipe for x in (near(nodes, i, 'allergens', memo) or '').split(',') if x.strip()})
    f = {'allergens': al}
    for key in ('vegan', 'vegetarian'):
        vals = {near(nodes, i, key, memo) for i in recipe}
        f[key] = 'no' if 'no' in vals else ('yes' if vals == {'yes'} else 'maybe')
    return f
