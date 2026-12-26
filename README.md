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
| [Deals](local_mcp/mcps/deals/) | yes | – | written for this app, prices from [Checkjebon](https://github.com/supermarkt/checkjebon) | MIT |
| [IKEA](local_mcp/mcps/ikea/) | yes | – | [ikea-mcp](https://github.com/taejin5314/ikea-mcp) by taejin5314 | MIT |
| [ESPHome](local_mcp/mcps/esphome/) | yes | optional | [ESPHome Device Builder](https://github.com/esphome/device-builder) by ESPHome; not included, runs as its own app | Apache-2.0 |

## Install

1. Home Assistant → **Settings → Apps → App store → ⋮ → Repositories**, add `https://github.com/Emacee/Local-MCP-Home-Assistant-App`.
2. Install **Local MCP**, fill in the **Configuration** tab and start it.
3. Follow [DOCS.md](local_mcp/DOCS.md) to connect a client.

Passwords, cookies and API keys are only entered in Home Assistant. None belong in this repository.

## How the MCPs stay apart

- Every MCP runs as its own Linux user with its own private folder. It gets only its own settings.
- The process with the network port knows no credentials. It passes a request on to one MCP over a socket that the other MCPs can't open.
- A sign-in is valid for one address, such as `picnic/read`, and useless on every other.
- Only ESPHome needs Home Assistant itself. It gets no token: a separate process holds it and can call nothing but the ESPHome tools.
- Requests are stateless: nothing is remembered between requests or clients.

## Memory

An MCP that isn't used for `idle_minutes` stops completely and starts again at the next request. Clients can still connect and see its tools: the list is kept from its last run. See [sleep.mjs](local_mcp/core/sleep.mjs).

[scripts/smoke.mjs](scripts/smoke.mjs) tests all of this on the built image, for every change.

They do share one container, so this is weaker than a separate app per MCP against a flaw in the Linux kernel itself.

## Updates of the sources

Every Monday a [workflow](.github/workflows/check-sources.yml) compares each `source.yaml` with its source. Something new is built, tested and proposed in a pull request. Home Assistant offers the update after you merge it. A new tool stays hidden until it is added to the `mcp.mjs` of that MCP; NL-Gov is the exception, where tools the source marks as read-only appear by themselves.

## Adding an MCP

1. Make `local_mcp/mcps/<id>/` with `source.yaml`, `build.sh`, `mcp.mjs`, `README.md` and `upstream/` (licence).
2. Add the id to `core/registry.mjs`, a build stage and a user with a new number to the `Dockerfile`, and options to `config.yaml` and `translations/`.
   An MCP you write yourself needs no `build.sh`, `upstream/` or build stage: set `included: false` in `source.yaml` and give `mcp.mjs` a `local` module, as in [autoparts](local_mcp/mcps/autoparts/). It then runs inside its worker, which takes less memory.
   When the source needs an argument filled in before a call, such as the default country of [IKEA](local_mcp/mcps/ikea/), give `mcp.mjs` a `prepare(name, args, options)` that returns the arguments to send.
3. Extend `scripts/smoke.mjs`, raise the version and add a changelog entry.

The app's own code is MIT; see [NOTICE](NOTICE) for the projects it includes.
