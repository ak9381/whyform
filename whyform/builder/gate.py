"""approve <run-id>: the owner's decision on each source and each mapping, one appended line each in approvals.jsonl.
Nothing downstream runs on an item with no approve line. Only the owner's input writes here: the model and fetched
pages never do."""
import hashlib, json, pathlib, re, unicodedata, urllib.parse
from . import client, runs

DECISIONS = ('approve', 'reject', 'use', 'ask')
HELP = 'approve | reject <reason> | use <https url> | ask <question> | Enter to skip'
NOT_FETCHED = 'Not fetched. Nothing to approve.'  # the studio says the same (docs/js/sources.js NOT_FETCHED)
EMPTY = hashlib.sha256(b'').hexdigest()


def unfetched(p):
    """Source ids whose recorded fetch did not return 2xx, or returned 0 bytes. They can be rejected or asked about, not approved."""
    def bad(f):
        return not (isinstance(f.get('status'), int) and 200 <= f['status'] < 300) or f.get('sha256') == EMPTY
    return {s['source_id'] for n in p['needs'] for s in n['sources'] if s.get('fetch') and bad(s['fetch'])}


ANSI = re.compile(r'\x1b(\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)?|[@-Z\\-_])')


def clean(text):
    """Model and page text without terminal escapes or control and direction characters, safe to print."""
    text = ANSI.sub('', str(text))
    return ''.join(c for c in text if c == '\n' or unicodedata.category(c) not in ('Cc', 'Cf'))


def label(run, p, dry=None):
    """Who made this plan, in words that stay true: only a plan read straight after a live call says Claude.
    A scripted run says so too. The studio applies the same rule to a run.json it is given, naming the planner "the domain agent" (docs/js/sources.js planLabel)."""
    dry = client.is_dry() if dry is None else dry
    if p.get('proposed_by') == 'builder':
        base = 'hand-written template (no model call)'
    elif p.get('proposed_by') == 'client':
        base = 'Planned by your own AI client'
    elif run.get('fixture'):
        base = 'hand-written fixture (not a real Claude run)'
    elif dry or not run.get('model_calls'):
        base = 'recorded (replay of a saved Claude run)'
    else:
        base = 'proposed by Claude'
    return base + ('; approvals by a test script, not the owner' if run.get('scripted') else '')


def items(p, who='proposed by Claude'):
    """(item id, kind, plain words) for every source and every mapping in a plan."""
    out = []
    for n in p['needs']:
        for s in n['sources']:
            out.append((s['source_id'], 'source', clean(
                f'{n["what"]}\n  Source {s["source_id"]}: {s["url"]} (licence: {s["licence"]}, {who})\n'
                f'  Why: {s["why_this"]}'
                + ('' if s['counted'] else f'\n  Not counted: the URL gave {s["fetch"]["status"]}, not 200.'))))
            m = s.get('mapping')
            if m:
                fields = '; '.join(f'{f["from"]} -> {f["to"]}' for f in m['fields'])
                out.append((f'{s["source_id"]}.mapping', 'mapping', clean(
                            f'Mapping for {s["source_id"]}: tool {m["tool"]}. {fields}\n'
                            f'  Feeds facts: {", ".join(m["feeds_facts"]) or "none"}. '
                            f'Used by: {", ".join(m["used_by_claims"]) or "no line yet"}.')))
    return out


def parse(answer):
    """'reject the url is old' -> ('reject', 'the url is old'). None to skip."""
    word, _, rest = answer.strip().partition(' ')
    if not word:
        return None
    if word not in DECISIONS:
        raise ValueError(f'{word!r}: use {HELP}')
    rest = rest.strip()
    if word in ('reject', 'ask') and not rest:
        raise ValueError(f'{word} needs a {"reason" if word == "reject" else "question"}')
    if word == 'use' and urllib.parse.urlsplit(rest).scheme != 'https':
        raise ValueError('use needs an https URL')
    return word, rest


def _append(run_id, lines):
    with (runs.folder(run_id) / 'approvals.jsonl').open('a', encoding='utf-8') as fh:
        for line in lines:
            fh.write(json.dumps(line, ensure_ascii=False) + '\n')


def approve(run_id, from_file=None, scripted=False):
    p = runs.read_json(runs.folder(run_id) / 'plan.json')
    who = label(runs.read(run_id), p)
    known = {(i, k) for i, k, _ in items(p, who)}
    dead = unfetched(p)
    by = 'script' if scripted else 'owner'
    if scripted:
        runs.update(run_id, scripted=True)  # a scripted run is never shown or counted as owner-approved
    if from_file:
        lines = []
        for raw in pathlib.Path(from_file).read_text(encoding='utf-8').splitlines():
            if not raw.strip():
                continue
            x = json.loads(raw)
            if (x.get('item'), x.get('kind')) not in known or x.get('decision') not in DECISIONS:
                raise ValueError(f'not an item or decision of this plan: {clean(raw)}')
            parse(f'{x["decision"]} {x.get("note", "")}')
            if x['decision'] == 'approve' and x['item'] in dead:
                raise ValueError(f'{x["item"]}: {NOT_FETCHED}')
            via = 'studio' if x.get('via') == 'studio' else 'file'  # what made the file: the studio marks its lines
            lines.append({'item': x['item'], 'kind': x['kind'], 'decision': x['decision'], 'by': by, 'via': via,
                          'at': x.get('at') or runs.now(), 'note': x.get('note', '')})
        _append(run_id, lines)
        print(f'{len(lines)} decisions recorded from {from_file}.')
        return lines
    print(f'Plan for {run_id}, {who}. For each item type: {HELP}')
    lines = []
    for item, kind, words in items(p, who):
        print(f'\n{words}')
        while True:
            try:
                got = parse(input(f'{item} > '))
                if got and got[0] == 'approve' and item in dead:
                    raise ValueError(NOT_FETCHED)
                break
            except ValueError as e:
                print(e)
        if got:
            line = {'item': item, 'kind': kind, 'decision': got[0], 'by': by, 'via': 'cli', 'at': runs.now(),
                    'note': got[1]}
            _append(run_id, [line])  # one line per answer, written at once
            lines.append(line)
    print(f'\n{len(lines)} decisions recorded in runs/{run_id}/approvals.jsonl.')
    return lines
