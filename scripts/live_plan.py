"""The local live planner: a small HTTP server on this machine over the Python planner (whyform.builder.plan).

Run: python scripts/live_plan.py            (needs ANTHROPIC_API_KEY in the shell; costs money, under the ledger's caps)
     WHYFORM_BUILDER_DRY=1 python scripts/live_plan.py   (free: hands back the recorded food-001 run, labelled dry)
Routes: GET /health, POST /plan, GET /runs/<id>. Runs go to runs/live-<UTC stamp>/ (gitignored).
The key is read by the Anthropic SDK from the environment. This file never reads .env and never returns or logs the key.
"""
import argparse, datetime, json, os, pathlib, re, shutil, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'scripts')]
from whyform.builder import client, ledger, plan, runs  # noqa: E402
from make_sample_run import build  # noqa: E402

HOST, PORT = '127.0.0.1', 8791
# the only origins that get CORS headers: the local static page (8080 in the README, 8101 as a second local port)
ALLOWED = ('http://localhost:8080', 'http://127.0.0.1:8080', 'http://localhost:8101', 'http://127.0.0.1:8101')
MAX_RUNS = 5
RESERVE_USD = 1.0
ONCE_RUN_CAP_USD = 1.25  # worst case of the two calls on the recorded run: 0.76 + 0.38
DRY_STEP_S = 0.4
MAX_BODY = 4096
RUN_ID = re.compile(r'^live-\d{8}-\d{6}$')
BRIEF = ROOT / 'runs' / 'briefs' / 'food-us.json'
FIXTURE = ROOT / 'tests' / 'fixtures' / 'food-001'
RECORDED = ROOT / 'docs' / 'data' / 'sample-run.json'
LIMITS = {'note': 600, 'sells': 80}


class Refused(Exception):
    pass


def health(env=os.environ):
    return {'ok': True, 'key': bool(env.get('ANTHROPIC_API_KEY')), 'dry': client.is_dry(),
            'spent': round(ledger.spent(), 4), 'cap': ledger.CAP_TOTAL_USD}


def brief_from(body):
    """The food-us brief with note, sells and market from the request. Nothing else is taken from it."""
    if not isinstance(body, dict):
        raise ValueError('Send a JSON object.')
    b = runs.read_json(BRIEF)
    for k, most in LIMITS.items():
        if k in body:
            v = body[k].strip() if isinstance(body[k], str) else ''
            if not 1 <= len(v) <= most:
                raise ValueError(f'The {k} needs 1 to {most} characters.')
            b[k] = v
    if 'market' in body:
        if body['market'] not in ('US', 'India'):
            raise ValueError('The market is US or India.')
        b['market'] = body['market']
    return b


def origin_ok(origin):
    """A page on another site must not start a paid run. No Origin header is a local tool such as curl."""
    return origin is None or origin in ALLOWED


def _numbered(d):
    return len(list(d.glob('[0-9][0-9][0-9].json')))


