# Kleding (fashion)

Clothing, shoes and accessories at two shops. Written for this app. It needs no account and can't order anything.

| Shop | Option | How it is read |
| --- | --- | --- |
| [Otrium](https://www.otrium.nl) | on | Its search runs in the browser through a search service, so the MCP reads the brand pages (`/merken/<brand>/<dames\|heren\|kids>`, 72 products a page, up to 5 pages). The products are in the page's own data (`__NEXT_DATA__`). Its robots.txt allows this. |
| [Zalando](https://www.zalando.nl) | off | Refuses automated visitors (HTTP 403), so it goes through the Chromium of this MCP in the Local MCP Browser app, with the page reader of Car parts. Written without access to Zalando's pages. |

Tools:
- `list_otrium_brands` (contains): the brands Otrium sells now.
- `search_otrium` (brand, gender, query, size, max_price, max_results): price, price before, discount and available sizes, cheapest first.
- `search_zalando` (query, max_results): name and price from Zalando's search page.

**Test de winkels** on the app's page asks every shop that is on.
