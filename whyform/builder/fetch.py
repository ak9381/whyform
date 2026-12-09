"""GET only, https only, on an allow-list of hosts, 2 MB cap, 10 s timeout, a generic user agent, no redirect off the
list. Each fetch is logged to fetches/NNN.json and replays in a dry run. Fetched text is untrusted data: it reaches the
model only inside a marked data block."""
import hashlib, http.client, json, re, ssl, urllib.error, urllib.parse, urllib.request
from . import client, runs

HOSTS = ('api.fda.gov', 'world.openfoodfacts.org', 'wiki.openfoodfacts.org', 'schema.org')
HOST_SUFFIXES = ('.fda.gov',)
GITHUB = {'github.com': '/openfoodfacts/', 'raw.githubusercontent.com': '/openfoodfacts/'}
CAP_BYTES = 2 * 1024 * 1024
TIMEOUT_S = 10
USER_AGENT = 'whyform-builder/1.0'
EXCERPT = 2000
FDA_KEEP = ('recall_number', 'event_id', 'classification', 'report_date', 'status')  # no FDA free text, ever


def _excerpt(url, data):
    """The first EXCERPT characters kept with a fetch and shown to the model. url is the final URL, after redirects.
    For api.fda.gov the record keeps its field names, but every value outside FDA_KEEP becomes "<text>": firms,
    addresses and reasons never leave here. open.fda.gov (the API's documentation) keeps its excerpt. Every other
    fda.gov page keeps nothing: recall pages, enforcement reports and warning letters can sit under any path there."""
    text = data.decode('utf-8', 'replace')
    u = urllib.parse.urlsplit(url)
    host = (u.hostname or '').lower()
    if host != 'api.fda.gov':
        if (host == 'fda.gov' or host.endswith('.fda.gov')) and host != 'open.fda.gov':
            return ''
        return text[:EXCERPT]
    try:
        doc = json.loads(text)
    except ValueError:
        return ''

    def scrub(x, key=None):
        if isinstance(x, dict):
            return {k: scrub(v, k) for k, v in x.items()}
        if isinstance(x, list):
            return [scrub(v, key) for v in x]
        return x if key in FDA_KEEP or key is None or not isinstance(x, str) else '<text>'
    out = {'meta': doc.get('meta'), 'results': [scrub(r) for r in (doc.get('results') or [])[:1]]} if isinstance(doc, dict) else {}
    return json.dumps(out, sort_keys=True)[:EXCERPT]


PLAIN_HOST = re.compile(r'[a-z0-9.-]+\Z')
NUMERIC_END = re.compile(r'(^|\.)(\d+|0x[0-9a-f]*)\.?\Z')  # a browser reads a numeric last label as an IPv4 address
PLAIN_PATH = re.compile(r"[A-Za-z0-9._~%/!$&'()*+,;=:@-]*\Z")  # what no URL parser rewrites
BAD_PATH = re.compile(r'%(2e|2f|5c)', re.I)  # an encoded dot, slash or backslash in the path
TAG = re.compile(r'<\s*/?\s*fetched[\s_-]*data', re.I)  # any spacing or case of the block's own tags


def url_problem(url):
    """A plain reason a URL cannot be fetched at all, or None. Never raises."""
    try:
        u = urllib.parse.urlsplit(str(url))
        port = u.port
    except ValueError as e:
        return f'{url!r} is not a valid URL ({str(e).lower()})'
    if u.scheme != 'https':
        return f'{url!r} is not https'
    if not u.hostname:
        return f'{url!r} has no host'
    if '@' in u.netloc:  # even an empty user, as in https://:@host/
        return f'{url!r} carries a user name or password'
    if port not in (None, 443):
        return f'{url!r} names port {port}; use the default https port'
    if any(c.isspace() or ord(c) < 32 or c == '\ufeff' for c in str(url)):  # U+FEFF: space to the Worker's regex
        return f'{url!r} contains spaces or control characters'
    # two URL parsers read these differently (urllib and a browser's), so the allow-list would not bind what is sent
    if '\\' in str(url) or BAD_PATH.search(u.path) or any(seg in ('.', '..') for seg in u.path.split('/')):
        return f'{url!r} contains a backslash, an encoded dot or slash, or a dot segment'
    # the same rule as the Worker (plan-core.js urlProblem): what a browser's parser would rewrite is refused here too
    if not PLAIN_HOST.match(u.hostname) or 'xn--' in u.hostname or NUMERIC_END.search(u.hostname):
        return f'{url!r} has a host that is not plain letters, digits, dots and hyphens'
    if not PLAIN_PATH.match(u.path):
        return f'{url!r} has a character in its path that must be percent-encoded'
    return None


def allowed(url, extra_hosts=()):
    if url_problem(url):
        return False
    u = urllib.parse.urlsplit(url)
    host = u.hostname.lower()
    if host in GITHUB:
        return u.path.startswith(GITHUB[host])
    return host in HOSTS or host == 'fda.gov' or host.endswith(HOST_SUFFIXES) or host in extra_hosts


class _Redirects(urllib.request.HTTPRedirectHandler):
    def __init__(self, extra_hosts):
        self.extra_hosts = extra_hosts

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not allowed(newurl, self.extra_hosts):
            raise urllib.error.URLError(f'redirect off the allow-list to {newurl}')
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _tls():
    """Verify HTTPS with certifi's CA list when present: python.org builds on macOS ship without system CAs."""
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def _live(url, extra_hosts):
    """(status, bytes, truncated, final URL after redirects). Errors become a status string; nothing raises."""
    opener = urllib.request.build_opener(_Redirects(extra_hosts), urllib.request.HTTPSHandler(context=_tls()))
    req = urllib.request.Request(url, method='GET', headers={'User-Agent': USER_AGENT})
    try:
        with opener.open(req, timeout=TIMEOUT_S) as r:
            data = r.read(CAP_BYTES + 1)
            return r.status, data[:CAP_BYTES], len(data) > CAP_BYTES, r.geturl()
    except urllib.error.HTTPError as e:
        return e.code, b'', False, url
    except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException) as e:  # InvalidURL is an HTTPException
        return f'error: {type(e).__name__}', b'', False, url


def get(run, url, extra_hosts=()):
    if client.is_dry():
        p, rec = client.next_recorded(run, 'fetches')
        if rec['url'] != url:
            raise client.ReplayMismatch(f'dry run: fetch {p.name} was {rec["url"]}, not {url}')
        return rec
    note = url_problem(url) or ('' if allowed(url, extra_hosts) else 'host not on the allow-list')
    if note:
        status, data, truncated, final = 'blocked', b'', False, url
    else:
        status, data, truncated, *final = _live(url, extra_hosts)  # a test stub may return no final URL
        final = final[0] if final else url
    rec = {'url': url, 'at': runs.now(), 'status': status, 'note': note, 'bytes': len(data), 'truncated': truncated,
           'sha256': hashlib.sha256(data).hexdigest(), 'text': _excerpt(final, data)}
    runs.write_json(runs.next_file(runs.folder(run) / 'fetches'), rec)
    return rec


def as_data(rec):
    """A fetched excerpt as a marked data block. The page cannot close the block early."""
    text = TAG.sub(lambda m: '&lt;' + m.group(0)[1:], rec['text'])
    url = rec['url'].replace('"', '%22').replace('<', '%3C')
    return f'<fetched_data url="{url}" status="{rec["status"]}">\n{text}\n</fetched_data>'
