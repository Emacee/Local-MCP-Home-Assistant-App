# Tyres

Compares tyre prices of Dutch web shops. Read only, no account needed. Car parts are in [their own MCP](../autoparts/).

| Tool | Shops |
|---|---|
| `search_tyres`: by size and season, optionally brand and model | Autobandenmarkt, BandenConcurrent, Euromaster |

**Source:** written for this app (MIT). It runs inside its worker, without a process or package of its own.

**In this folder:** `mcp.mjs` (which tools are offered), `server.mjs` (the tool), `shops.mjs` (one reader per shop). Fetching and the text helpers are shared with the [car parts MCP](../autoparts/). [scripts/tyres.test.mjs](../../../scripts/tyres.test.mjs) tests the readers on pieces of the real pages.

**How it treats the shops:** it asks only what you ask, one request at a time per shop with a pause in between, keeps answers for 10 minutes, says in its user agent what it is, and leaves a shop alone for 10 minutes after a refusal. It stays out of what a shop's robots.txt closes.

**Limits**

- A tyre list is only the first page by price (7 to 28 tyres). Give a brand to find a particular tyre.
- Autobandenmarkt and Euromaster give an EAN, BandenConcurrent doesn't.
- The load and speed index (such as 91V) are shown but not checked against the car.

Unofficial: it reads public web pages and can stop working when they change. Not affiliated with any of these shops.
