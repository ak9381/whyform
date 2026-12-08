"""Fetch the source snapshots once into data/sources/ and record them in data/sources.lock.json. Needs the network.

  python scripts/fetch_sources.py                 fetch every source
  python scripts/fetch_sources.py off             fetch one (ids: off, fda, vt; vt reads a local clone set in WHYFORM_VT)
  python scripts/fetch_sources.py --verify        recompute every sha256 offline and compare with the lock
  python scripts/fetch_sources.py --fda           re-fetch the pinned openFDA query into its gitignored path, check its
                                                  sha256 against the lock, re-derive and check the derived file; the
                                                  lock is not changed

The build never fetches: it reads the committed snapshots and verifies them against the lock. openFDA's verbatim records
hold free text and are never committed; only the derived file is (whyform/sources.py derive()).
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from whyform import sources  # noqa: E402


def main(argv):
    if argv == ['--verify']:
        try:
            lock = sources.verify()
        except ValueError as e:
            raise SystemExit(str(e)) from None
        for e in lock:
            print(f'ok {e["id"]}: {e["file"]}, {e["bytes"]:,} bytes, sha256 {e["sha256"]}')
        return
    if argv == ['--fda']:
        try:
            e = sources.refetch_fda()
        except ValueError as err:
            raise SystemExit(str(err)) from None
        print(f'ok fda: data/sources/{e["file"]} (gitignored) has the locked sha256 {e["sha256"]}; '
              f'data/sources/{e["derived"]["file"]} re-derived, sha256 {e["derived"]["sha256"]}')
        return
    for sid in argv or list(sources.SOURCES):
        if sid not in sources.SOURCES:
            raise SystemExit(f'unknown source {sid!r}; sources: {", ".join(sources.SOURCES)}')
        e = sources.fetch(sid)
        print(f'saved data/sources/{e["file"]}: {e["bytes"]:,} bytes, sha256 {e["sha256"]}')


if __name__ == '__main__':
    main(sys.argv[1:])
