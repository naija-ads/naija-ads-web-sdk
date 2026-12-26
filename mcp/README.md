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

## Prompts (guided playbooks)
These surface in your agent/client (usually as slash-commands) and orchestrate the tools above into a full workflow, so your agent integrates the SDK correctly on the first pass.
- `integrate_naija_ads` — End-to-end "add this format to my app" playbook (args: `framework`, `format`, `app_id`, `placement_id`). Walks install → `get_format_specs` → `generate_sdk_integration` → cleanup → `lint_sdk_integration` → `test_ad_request`, with the SDK invariants (server-decided rewards, paint-attested impressions, event ordering, public `APP_ID`, test mode) stated up front.
- `debug_naija_ads_integration` — Diagnose a broken or silent integration from a symptom or `NaijaAdsError.code` (args: `symptom`, `error_code`), mapping the error taxonomy to concrete fixes and the lint/test tools.

## Resources
- `naija-ads://sdk-design` — Full `docs/SDK_DESIGN.md`
- `naija-ads://community-sdks` — Full `COMMUNITY_SDKS.md`
- `naija-ads://formats` — Canonical format specs JSON
