"""Rebuild tests/fixtures/run-refs/: a recorded references step whose model response is hand-written here. It is not a
real Claude run. Run it after a change to the references prompt or to data/sections/slice.json (the catalogue is part
of the recorded request): python tests/fixtures/make_run_refs.py"""
import json, pathlib, shutil, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from whyform.builder import client, references, runs  # noqa: E402

AT = '2026-12-10T00:00:00Z'
ANSWER = {'picked': [
    {'section': 'allbirds-tree-runners:3', 'why': 'A product hero with the offer beside a gallery fits one snack bar sold on its own page.'},
    {'section': 'glossier-boy-brow:5', 'why': 'A review summary with a star rating is proof a shopper reads before trying a new bar.'},
    {'section': 'mamaearth:9', 'why': 'A short row of credential marks suits certifications and allergen-free marks on food.'},
    {'section': 'glossier-boy-brow:21', 'why': 'A small risk-reversal block near the price answers the worry about buying a full box.'},
    {'section': 'allbirds-tree-runners:9', 'why': 'Two stat tiles beside an image can carry the two numbers a bar leads with.'}],
    'rejected': [{'industry': 'crypto', 'why': 'Trading dashboards and token tables have no job on a snack bar page.'},
                 {'industry': 'security_infra', 'why': 'Code blocks and compliance grids do not fit a food shopper.'}]}


def main():
    d = ROOT / 'tests' / 'fixtures' / 'run-refs'
    shutil.rmtree(d, ignore_errors=True)
    saved, runs.RUNS = runs.RUNS, d.parent
    try:
        brief = runs.read_json(ROOT / 'runs' / 'briefs' / 'food-us.json')
        runs.write_json(d / 'brief.json', brief)
        runs.write_json(d / 'run.json', {'id': 'run-refs', 'domain': brief['domain'], 'started_at': AT, 'status': 'new',
                                         'scripted': False, 'model_calls': 1, 'models': [references.MAPPING_MODEL],
                                         'builder_version': runs.BUILDER_VERSION,
                                         'fixture': 'hand-written responses; not a real Claude run'})
        request = client.body(references.MAPPING_MODEL, references.SYSTEM,
                              [{'role': 'user', 'content': references.user_text('run-refs')[0]}],
                              max_tokens=references.MAX_TOKENS, output_schema=references.SCHEMA, effort='low')
        runs.write_json(d / 'calls' / '001.json', {
            'step': references.STEP, 'at': AT, 'counted_input_tokens': 24000, 'request': request,
            'response': {'id': 'msg_fixture_001', 'type': 'message', 'role': 'assistant', 'model': references.MAPPING_MODEL,
                         'content': [{'type': 'text', 'text': json.dumps(ANSWER)}], 'stop_reason': 'end_turn',
                         'usage': {'input_tokens': 24000, 'output_tokens': 400}}})
        r = references.references('run-refs', dry=True)
        print(f'run-refs: {len(r["picked"])} picked, {len(r["rejected"])} set aside')
    finally:
        runs.RUNS = saved
        client.reset()


if __name__ == '__main__':
    main()