class Planner:
    def __init__(self, plan_fn=plan.plan, once=False):
        self.plan_fn, self.once = plan_fn, once
        self.max_runs = 1 if once else MAX_RUNS
        if once:
            ledger.CAP_RUN_USD = ONCE_RUN_CAP_USD  # this process only; lower than the file's cap
        self._lock, self._thread, self._started, self._runs = threading.Lock(), None, 0, {}

    def start(self, body):
        brief = brief_from(body)
        with self._lock:
            dry = client.is_dry()
            if self._started >= self.max_runs:
                raise Refused('One live run was allowed and it has been made.' if self.once
                              else f'This server has made its {MAX_RUNS} runs. Start it again for more.')
            if self._thread and self._thread.is_alive():
                raise Refused('A run is in progress. Wait for it to finish.')
            if not dry:
                if not health()['key']:
                    raise Refused('No key on this machine, so Claude cannot be asked.')
                if ledger.spent() + RESERVE_USD > ledger.CAP_TOTAL_USD:
                    raise Refused(f'Less than ${RESERVE_USD:.0f} of the ${ledger.CAP_TOTAL_USD:.0f} cap is left.')
            at = datetime.datetime.now(datetime.timezone.utc)
            while runs.folder(rid := at.strftime('live-%Y%m%d-%H%M%S')).exists():  # two starts in one second
                at += datetime.timedelta(seconds=1)
            d = runs.folder(rid)
            runs.write_json(d / 'brief.json', brief)
            runs.create(rid, d / 'brief.json')
            self._started += 1
            self._runs[rid] = {'status': 'planning', 'error': None, 'dry': dry}
            self._thread = threading.Thread(target=self._work, args=(rid, dry), daemon=True)
            self._thread.start()
        return {'id': rid}

    def _work(self, rid, dry):
        r, d = self._runs[rid], runs.folder(rid)
        try:
            if dry:
                self._replay(d)
            else:
                self.plan_fn(rid)
            if not (d / 'plan.json').exists():
                raise RuntimeError('The planner stopped without a plan.')
            r['status'] = 'done'
        except SystemExit:  # client._live exits when the SDK finds no usable key
            r.update(status='failed', error='Claude did not accept the key.')
        except Exception as e:
            r.update(status='failed', error=str(e))

    def _replay(self, d):
        """Dry mode: the recorded run, one file at a time, so the page's counts move. No model call, no fetch."""
        files = [FIXTURE / 'brief.json', *sorted((FIXTURE / 'fetches').glob('*.json')),
                 *sorted((FIXTURE / 'calls').glob('*.json')), FIXTURE / 'plan.json']
        for f in files:
            shutil.copy(f, d / f.relative_to(FIXTURE))
            time.sleep(DRY_STEP_S)

    def join(self, timeout=None):
        if self._thread:
            self._thread.join(timeout)

    def _run(self, rid, dry):
        if dry:
            return runs.read_json(RECORDED)
        d = runs.folder(rid)
        p = runs.read_json(d / 'plan.json')
        out = {'brief': runs.read_json(d / 'brief.json'), 'plan': p, 'models': p.get('models', {}), 'calls': [],
               'fetches': [], 'ledger': {'total': round(ledger.spent(rid), 6)}}
        try:
            out.update(build(str(d), str(ledger.path())))
            out['ledger'] = {'total': out['attempts_usd']}
        except (OSError, LookupError, StopIteration, AssertionError, ValueError):
            pass  # the plan still shows when its receipt cannot be read from the ledger
        return out

    def state(self, rid):
        r, d = self._runs[rid], runs.folder(rid)  # KeyError: not a run of this process
        return {'status': r['status'], 'calls': _numbered(d / 'calls'), 'fetches': _numbered(d / 'fetches'),
                'error': r['error'], 'run': self._run(rid, r['dry']) if r['status'] == 'done' else None}


def handler(planner):
    class H(BaseHTTPRequestHandler):
        def _send(self, code, obj=None):
            data = b'' if obj is None else json.dumps(obj).encode()
            self.send_response(code)
            origin = self.headers.get('Origin')
            if origin in ALLOWED:
                self.send_header('Access-Control-Allow-Origin', origin)
                self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
                self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Vary', 'Origin')
            self.send_header('Content-Type', 'application/json')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def _route(self):
            return self.path.split('?')[0]

        def do_OPTIONS(self):
            p = self._route()
            self._send(204 if p in ('/health', '/plan') or p.startswith('/runs/') else 404)

        def do_GET(self):
            p = self._route()
            if p == '/health':
                return self._send(200, health())
            rid = p[len('/runs/'):] if p.startswith('/runs/') else ''
            try:
                if not RUN_ID.match(rid):
                    raise KeyError(rid)
                self._send(200, planner.state(rid))
            except KeyError:
                self._send(404, {'error': 'Not found.'})

        def do_POST(self):
            if self._route() != '/plan':
                return self._send(404, {'error': 'Not found.'})
            if not origin_ok(self.headers.get('Origin')):
                return self._send(403, {'error': 'This page may not start a run.'})
            try:
                n = int(self.headers.get('Content-Length') or 0)
            except ValueError:
                n = -1
            if not 0 <= n <= MAX_BODY:
                return self._send(413, {'error': 'The request is too large.'})
            try:
                self._send(200, planner.start(json.loads(self.rfile.read(n) or b'{}')))
            except Refused as e:
                self._send(409, {'error': str(e)})
            except ValueError as e:  # a bad brief; bad JSON
                self._send(400, {'error': str(e) if not isinstance(e, json.JSONDecodeError) else 'Send JSON.'})

        def log_message(self, *a):  # the default prints the whole request line
            pass

        def log_request(self, code='-', size='-'):
            print(self.command, self._route(), getattr(code, 'value', code), flush=True)
    return H


def main():
    a = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    a.add_argument('--once', action='store_true', help='allow one run, with a $1.25 run cap, then refuse')
    args = a.parse_args()
    server = ThreadingHTTPServer((HOST, PORT), handler(Planner(once=args.once)))
    h = health()
    print(f"Live planner on http://{HOST}:{PORT} · key: {'yes' if h['key'] else 'no'} · "
          f"spent ${h['spent']:.2f} of ${h['cap']:.0f}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
