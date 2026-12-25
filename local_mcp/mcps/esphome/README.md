# ESPHome

Devices, YAML configuration, logs and firmware of [ESPHome Device Builder](https://github.com/esphome/device-builder).

**Source:** the MCP server is part of ESPHome Device Builder (ESPHome, Apache-2.0), which you run as an app of its own. Nothing of it is copied into this app.

**In this folder:** `mcp.mjs` (permissions and which tools read or write), `server.mjs` (passes messages on to Home Assistant), `source.yaml`.

**Access:** calling Home Assistant takes this app's Supervisor token. The ESPHome MCP doesn't get it: a separate process, [bridge.mjs](../../core/bridge.mjs), holds the token and can only call the ESPHome tool set. `secrets.yaml` can't be read through this app; YAML with a password typed directly in it can.

Not affiliated with ESPHome or the Open Home Foundation.
