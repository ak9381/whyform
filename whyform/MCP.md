# Whyform MCP server

Hosted, no install: `https://whyform-mcp.told-you-so.workers.dev/mcp` (streamable HTTP). Client setup, tools and limits: `results/DETAILS.md`, "Use the live MCP endpoint".

`python -m whyform.mcp` speaks MCP over stdio (newline-delimited JSON-RPC 2.0, protocol `2025-06-18`). No API key, no network.

Tools: `grow`, `plan_page`, `edit_fact`, `change_recipe`, `why`, `approve_line`, `set_taste`, `cypher` (read-only: queries with CREATE, INSERT, MERGE, SET, DELETE, REMOVE, DROP, LOAD, CALL or FOREACH are refused; words inside a string literal or a comment do not count, and every query runs in a transaction that is rolled back, so nothing it does is kept). Malformed messages, unknown tools and arguments that do not fit a tool's schema get a JSON-RPC error (-32600, -32601 or -32602), and the server keeps serving.

The hosted server has six tools: `products`, `grow`, `edit_fact`, `change_recipe`, `why` and a read-only `cypher`. Its edits are what-ifs and nothing is kept. `products` is hosted only; `plan_page`, `approve_line` and `set_taste` are local only.

## Store

- `WHYFORM_RL`: path to the store. Default: `whyform.rl` at the repo root.
- By default the server copies the store to a temp folder at startup and works on the copy, so edits last only for the session and the committed file is never touched. Relate rewrites a store file even on reads.
- `WHYFORM_WRITE=1`: work on the store itself and keep edits.

## Claude Code

```bash
claude mcp add whyform -- /path/to/whyform/.venv/bin/python -m whyform.mcp
```

Run it from the repo folder, or set `WHYFORM_RL` and `PYTHONPATH` to the repo (see below).

## Claude Desktop

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "whyform": {
      "command": "/path/to/whyform/.venv/bin/python",
      "args": ["-m", "whyform.mcp"],
      "env": {
        "PYTHONPATH": "/path/to/whyform",
        "WHYFORM_RL": "/path/to/whyform/whyform.rl"
      }
    }
  }
}
```

## Try it by hand

```bash
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"change_recipe","arguments":{"product":"daybreak-bar","action":"swap","ingredient":"en:coconut-oil","with":"en:ghee"}}}' \
  | python -m whyform.mcp
```
