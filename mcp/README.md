# `@naija-ads/mcp` — Naija Ads Developer MCP Server

Connect any MCP-compatible AI coding agent (Antigravity, Claude Code, Cursor, Windsurf, Codex) to Naija Ads so your agent can look up exact format specs, scaffold framework integrations, lint your SDK usage, and test ad requests safely in `mode: "test"`.

## Setup

Add this to your MCP client configuration:

```json
{
  "mcpServers": {
    "naija-ads": {
      "command": "node",
      "args": ["/path/to/naija-ads-web-sdk/mcp/server.mjs"]
    }
  }
}
```

## Tools
- `get_format_specs` — Exact sizes, CPM floors, codecs, audio genres/moods, and viewability thresholds for `banner`, `interstitial`, `rewarded`, `audio`, and `native`.
- `generate_sdk_integration` — Scaffolds React, Next.js, Vue, or Vanilla JS/TS code with `AdTheme` tokens and cleanup hooks.
- `lint_sdk_integration` — Catches missing `destroy()`, mixed banner layouts, unverified rewards, hardcoded `live` mode, and invalid refresh intervals.
- `test_ad_request` — Sends a safe `mode: "test"` request to `/v1/ads/request` to verify credentials and placement wiring without touching money or ledger tables.

## Resources
- `naija-ads://sdk-design` — Full `docs/SDK_DESIGN.md`
- `naija-ads://community-sdks` — Full `COMMUNITY_SDKS.md`
- `naija-ads://formats` — Canonical format specs JSON
