"""Read an Open Food Facts taxonomy file (ODbL) into ingredient ids, IS-A parents and properties."""
import pathlib
import re

NAME = re.compile(r'^([a-z]{2}(?:-[A-Z]{2})?):\s*(.+)$')
PROP = re.compile(r'^([a-z_]+):([a-z]{2}):\s*(.+)$')
KEEP = ('allergens', 'vegan', 'vegetarian')


def norm(lang, s):
    return f'{lang}:' + re.sub(r'\s+', '-', s.strip().lower())


def parse(path):
    """Return {id: {'parents': [ids], 'props': {key: value}}}. Parents are IS-A ("is a kind of")."""
    nodes, alias = {}, {}
    for block in re.split(r'\n\s*\n', pathlib.Path(path).read_text(encoding='utf-8')):
        parents, nid, props = [], None, {}
        for line in block.splitlines():
            line = line.strip()
            if not line or line.startswith('#'):
                continue
            if line.startswith('<'):
                m = NAME.match(line[1:].strip())
                if m:
                    parents.append(norm(m.group(1), m.group(2).split(',')[0]))
                continue
            p = PROP.match(line)
            if p:
                if p.group(1) in KEEP and p.group(2) == 'en':
                    props[p.group(1)] = p.group(3).strip()
                continue
            m = NAME.match(line)
            if m:
                names = [x for x in m.group(2).split(',') if x.strip()]
                if nid is None and names:
                    nid = norm(m.group(1), names[0])
                for x in names:
                    alias.setdefault(norm(m.group(1), x), nid)
        if nid:
            nodes[nid] = {'parents': parents, 'props': props}
    for nid, n in nodes.items():  # a parent may be written as a synonym
        n['parents'] = [q for q in (alias.get(p, p) for p in n['parents']) if q != nid]
    return nodes
