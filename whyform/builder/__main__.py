"""The Whyform builder CLI. Claude plans; the owner approves; fixed import tools load.

  python -m whyform.builder new food-001 --brief runs/briefs/food-us.json   start a run
  python -m whyform.builder plan food-001              Claude plans (live: needs ANTHROPIC_API_KEY in your shell)
  python -m whyform.builder plan food-001 --revise     one more planning call that answers the owner's asks
  python -m whyform.builder plan food-001 --template   the hand-written plan, no model call
  python -m whyform.builder approve food-001           decide on each source and mapping
  python -m whyform.builder approve food-001 --from approvals.jsonl   record the studio's file
  python -m whyform.builder rehearse                   practise plan and approve on a recorded run, no key
  python -m whyform.builder cost                       dollars and tokens from runs/ledger.jsonl
  --dry-run (or WHYFORM_BUILDER_DRY=1) replays recorded calls and fetches and makes no network call.
"""
import argparse, builtins, pathlib, shutil, sys, tempfile
from . import client, gate, ledger, plan, runs

LIVE = ('python -m whyform.builder new food-001 --brief runs/briefs/food-us.json',
        'python -m whyform.builder plan food-001',
        'python -m whyform.builder cost')


def rehearse():
    fixture = runs.ROOT / 'tests' / 'fixtures' / 'run-min'
    tmp, saved = pathlib.Path(tempfile.mkdtemp()), runs.RUNS
    try:
        runs.RUNS = tmp
        shutil.copytree(fixture, tmp / 'run-min')
        (tmp / 'run-min' / 'plan.json').unlink()
        client.DRY = True
        print('Rehearsal on the recorded fixture run (hand-written responses, not a real Claude run). No key, no network.\n')
        p = plan.plan('run-min')
        print(f'plan: {len(p["needs"])} needs, {sum(len(n["sources"]) for n in p["needs"])} sources, '
              f'models {p["models"]}. Same bytes as the recording: '
              f'{(tmp / "run-min" / "plan.json").read_bytes() == (fixture / "plan.json").read_bytes()}\n')
        if sys.stdin.isatty():
            gate.approve('run-min', scripted=True)
        else:
            real = builtins.input
            builtins.input = lambda prompt='': print(prompt + 'approve') or 'approve'
            try:
                gate.approve('run-min', scripted=True)
            finally:
                builtins.input = real
        print('\nRehearsal done. Nothing in runs/ changed. The live commands, after loading your key in this shell:')
        for c in LIVE:
            print('  ' + c)
    finally:
        runs.RUNS = saved
        client.reset()
        shutil.rmtree(tmp)


def cost():
    rows = ledger.summary()
    for (run, step, model), s in sorted(rows.items()):
        print(f'{run}  {step}  {model}  calls {s["calls"]}  in {s["input_tokens"]}  out {s["output_tokens"]}  '
              f'cache {s["cache_tokens"]}  ${s["usd"]:.4f}')
    print(f'Total ${ledger.spent():.4f} of the ${ledger.CAP_TOTAL_USD:.0f} cap (unsettled calls count at worst case). '
          f'Prices from {ledger.PRICES_DATE}.')


def main(argv=None):
    ap = argparse.ArgumentParser(prog='python -m whyform.builder', description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('step', choices=('new', 'plan', 'approve', 'rehearse', 'cost'))
    ap.add_argument('run', nargs='?')
    ap.add_argument('--brief')
    ap.add_argument('--template', action='store_true')
    ap.add_argument('--revise', action='store_true')
    ap.add_argument('--from', dest='from_file')
    ap.add_argument('--scripted', action='store_true', help='tests only; flags the run')
    ap.add_argument('--dry-run', action='store_true')
    a = ap.parse_args(argv)
    if a.dry_run:
        client.DRY = True
    if a.step in ('new', 'plan', 'approve') and not a.run:
        ap.error(f'{a.step} needs a run id')
    try:
        if a.step == 'new':
            if not a.brief:
                ap.error('new needs --brief')
            runs.create(a.run, a.brief)
            print(f'Run {a.run} created in runs/{a.run}/.')
        elif a.step == 'plan':
            p = plan.template(a.run) if a.template else plan.plan(a.run, revise=a.revise)
            n = sum(len(x['sources']) for x in p['needs'])
            print(f'plan.json written: {len(p["needs"])} needs, {n} sources, {gate.label(runs.read(a.run), p)}.')
        elif a.step == 'approve':
            gate.approve(a.run, from_file=a.from_file, scripted=a.scripted)
        elif a.step == 'rehearse':
            rehearse()
        else:
            cost()
    except (ValueError, plan.PlanFailed, ledger.BudgetExceeded, client.ReplayMismatch) as e:
        print(e)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
