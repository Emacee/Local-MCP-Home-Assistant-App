# Kleding (fashion)

Clothing, shoes and accessories at four shops. Written for this app. It needs no account and can't order anything.

| Shop | Option | How it is read |
| --- | --- | --- |
| [Otrium](https://www.otrium.nl) | on | Its search runs in the browser through a search service, so the MCP reads the brand pages (`/merken/<brand>/<dames\|heren\|kids>`, 72 products a page, up to 5 pages). The products are in the page's own data (`__NEXT_DATA__`). Its robots.txt allows this. |
| [Zalando](https://www.zalando.nl) | off | Refuses automated visitors (HTTP 403), so it goes through the Chromium of this MCP in the Local MCP Browser app, with the page reader of Car parts. Written without access to Zalando's pages. |
| [Uniqlo](https://www.uniqlo.com/nl/nl/) | off | Refuses automated visitors too; read in the same way as Zalando, from its search page. Written without access to Uniqlo's pages. |
| [Suitsupply](https://suitsupply.com/nl-nl/) | off | Refuses automated visitors (HTTP 403), and its robots.txt closes its search page to bots; read in the same way as Zalando. Written without access to Suitsupply's pages. |

Tools:
- `list_otrium_brands` (contains): the brands Otrium sells now.
- `search_otrium` (brand, gender, query, size, max_price, max_results): price, price before, discount and available sizes, cheapest first.
- `search_zalando`, `search_uniqlo` and `search_suitsupply` (query, max_results): name and price from the shop's search page.

**Test de winkels** on the app's page asks every shop that is on.
