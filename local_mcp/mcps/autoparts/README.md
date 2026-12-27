# Car parts

Compares prices of Dutch web shops for car parts. Read only, no account needed. Tyres are in [their own MCP](../tyres/).

| Tool | Shops |
|---|---|
| `search_part`: by the maker's number or OE number | Motointegrator, MijnAutoOnderdelen; optionally Carpardoo, Winparts, AUTODOC, Mister-Auto |

**Source:** written for this app (MIT). It runs inside its worker, without a process or package of its own.

**In this folder:** `mcp.mjs` (which tools are offered), `server.mjs` (the tool), `shops.mjs` (one reader per shop, and the text helpers the tyre readers use too), `http.mjs` (fetching, also used by the tyres MCP). [scripts/autoparts.test.mjs](../../../scripts/autoparts.test.mjs) tests the readers on pieces of the real pages.

**How it treats the shops:** it asks only what you ask, one request at a time per shop with a pause in between, keeps answers for 10 minutes, says in its user agent what it is (the browser shops see an ordinary Chromium), and leaves a shop alone for 10 minutes after a refusal. It stays out of what a shop's robots.txt closes, except for the shops below that you switch on yourself.

**Optional, off by default.** The robots.txt of these shops closes search to bots, so each one has its own option. Switching one on goes against what the shop asks and possibly against its terms, and the shop can block your IP address.

| Shop | Option | How |
|---|---|---|
| Carpardoo | `carpardoo` | plain requests; its search page holds the results as data (`shops.mjs`) |
| Winparts | `winparts` | Cloudflare check for every visitor: through the browser app |
| AUTODOC | `autodoc` | refuses plain requests: through the browser app |
| Mister-Auto | `mister_auto` | no prices without the page's scripts: through the browser app |

The three browser shops use this MCP's own Chromium in the Local MCP Browser app ([browser-shops.mjs](browser-shops.mjs), over [core/cdp.mjs](../../core/cdp.mjs)). One reader serves all three: it types the number in the shop's own search box and reads the results from the page's schema.org data, or else from the product cards. It was written without access to these shops, which keep automated visitors out. **Test de winkels** shows whether it works; a bot check that doesn't pass shows as "the shop shows a bot check to this browser". kfzteile24 sends Dutch visitors to Carpardoo.

**Limits**

- MijnAutoOnderdelen is found by brand and number, not by OE number.
- It doesn't know which part fits which car.

Unofficial: it reads public web pages and can stop working when they change. Not affiliated with any of these shops.
