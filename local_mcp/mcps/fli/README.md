# Fli

Search flights, cheapest dates and destinations on Google Flights. Read only, no account needed.

**Source:** [Fli](https://github.com/punitarani/fli) by Punit Arani, MIT. Used at the commit in [source.yaml](source.yaml), with one change: [build.sh](build.sh) makes it import `FastMCP` from the MCP SDK instead of the separate `fastmcp` package. The tools, prompts, resource and results are the same, and it takes about 20 MB less memory. If a new version of the source changes that import, the build stops, so the weekly update shows it instead of silently dropping the change. Licence: [upstream/](upstream/).

**In this folder:** `mcp.mjs` (settings and which tools are offered), `build.sh`.

Not affiliated with the author of Fli or with Google.
