# Local MCP Browser

A shared Chromium for the MCPs of Local MCP that need a real browser (now Chrono24). It has no address outside Home Assistant: only other apps reach it, on Home Assistant's internal network, and only with its `access_token`.

## Set up

1. Start this app. It generates an `access_token` in **Configuration**.
2. Copy it to `browser_token` in the configuration of **Local MCP**, and restart Local MCP.

## How it runs

- Chromium starts at the first request of an MCP and stops when no MCP has been connected for `idle_minutes` (default 3). Asleep, the app takes about 20 MB; with one page open about 200–250 MB.
- Every start has a fresh, empty profile. Cookies belong to the MCP that uses them and are kept in that MCP's own folder in Local MCP.
- `headless` off (the default) runs Chromium with a window on a virtual screen, which passes more bot checks. Switch it on to save some memory.
- Chromium runs as its own user and draws without a GPU (WebGL too, with its software renderer).

## Options

| Option | Default | |
|---|---|---|
| `access_token` | generated | Changing it locks out Local MCP until you copy the new one there. |
| `idle_minutes` | 3 | Minutes without a connection before Chromium stops. |
| `headless` | off | Run without a window. |
| `log_level` | info | `debug` also shows Chromium's own output. |
