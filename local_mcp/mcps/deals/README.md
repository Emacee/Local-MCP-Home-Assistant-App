# Deals

Deals and prices of Dutch drugstores and supermarkets, diapers first. Read only, no account needed. Without `shops` it looks at Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn.

| Tool | Sites |
|---|---|
| `diaper_deals`: diapers and diaper pants on offer, by price per diaper, optionally by size and kind | Luier.nl (Kruidvat, Trekpleister, Albert Heijn), Luieraanbieding.nl (PLUS and, with `include_webshops`, Bol, Plein and others), Voordeelmuis (folder deals with "luiers" of every shop) |
| `folder_deals`: this week's folder deals by keyword | Voordeelmuis |
| `compare_prices`: shelf prices of a product per supermarket | Checkjebon.nl |
| `cheapest_basket`: the total of a shopping list per supermarket | Checkjebon.nl |

Deals of the first two tools carry `new: true` when no earlier call returned them (kept for 45 days), so you can ask "what is new since last time?". Every deal names its `source`.

The supermarket part covers what [nl-supermarkt-mcp](https://github.com/Samvox1/nl-supermarkt-mcp) does with prices and folders. Its code is not used: it has no licence, and it needs PostgreSQL and a nightly sync. It takes its prices from Checkjebon and its deals from Folderz, as this MCP would; see below for Folderz. Its recipes, week menus, budgets, routes and price alerts are left out.

**Source:** written for this app (MIT). The prices are the open data of [Checkjebon.nl](https://github.com/supermarkt/checkjebon) (MIT). It runs inside its worker, without a process or package of its own.

**In this folder:** `mcp.mjs` (which tools are offered), `server.mjs` (the tools), `sites.mjs` (one reader per site), `prices.mjs` (Checkjebon), `http.mjs` (fetching, with a cache on disk). [scripts/deals.test.mjs](../../../scripts/deals.test.mjs) tests the readers on pieces of the real pages.

**How it treats the sites:** it asks only what you ask, one request at a time per site, says in its user agent what it is, and leaves a site alone for half an hour after a refusal.

- Luier.nl and Luieraanbieding.nl: 2 seconds between requests (Luier.nl's `Crawl-delay`), answers kept for an hour. Links through `/r/` and `/uit/`, which their robots.txt close, are replaced by their own product pages.
- Voordeelmuis asks for 10 minutes between requests (`Crawl-delay: 600`): the app never sends a second one sooner, also not after sleeping, and keeps answers for 12 hours. Its robots.txt also names the hours 03:00–07:00 for crawlers; this MCP doesn't crawl but asks one page when you ask, so it doesn't wait for those hours.
- Checkjebon: one file of about 10 MB, read at most once every 20 hours and kept on disk. Reading it takes about 100 MB of memory for a moment.

**Left out** (checked in December 2026):

| Site | Why |
|---|---|
| Folderz | an AWS bot check answers requests of this app with a challenge page (HTTP 202) that only a browser solves |
| Besteluieraanbieding.nl | its comparison feed is empty: it returns no products |
| Kruidvat, Trekpleister, Albert Heijn | their own sites refuse automatic requests (403) |
| AlleFolders | its terms forbid scraping |
| Luieraanbiedingen.net | a Cloudflare check that even a browser doesn't pass |
| Luierdeals | luierdeals.nl doesn't resolve, luierdeals.com is offline since 2022, luierdeals.net was last changed in 2021 |

**Limits**

- No site gives a price per diaper for Lidl; for Lidl only the folder deals count.
- Voordeelmuis has the price only in the picture of a deal; open its link.
- A new keyword for `folder_deals` within 10 minutes of the last one is refused with the minutes to wait.
- Checkjebon has shelf prices, not deals. Its Lidl prices come from boodschaapje.nl; it has no ALDI products at the moment. A name match can be another size or variant: check `size`.

Unofficial: it reads public web pages and can stop working when they change. Not affiliated with any of these sites or shops.
