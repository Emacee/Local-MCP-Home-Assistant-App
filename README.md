<img src="assets/logo.svg" alt="" width="96">

# Local MCP for Home Assistant

One Home Assistant app for all your MCP servers. Switch each one on in the app's configuration; Claude, Hermes and other clients get a separate **read** and **write** address per MCP.

| MCP | Read | Write | Source | Licence |
|---|---|---|---|---|
| [NL-Gov](local_mcp/mcps/nlgov/) | yes | – | [NL-GOV-MCP](https://github.com/WAINUTAI/NL-GOV-MCP) by WAINUT B.V. | Apache-2.0 |
| [Marktplaats](local_mcp/mcps/marktplaats/) | yes | optional | [marktplaats-mcp](https://github.com/jasp-nerd/marktplaats-mcp) by jasp-nerd | MIT |
| [Picnic](local_mcp/mcps/picnic/) | yes | optional | [mcp-picnic](https://github.com/ivo-toby/mcp-picnic) by Ivo Toby | MIT |
| [Fli](local_mcp/mcps/fli/) (flights) | yes | – | [Fli](https://github.com/punitarani/fli) by Punit Arani | MIT |
| [Tweakers Pricewatch](local_mcp/mcps/pricewatch/) | yes | – | [tweakers-mcp](https://github.com/rleroi/tweakers-mcp) by Ramses Leroi | MIT |
| [Tweakers Vraag & Aanbod](local_mcp/mcps/aanbod/) | yes | – | [tweakers-aanbod-mcp](https://github.com/frankwiersma/tweakers-aanbod-mcp) by Frank Wiersma | MIT |
| [AutoScout24](local_mcp/mcps/autoscout24/) | yes | – | [autoscout24-mcp](https://github.com/adambenhassen/autoscout24-mcp) by Adam Benhassen | none published |
| [Car parts](local_mcp/mcps/autoparts/) | yes | – | written for this app | MIT |
| [Tyres](local_mcp/mcps/tyres/) | yes | – | written for this app | MIT |
| [DIY shops](local_mcp/mcps/diy/) | yes | – | written for this app; Hornbach needs the browser app | MIT |
| [Solar](local_mcp/mcps/solar/) | yes | – | written for this app | MIT |
| [Clothing](local_mcp/mcps/fashion/) | yes | – | written for this app; Zalando, Uniqlo and Suitsupply need the browser app | MIT |
| [Deals](local_mcp/mcps/deals/) | yes | – | written for this app, prices from [Checkjebon](https://github.com/supermarkt/checkjebon) | MIT |
| [IKEA](local_mcp/mcps/ikea/) | yes | – | [ikea-mcp](https://github.com/taejin5314/ikea-mcp) by taejin5314 | MIT |
| [Airbnb](local_mcp/mcps/airbnb/) | yes | – | [mcp-server-airbnb](https://github.com/openbnb-org/mcp-server-airbnb) by OpenBnB | MIT |
| [Chrono24](local_mcp/mcps/chrono24/) | yes | optional | [chrono24-mcp](https://github.com/samiashi/chrono24-mcp) by Sami El Achi; needs the browser app | MIT |
| [Genius](local_mcp/mcps/genius/) | yes | – | written for this app, on the [Genius API](https://docs.genius.com); tools after [genius-mcp](https://github.com/jchoi2x/genius-mcp) by jchoi2x | MIT |
| [RDW](local_mcp/mcps/rdw/) | yes | – | [RDW-MCP](https://github.com/jodur/RDW-MCP) by jodur, on the RDW's open data | MIT |
| [ESPHome](local_mcp/mcps/esphome/) | yes | optional | [ESPHome Device Builder](https://github.com/esphome/device-builder) by ESPHome; not included, runs as its own app | Apache-2.0 |
| [Home Assistant](local_mcp/mcps/homeassistant/) | yes | optional | [ha-mcp](https://github.com/homeassistant-ai/ha-mcp) by homeassistant-ai; not included, runs as its own app | MIT |

## Install

1. In Home Assistant, open **Settings → Apps → App store → ⋮ → Repositories** and add `https://github.com/Emacee/Local-MCP-Home-Assistant-App`.
2. Install **Local MCP**, switch on the MCPs you want in the **Configuration** tab, and start the app.
3. Connect a client as described in [DOCS.md](local_mcp/DOCS.md). It includes a complete example of a public address with Cloudflare Zero Trust.

Chrono24 only answers a real browser. For it, also install and start **Local MCP Browser** from the same repository; Local MCP gets the browser's token by itself. The browser starts when an MCP needs it and stops after a few idle minutes. See [browser](browser/).

Passwords, cookies and API keys are entered in Home Assistant only. They never go into this repository, an issue or a pull request.

## How the MCPs are kept apart

- Every MCP runs as its own Linux user with its own private folder, and gets only its own settings.
- The process that listens on the network holds no credentials. It passes each request to one MCP over a socket that the other MCPs can't open.
- A sign-in is valid for one address, such as `picnic/read`, and is useless on every other address.
- Only ESPHome talks to Home Assistant itself. It gets no token: a separate process holds the token and can call nothing but the ESPHome tools.
- An MCP that uses the browser app gets a Chromium of its own there, as a user of its own, and only the key to that one. So Chrono24's code can't see your Marktplaats session.
- Requests are stateless: nothing is kept between requests or clients.

All MCPs share one container. That is weaker than a separate app per MCP against a flaw in the Linux kernel itself.

[scripts/smoke.mjs](scripts/smoke.mjs) checks all of this on the built image for every change.

## Memory use

An MCP that isn't used for `idle_minutes` stops completely and starts again at the next request, which takes a few seconds. Clients can still connect and see its tools in the meantime, because the tool list of its last run is kept. See [sleep.mjs](local_mcp/core/sleep.mjs).

An MCP written in Node runs inside its worker, not as a second process, and uses the worker's copy of the MCP SDK. The source is not changed: [hooks.mjs](local_mcp/core/hooks.mjs) gives its `StdioServerTransport` an in-memory channel to the worker. See [inprocess.mjs](local_mcp/core/inprocess.mjs). Python and Go sources run as a child process of their worker.

## Updates of the included sources

Each MCP that comes from another project is built from the exact commit in its `source.yaml`. Every Monday a [workflow](.github/workflows/check-sources.yml) checks those projects for changes. When one has changed, the workflow builds and tests the new version and opens a pull request. Once that pull request is reviewed and merged, Home Assistant offers the new version of the app as an update.

A tool that a source adds stays hidden until it is listed in that MCP's `mcp.mjs`, so an update never adds tools unseen. NL-Gov is the exception: its new tools appear by themselves when the source marks them as read-only.

## Adding an MCP

Contributions are welcome. An MCP is a folder under `local_mcp/mcps/<id>/`:

1. **An MCP from another project:** add `source.yaml` (project, commit, licence), `build.sh`, `mcp.mjs`, `README.md`, and `upstream/` with the project's licence. Add a build stage to the `Dockerfile` and the project to [NOTICE](NOTICE).
   **An MCP written for this app:** set `included: false` in `source.yaml` and give `mcp.mjs` a `local` module, as in [autoparts](local_mcp/mcps/autoparts/). It then runs inside its worker without a process of its own, which takes less memory.
2. Add the id to `core/registry.mjs`, a user with a new number to the user list in the `Dockerfile`, and the options to `config.yaml` and `translations/`.
   A Node source that talks over stdio gets `entry` in `mcp.mjs` in place of `command`, so it runs inside its worker; leave the MCP SDK out of its bundle (`--external:@modelcontextprotocol/sdk`), as in [IKEA](local_mcp/mcps/ikea/build.sh).
3. When the source needs an argument filled in before a call, such as the default country of [IKEA](local_mcp/mcps/ikea/), give `mcp.mjs` a `prepare(name, args, options)` that returns the arguments to send.
4. Extend `scripts/smoke.mjs`, raise the version in `config.yaml` and add an entry to the [changelog](local_mcp/CHANGELOG.md).

## Licence

The app's own code is MIT; see [NOTICE](NOTICE) for the projects it includes.
