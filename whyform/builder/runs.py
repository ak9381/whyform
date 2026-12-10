"""One run is one folder, runs/<run-id>/: run.json, brief.json, plan.json, approvals.jsonl, calls/, fetches/."""
import datetime, json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parents[2]
RUNS = ROOT / 'runs'
BUILDER_VERSION = '2'  # 2: the needs prompt steers off www.fda.gov pages (plan.py); a run replays with its own version's prompt
RUN_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,40}$')


def now():
    return datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def folder(run_id):
    if not RUN_ID.match(run_id):
        raise ValueError(f'run id {run_id!r}: use lowercase letters, digits and hyphens')
    return RUNS / run_id


def write_json(path, obj):
    """Stable bytes: the same object always writes the same file."""
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')


def read_json(path):
    return json.loads(pathlib.Path(path).read_text(encoding='utf-8'))


def create(run_id, brief_path):
    d = folder(run_id)
    if (d / 'run.json').exists():
        raise ValueError(f'run {run_id} already exists')
    brief = read_json(brief_path)
    for k in ('domain', 'market', 'sells', 'note'):
        if not isinstance(brief.get(k), str) or not brief[k].strip():
            raise ValueError(f'the brief needs a {k}')
    (d / 'calls').mkdir(parents=True)
    (d / 'fetches').mkdir()
    write_json(d / 'brief.json', brief)
    run = {'id': run_id, 'domain': brief['domain'], 'started_at': now(), 'status': 'new', 'scripted': False,
           'model_calls': 0, 'models': [], 'builder_version': BUILDER_VERSION}
    write_json(d / 'run.json', run)
    return run


def read(run_id):
    return read_json(folder(run_id) / 'run.json')


def update(run_id, **fields):
    run = read(run_id)
    run.update(fields)
    write_json(folder(run_id) / 'run.json', run)
    return run


def next_file(d):
    """calls/001.json, calls/002.json, ... in the order they were made."""
    d = pathlib.Path(d)
    d.mkdir(parents=True, exist_ok=True)
    return d / f'{len(list(d.glob("[0-9][0-9][0-9].json"))) + 1:03d}.json'
