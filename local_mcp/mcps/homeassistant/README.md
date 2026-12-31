# Home Assistant (ha-mcp)

Passes on the MCP server of the [Home Assistant MCP Server](https://github.com/homeassistant-ai/ha-mcp) app, behind Local MCP's sign-in. Nothing is built or copied here. The ha-mcp app runs on its own, and Local MCP connects to it over Streamable HTTP (`core/remote.mjs`), at the address in the `url` option.

Each ha-mcp tool sets `readOnlyHint`. A tool with `true` goes to the read address. A tool with `false` goes to the write address, but only when `allow_write` is on. A tool without the hint is withheld.

**In this folder:**
- `mcp.mjs`: the address, the classification and the connection test;
- `source.yaml`: where ha-mcp comes from.

[scripts/homeassistant.test.mjs](../../../scripts/homeassistant.test.mjs) tests the classification and checks that the secret path is redacted.
