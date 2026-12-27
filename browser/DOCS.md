# Local MCP Browser

A shared Chromium for the MCPs of Local MCP that need a real browser (now Chrono24). It has no address outside Home Assistant: only other apps reach it, on Home Assistant's internal network, and only with its `access_token`.

## Set up

1. Start this app. It generates an `access_token` in **Configuration**.
2. Local MCP asks for it by itself and saves it as `browser_token`. This app gives the token only to a request from Local MCP's own container, and only once per token; any other request gets 403.

To pair again, for example after reinstalling Local MCP, clear `access_token` here and `browser_token` in Local MCP, and restart both. You can also copy the token to `browser_token` by hand.

## How it runs

- Every MCP gets a Chromium of its own, running as a user of its own. Over the browser's control protocol a program sees everything in its browser; with a browser each, one MCP can't see the pages or cookies of another, such as your Marktplaats session. Local MCP gives each MCP only the key to its own Chromium, derived from `access_token`.
- A Chromium starts at the first request of its MCP and stops when that MCP has not been connected for `idle_minutes` (default 3). Asleep, the app takes about 20 MB; each Chromium with one page open about 200–250 MB.
- Every start has a fresh, empty profile. Cookies belong to the MCP that uses them and are kept in that MCP's own folder in Local MCP.
- `headless` off (the default) runs Chromium with a window on a virtual screen, which passes more bot checks. Switch it on to save some memory.
- Chromium runs as its own user and draws without a GPU (WebGL too, with its software renderer).

## Options

| Option | Default | |
|---|---|---|
| `access_token` | generated | After a change, clear `browser_token` in Local MCP so it asks for the new one. |
| `idle_minutes` | 3 | Minutes without a connection before Chromium stops. |
| `headless` | off | Run without a window. |
| `log_level` | info | `debug` also shows Chromium's own output. |
