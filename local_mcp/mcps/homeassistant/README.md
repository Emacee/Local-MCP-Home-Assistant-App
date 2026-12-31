# Home Assistant (ha-mcp)

Passes on the [Home Assistant MCP Server](https://github.com/homeassistant-ai/ha-mcp) app as it is, behind Local MCP's sign-in. Nothing is built or copied here. The ha-mcp app runs on its own, and Local MCP connects to it over Streamable HTTP (`core/remote.mjs`), at the address in the `url` option.

Every tool is on one address, `/homeassistant/all/mcp`, and keeps ha-mcp's own hints (`readOnlyHint`, `destructiveHint`). Which tools there are is set in ha-mcp itself.

**In this folder:**
- `mcp.mjs`: the address and the connection test;
- `source.yaml`: where ha-mcp comes from.

[scripts/homeassistant.test.mjs](../../../scripts/homeassistant.test.mjs) checks that the secret path is redacted.
