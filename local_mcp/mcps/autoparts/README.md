# Car parts and tyres

Compares prices of Dutch web shops. Read only, no account needed.

| Tool | Shops |
|---|---|
| `search_part`: by the maker's number or OE number | Motointegrator, MijnAutoOnderdelen |
| `search_tyres`: by size and season, optionally brand and model | Autobandenmarkt, BandenConcurrent, Euromaster |

**Source:** written for this app (MIT). It runs inside its worker, without a process or package of its own.

**In this folder:** `mcp.mjs` (which tools are offered), `server.mjs` (the tools), `shops.mjs` (one reader per shop), `http.mjs` (fetching). [scripts/autoparts.test.mjs](../../../scripts/autoparts.test.mjs) tests the readers on pieces of the real pages.

**How it treats the shops:** it asks only what you ask, one request at a time per shop with a pause in between, keeps answers for 10 minutes, says in its user agent what it is, and leaves a shop alone for 10 minutes after a refusal. It stays out of what a shop's robots.txt closes.

**Left out** (checked in December 2026):

| Shop | Why |
|---|---|
| Winparts | Cloudflare check for every visitor; robots.txt closes search |
| AUTODOC | refuses plain requests (403); robots.txt closes search |
| Mister-Auto | robots.txt closes search; the pages hold no prices without their scripts |
| kfzteile24, Carpardoo | kfzteile24 sends Dutch visitors to Carpardoo, whose robots.txt closes search |

**Limits**

- A tyre list is only the first page by price (7 to 28 tyres). Give a brand to find a particular tyre.
- Autobandenmarkt and Euromaster give an EAN, BandenConcurrent doesn't.
- MijnAutoOnderdelen is found by brand and number, not by OE number.
- It doesn't know which part fits which car.

Unofficial: it reads public web pages and can stop working when they change. Not affiliated with any of these shops.
