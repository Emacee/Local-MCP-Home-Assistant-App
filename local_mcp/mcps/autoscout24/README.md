# AutoScout24

Search cars on [AutoScout24](https://www.autoscout24.nl), read a full advertisement, compare prices and look up dealers. Read only, no account needed. `market` picks the country.

**Source:** [autoscout24-mcp](https://github.com/adambenhassen/autoscout24-mcp) by Adam Benhassen. Used unmodified at the commit in [source.yaml](source.yaml).

**Licence:** none published. The source's README links to a `LICENSE` file that doesn't exist, so no code of it is in this repository; the app fetches it from the source when it is built. Don't publish a built image with this MCP in it until the author adds a licence.

**In this folder:** `mcp.mjs` (which tools are offered), `build.sh`.

The source can fall back on a browser (Camoufox) when AutoScout24 blocks plain requests. That browser is left out: it takes over 2 GB and doesn't run on Alpine. After a block the MCP waits 10 minutes. Its error message then advises installing camoufox; ignore that.

Unofficial: it reads AutoScout24's public pages. Listings name their sellers, so use it for your own searches and not to collect data. Not affiliated with the author or with AutoScout24.
