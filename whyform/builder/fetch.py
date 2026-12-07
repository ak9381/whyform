"""GET only, https only, on an allow-list of hosts, 2 MB cap, 10 s timeout, a generic user agent, no redirect off the
list. Each fetch is logged to fetches/NNN.json and replays in a dry run. Fetched text is untrusted data: it reaches the
model only inside a marked data block."""
import hashlib, re, urllib.error, urllib.parse, urllib.request
from . import client, runs

HOSTS = ('api.fda.gov', 'world.openfoodfacts.org', 'wiki.openfoodfacts.org', 'schema.org')
HOST_SUFFIXES = ('.fda.gov',)
GITHUB = {'github.com': '/openfoodfacts/', 'raw.githubusercontent.com': '/openfoodfacts/'}
CAP_BYTES = 2 * 1024 * 1024
TIMEOUT_S = 10
USER_AGENT = 'whyform-builder/1.0'
EXCERPT = 2000


def allowed(url, extra_hosts=()):
    u = urllib.parse.urlsplit(url)
    host = (u.hostname or '').lower()
    if u.scheme != 'https' or u.username or u.password or u.port not in (None, 443) or not host:
        return False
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


def _live(url, extra_hosts):
    """(status, bytes, truncated). Errors become a status string; nothing raises."""
    opener = urllib.request.build_opener(_Redirects(extra_hosts))
    req = urllib.request.Request(url, method='GET', headers={'User-Agent': USER_AGENT})
    try:
        with opener.open(req, timeout=TIMEOUT_S) as r:
            data = r.read(CAP_BYTES + 1)
            return r.status, data[:CAP_BYTES], len(data) > CAP_BYTES
    except urllib.error.HTTPError as e:
        return e.code, b'', False
    except (urllib.error.URLError, OSError, ValueError) as e:
        return f'error: {type(e).__name__}', b'', False


def get(run, url, extra_hosts=()):
    if client.is_dry():
        p, rec = client.next_recorded(run, 'fetches')
        if rec['url'] != url:
            raise client.ReplayMismatch(f'dry run: fetch {p.name} was {rec["url"]}, not {url}')
        return rec
    if allowed(url, extra_hosts):
        status, data, truncated = _live(url, extra_hosts)
    else:
        status, data, truncated = 'blocked', b'', False
    rec = {'url': url, 'at': runs.now(), 'status': status, 'bytes': len(data), 'truncated': truncated,
           'sha256': hashlib.sha256(data).hexdigest(), 'text': data.decode('utf-8', 'replace')[:EXCERPT]}
    runs.write_json(runs.next_file(runs.folder(run) / 'fetches'), rec)
    return rec


def as_data(rec):
    """A fetched excerpt as a marked data block. The page cannot close the block early."""
    text = re.sub(r'<(/?)fetched_data', r'<\1fetched-data', rec['text'], flags=re.I)
    url = rec['url'].replace('"', '%22')
    return f'<fetched_data url="{url}" status="{rec["status"]}">\n{text}\n</fetched_data>'
