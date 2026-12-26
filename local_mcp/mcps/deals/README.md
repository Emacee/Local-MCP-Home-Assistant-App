# Deals

Diapers on offer and folder deals of Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn. Read only, no account needed.

| Tool | Sites |
|---|---|
| `diaper_deals`: diapers and diaper pants on offer, optionally by size and kind | Luier.nl (price per diaper: Kruidvat, Trekpleister, Albert Heijn) and Voordeelmuis (folder deals with "luiers": all five shops) |
| `folder_deals`: this week's folder deals by keyword | Voordeelmuis |

Both mark a deal with `new: true` when no earlier call returned it (kept for 45 days), so you can ask "what is new since last time?".

**Source:** written for this app (MIT). It runs inside its worker, without a process or package of its own.

**In this folder:** `mcp.mjs` (which tools are offered), `server.mjs` (the tools), `sites.mjs` (one reader per site), `http.mjs` (fetching, with a cache on disk). [scripts/deals.test.mjs](../../../scripts/deals.test.mjs) tests the readers on pieces of the real pages.

**How it treats the sites:** it asks only what you ask, one request at a time per site, says in its user agent what it is, and leaves a site alone for half an hour after a refusal. Luier.nl gets 2 seconds between requests (its `Crawl-delay`) and its answers are kept for an hour. Voordeelmuis asks for 10 minutes between requests (`Crawl-delay: 600`): the app never sends a second one sooner, also not after sleeping, and keeps its answers for 12 hours. Its robots.txt also names the hours 03:00–07:00 for crawlers; this MCP doesn't crawl but asks one page when you ask, so it doesn't wait for those hours. Links through `/r/` of Luier.nl, which its robots.txt closes, are replaced by the product page on Luier.nl.

**Left out** (checked in December 2026):

| Site | Why |
|---|---|
| Kruidvat, Trekpleister, Albert Heijn | their own sites refuse automatic requests (403) |
| Folderz | refuses plain requests; only a full browser gets through, and its terms allow reuse only for private, non-commercial use with the source named |
| AlleFolders | its terms forbid scraping |
| Luieraanbiedingen.net | a Cloudflare check that even a browser doesn't pass |
| Luierdeals | luierdeals.nl doesn't resolve, luierdeals.com is offline since 2022, luierdeals.net was last changed in 2021 |

**Limits**

- Luier.nl doesn't follow PLUS and Lidl; for those only the folder deals count.
- Voordeelmuis has the price only in the picture of a deal; open its link.
- Luier.nl gives at most 24 offers per shop, cheapest per diaper first.
- A new keyword for `folder_deals` within 10 minutes of the last one is refused with the minutes to wait.

Unofficial: it reads public web pages and can stop working when they change. Not affiliated with any of these sites or shops.
