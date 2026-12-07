"""Read an Open Food Facts taxonomy file (ODbL) into ingredient ids, IS-A parents and properties."""
import bisect
import pathlib
import re

NAME = re.compile(r'^([a-z]{2}(?:-[A-Z]{2})?):\s*(.+)$')
PROP = re.compile(r'^([a-z_]+):([a-z]{2}):\s*(.+)$')
KEEP = ('allergens', 'vegan', 'vegetarian')


def norm(lang, s):
    return f'{lang}:' + re.sub(r'\s+', '-', s.strip().lower())


def parse(path):
    """Return {id: {'parents': [ids], 'props': {key: value}}}. Parents are IS-A ("is a kind of")."""
    return {nid: {'parents': n['parents'], 'props': n['props']} for nid, n in parse_cited(path)[0].items()}


def parse_cited(path):
    """parse() plus the line (1-based) that states each fact, and the name-to-id map.

    Returns (nodes, names). Each node also has 'line' (its name line), 'parent_lines' (one per parent, same order)
    and 'prop_lines' ({key: line}). names maps every name or synonym id (any language) to its node id, first block wins."""
    text = pathlib.Path(path).read_text(encoding='utf-8')
    breaks = [m.start() for m in re.finditer('\n', text)]
    line_at = lambda off: bisect.bisect_left(breaks, off) + 1
    starts, pos = [], 0
    for m in re.finditer(r'\n\s*\n', text):  # the same blocks as re.split(r'\n\s*\n', text)
        starts.append((pos, text[pos:m.start()]))
        pos = m.end()
    starts.append((pos, text[pos:]))
    nodes, alias = {}, {}
    for off, block in starts:
        parents, plines, nid, nline, props, prop_lines = [], [], None, 0, {}, {}
        for raw in block.splitlines(keepends=True):
            no, off = line_at(off), off + len(raw)
            line = raw.strip()
            if not line or line.startswith('#'):
                continue
            if line.startswith('<'):
                m = NAME.match(line[1:].strip())
                if m:
                    parents.append(norm(m.group(1), m.group(2).split(',')[0]))
                    plines.append(no)
                continue
            p = PROP.match(line)
            if p:
                if p.group(1) in KEEP and p.group(2) == 'en':
                    props[p.group(1)] = p.group(3).strip()
                    prop_lines[p.group(1)] = no
                continue
            m = NAME.match(line)
            if m:
                names = [x for x in m.group(2).split(',') if x.strip()]
                if nid is None and names:
                    nid, nline = norm(m.group(1), names[0]), no
                for x in names:
                    alias.setdefault(norm(m.group(1), x), nid)
        if nid:
            nodes[nid] = {'parents': parents, 'props': props, 'line': nline, 'parent_lines': plines, 'prop_lines': prop_lines}
    for nid, n in nodes.items():  # a parent may be written as a synonym
        kept = [(q, ln) for q, ln in zip((alias.get(p, p) for p in n['parents']), n['parent_lines']) if q != nid]
        n['parents'], n['parent_lines'] = [q for q, _ in kept], [ln for _, ln in kept]
    return nodes, alias
