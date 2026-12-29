# DIY shops (Bouwmarkt)

Products, prices and availability at Toolstation, Hornbach and Elektramat, side by side, cheapest first. Read only, no account needed; it can't order anything.

**Source:** written for this app (MIT). It runs inside its worker, without a process of its own, and shares the page fetcher and browser reader of [Car parts](../autoparts/).

| Tool | What it does |
|---|---|
| `search_products` | products by name, type or article number, with price incl. VAT, availability, delivery time and link per shop; optional `shops`, `in_stock_only`, `max_results` |

| Shop | Option | How | Why it is off by default |
|---|---|---|---|
| Toolstation | `toolstation` | plain requests; the search page lists its results as schema.org data ([shops.mjs](shops.mjs)) | robots.txt closes `/search` |
| Elektramat | `elektramat` | plain requests; the product cards of its search page, with price incl. and excl. VAT and delivery time | robots.txt closes `/catalogsearch` |
| Hornbach | `hornbach` | its own Chromium in the Local MCP Browser app ([browser-shops.mjs](browser-shops.mjs)), with the page reader of Car parts | a JavaScript check for every automated visitor, even for robots.txt |

**How it treats the shops:** it asks only what you ask, one request at a time per shop with a pause in between, keeps answers for 10 minutes, says in its user agent what it is (Hornbach sees an ordinary Chromium), and leaves a shop alone for 10 minutes after a refusal. A shop is never asked unless you switch it on.

**Limits:** availability is what the page says for the web shop, not the stock of one store. Toolstation returns one page of results (24). A query at Elektramat that names a category leads to that category; `category_page` says so. The Hornbach reader was written without access to Hornbach: **Test de winkels** on the app's page shows whether it works.

**In this folder:** `mcp.mjs` (settings and status), `server.mjs` (the tool), `shops.mjs` (Toolstation and Elektramat), `browser-shops.mjs` (Hornbach). [scripts/diy.test.mjs](../../../scripts/diy.test.mjs) tests them on pages shaped like the shops'.

Unofficial: not affiliated with any of these shops.
