# RDW

Everything the open data of the RDW (Rijksdienst voor het Wegverkeer) knows about a Dutch number plate. Read only, no account needed.

**Source:** [RDW-MCP](https://github.com/jodur/RDW-MCP) by jodur (MIT), the commit in `source.yaml`. `build.sh` compiles it unchanged and bundles it into one file. It runs inside its worker and uses the worker's MCP SDK. The source's HTTP mode is left out: Express points at a stub ([express-stub.mjs](express-stub.mjs)), which saves 1 MB.

| Tool | What it does |
|---|---|
| `rdw-license-plate-lookup` | the vehicle and its specifications, fuel and emissions, axles and body, APK history, registration dates, defects found at inspections, open recalls |

It asks seven RDW datasets on opendata.rdw.nl at once, the histories capped at the last 10 entries. The RDW's open data holds no owner names.

**Limits:** when opendata.rdw.nl can't be reached, the source answers "No vehicle found" rather than an error. NL-Gov's `rdw_open_data_search` searches the same open data more freely, for example by make and model.
