"""The read-only guards of the Cypher console, in Python: a port of docs/js/cyguard.js (itself a copy of the hosted MCP
worker's). tests/fixtures/cyguard-cases.json holds every case with the JS answer; tests on both sides read it."""
import re

MAX_ROWS, CYPHER_MS, MAX_QUERY, MAX_HOPS = 200, 2000, 2048, 8
A, AI = re.ASCII, re.ASCII | re.IGNORECASE  # JS \w, \b and \d are ASCII
# ...but JS \s is every Unicode space (and Relate reads a no-break space as a space), so \s is spelled out.
_WS = r'\t\n\x0b\x0c\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'


def _js(p):
    p = p.replace(r'[\s\S]', '\0')
    p = p.replace(r'[^\s;]', f'[^{_WS};]').replace(r'[\s;]', f'[{_WS};]').replace(r'\s', f'[{_WS}]')
    return p.replace('\0', r'[\s\S]')


WRITES = re.compile(r'\b(CREATE|INSERT|MERGE|SET|DELETE|REMOVE|DROP|LOAD|CALL|FOREACH)\b', AI)
_TEXT = r"'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\"|`[^`]*`|//[^\n]*|/\*[\s\S]*?\*/"  # strings, names, comments
TEXT = re.compile(_TEXT)
_KW = _js(r'OPTIONAL\s+MATCH|MATCH|WITH|UNWIND|WHERE|RETURN|ORDER|SKIP|LIMIT')
CLAUSE = re.compile(rf'\b({_KW})\b([\s\S]*?)(?=\b(?:{_KW})\b|$)', AI)
LIMITS = re.compile(f'({_TEXT})' + _js(r'|\bLIMIT\b(\s*)([^\s;]*)'), AI)


def read_only(query):
    bad = WRITES.search(TEXT.sub(' ', str(query)))
    if bad:
        raise ValueError(f'read-only: {bad.group(1).upper()} is not allowed')


def guard(query):
    """Refuse writes and the shapes the worker refuses, clamp every LIMIT, add one when missing. Returns the query to run."""
    query = str(query)
    if len(query.encode('utf-16-le')) // 2 > MAX_QUERY:  # JS string length
        raise ValueError(f'the query is over {MAX_QUERY} characters')
    read_only(query)
    code = TEXT.sub(' ', query)
    no = re.search(_js(r'\b(range|reduce)\s*\('), code, AI)
    if no:
        raise ValueError(f'{no.group(1)}() is not allowed here')
    if len(re.findall(_js(r'\b(?:UNWIND|IN)\b'), code, AI)) > 1:
        raise ValueError('at most one UNWIND or IN per query')
    ways, longs = set(), 0
    for m in re.finditer(_js(r'(<?)-(?:\s*\[([^\]]*)\]\s*)?-(>?)'), code):
        ways.add(m.group(1) + m.group(3))
        star = re.search(_js(r'\*\s*(\d+)?\s*(\.\.)?\s*(\d+)?'), m.group(2) or '', A)
        if not star:
            continue
        top = star.group(3) if star.group(2) else star.group(1)
        if top is None or int(top) > MAX_HOPS:
            raise ValueError(f'a variable-length path needs an upper bound of {MAX_HOPS} or less, like *1..{MAX_HOPS}')
        longs += 1
        if longs > 2:
            raise ValueError('at most 2 variable-length paths per query')
    if len(ways) > 1 or '' in ways or '<>' in ways:
        raise ValueError('keep every relationship one way: all -> or all <-')
    if _scans(code) > 1:
        raise ValueError('two patterns are not joined (a cartesian product): connect them, or match one by id')
    if re.search(_js(r'\bUNION\b'), code, AI):
        raise ValueError('UNION is not allowed here')
    if re.search(_js(r'\bLIMIT\s+\d+\s*[-+*/%^]'), code, AI):
        raise ValueError('LIMIT needs a plain number')

    def clamp(m):  # every LIMIT is clamped to one over the row cap
        if m.group(1):
            return m.group(0)
        if not re.fullmatch(r'\d+', m.group(3), A):
            raise ValueError('LIMIT needs a plain number')
        return f'LIMIT{m.group(2)}{min(int(m.group(3)), MAX_ROWS + 1)}'
    query = LIMITS.sub(clamp, query)
    last = [m.start() for m in re.finditer(_js(r'\bRETURN\b'), code, AI)]
    if last and re.search(_js(r'\bLIMIT\b'), code[last[-1]:], AI):
        return query
    return f"{re.sub(_js(r'[\s;]+$'), '', query)}\nLIMIT {MAX_ROWS + 1}"  # one over, so the cap can say so


def settle(rows, ms):
    """After the run: the time budget, then the row cap. Returns the rows."""
    if ms > CYPHER_MS:
        raise ValueError(f'the query took over {CYPHER_MS // 1000} s; add a LIMIT or a narrower MATCH')
    if len(rows) > MAX_ROWS:
        raise ValueError(f'{len(rows)} rows; at most {MAX_ROWS}. Add a LIMIT.')
    return rows


def _top_split(text):  # split on commas outside brackets
    parts, depth, part = [], 0, ''
    for ch in text:
        depth += (ch in '([{') - (ch in ')]}')
        if ch == ',' and not depth:
            parts.append(part)
            part = ''
        else:
            part += ch
    return parts + [part]


def _scans(code):
    """How many MATCH patterns scan a whole label: a start node that is labelled, or not in scope, and not matched by id."""
    bound, n = set(), 0
    for m in CLAUSE.finditer(code):
        k, body = m.group(1).upper(), m.group(2)
        if k == 'WITH' and not re.match(_js(r'\s*\*'), body):
            bound = set()
            for item in _top_split(body):
                name = re.search(_js(r'\bAS\s+(\w+)\s*$'), item, AI) or re.match(_js(r'\s*(\w+)\s*$'), item, A)
                if name:
                    bound.add(name.group(1))
        elif k == 'UNWIND':
            bound.update(re.findall(_js(r'\bAS\s+(\w+)'), body, AI))
        elif k.endswith('MATCH'):
            for p in _top_split(body):
                start = re.match(_js(r'\s*(?:\w+\s*=\s*)?\(\s*(\w+)?\s*(:[^{)]*)?(\{[^}]*\})?'), p, A)
                if not start:
                    continue
                if not (start.group(1) and start.group(1) in bound and not start.group(2)) and not re.search(_js(r'\bid\s*:'), start.group(3) or '', A):
                    n += 1
                bound.update(re.findall(_js(r'\(\s*(\w+)'), p, A))
    return n
