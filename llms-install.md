# Installing the Proofite MCP server

This file is for an AI agent setting the server up on the user's behalf. Two ways;
prefer the first.

## 1. Remote server (recommended — nothing to install)

Ask the user for their Proofite API key. They create it in about ten seconds at
<https://proofite.com/app/settings> → **Connections** → *Create key*. It looks like
`pfk_live_...` and is shown only once. Suggest a read-only key if they only want the
assistant to read.

Then add:

```json
{
  "mcpServers": {
    "proofite": {
      "type": "http",
      "url": "https://proofite.com/mcp",
      "headers": { "Authorization": "Bearer THE_KEY" }
    }
  }
}
```

## 2. stdio bridge (for clients that do not speak HTTP)

Requires Node 18+. Nothing to build or clone:

```json
{
  "mcpServers": {
    "proofite": {
      "command": "npx",
      "args": ["-y", "proofite-mcp"],
      "env": { "PROOFITE_API_KEY": "THE_KEY" }
    }
  }
}
```

## Verifying it works

Call `get_account`. It returns the plan, the number of sources and the time of the next
briefing. If the key is missing or wrong the server answers `401` with a message saying
where to create one — no guessing needed.

## Notes

- A Proofite account is required (free trial, no card).
- Read-only keys are enforced by the server: with one, every write tool returns an
  explanatory error instead of changing anything.
- Changes apply from the next briefing, never retroactively. Say so when reporting back.
