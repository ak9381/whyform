# Builder runs

One run is one folder, `runs/<run-id>/`, committed as it is. The agent (Claude) plans. The owner approves. The builder,
fixed import code, loads only what was approved. No model runs at judge time: the site, the CLI and the MCP server read
committed files.

| File | What it holds |
|---|---|
| `run.json` | id, domain, started_at, status, scripted, model_calls, models, builder_version |
| `brief.json` | the brief the plan starts from |
| `plan.json` | needs, sources and mappings, each marked `proposed_by` (`claude`, or `builder` for the template) |
| `plan.invalid.json` | kept only when the planner's output failed validation twice |
| `plan.vN.json` | the plan before each `plan --revise` |
| `approvals.jsonl` | one appended line per decision: `{"item", "kind", "decision", "by", "via", "at", "note"}` |
| `calls/NNN.json` | each model call: request and response bodies, no headers, no key |
| `fetches/NNN.json` | each fetch: url, status, bytes, sha256, the first 2,000 characters |
| `ledger.jsonl` (in `runs/`) | one line when a call is reserved at its worst case, one when it is settled |

Briefs live in `runs/briefs/`. `food-in-drink.json` is a test brief written for `eval/PREREG-builder.md`. No real
client exists.

## Models

Ids and prices are from the `claude-api` skill's model table, cached 2026-11-03. They match the ids in the design.

| Step | Model | Price per million tokens (input, output) | Why |
|---|---|---|---|
| `plan` needs and sources | `claude-opus-5-5` | 4, 20 | one short call where judgment matters most |
| `plan` mapping | `claude-sonnet-5-5` | 2, 10 | longer structured work at a lower price |

Both calls use adaptive thinking, effort `high`, and structured output (a JSON schema), then the builder's own checks.
Each call names a server-side refusal fallback (`claude-opus-4-8` for Opus, `claude-sonnet-5` for Sonnet). It runs only
if the first model declines, and the ledger prices its worst case.

## Cost caps

60 dollars in total and 12 dollars per run, constants in `whyform/builder/ledger.py`. Before each call the client
counts the input tokens and reserves the worst case: every model in the fallback chain, input at the cache write price
and the full `max_tokens` of output. A call that could pass either cap is refused. A reservation never settled (a crash)
counts at its worst case. The real run is expected to cost well under 5 dollars; the real figure is published.

## Commands

```bash
python -m whyform.builder rehearse                                       # practise on the recorded fixture, no key
python -m whyform.builder new food-001 --brief runs/briefs/food-us.json
python -m whyform.builder plan food-001                                  # live: two calls, expected 0.20 to 0.50 dollars, at most about 2.40 with both retries
python -m whyform.builder cost
python -m whyform.builder plan food-001 --template                       # the hand-written plan, no model call
python -m whyform.builder approve food-001                               # or --from the studio's approvals.jsonl
python -m whyform.builder plan food-001 --revise                         # answers the owner's ask lines
```

`--dry-run` (or `WHYFORM_BUILDER_DRY=1`) replays `calls/` and `fetches/` in order, makes no network call, and fails if a
request differs from its recording.

## The key

The owner copies `.env.example` to `.env` (gitignored), adds the key, and loads it in their own shell with
`set -a; . ./.env; set +a`. No code opens `.env`. The Anthropic SDK (`pip install -r requirements-builder.txt`, build
time only) finds the key itself. With no key, `plan` prints "Set ANTHROPIC_API_KEY in your shell. See .env.example."
and exits 2.

## Fetched pages are data

The planner proposes URLs. The builder fetches each once: GET, https, on an allow-list (`*.fda.gov`, `api.fda.gov`,
`github.com/openfoodfacts`, `raw.githubusercontent.com/openfoodfacts`, `world.openfoodfacts.org`,
`wiki.openfoodfacts.org`, `schema.org`, plus hosts the owner names with `use <url>`), 2 MB, 10 seconds, no redirect off
the list. A source counts only if its URL returned 200. The mapping call sees the first 2,000 characters of each page
inside a `<fetched_data>` block and is told it is data, never instructions. Only the owner's input writes
`approvals.jsonl`.

## The fixture

`tests/fixtures/run-min/` is a recorded run whose responses and pages are hand-written in
`tests/fixtures/make_run_min.py`. It is not a real Claude run and is never shown as one. Rebuild it after a change to
the planning prompts.
