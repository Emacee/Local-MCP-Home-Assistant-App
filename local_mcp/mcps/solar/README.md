# Zonne-energie (solar)

Searches solar panels, inverters, home batteries, charging points and mounting material at three web shops, with price and availability. Written for this app. It needs no account and can't order anything.

| Shop | How it is read |
| --- | --- |
| [Solar Outlet](https://solaroutlet.de) (solaroutlet.nl leads there) | The shop's product list (`/products.json`, about 400 products), kept for 3 hours. A German shop: each product has a price with 0 % and with 19 % German VAT. |
| [Uwsolarinstallatie Shop](https://uwsolarinstallatieshop.nl) | Its robots.txt closes the search page to bots, so the MCP searches the product names in the shop's sitemap (about 1300 products) and reads the price and stock of the best matches on their product pages. |
| [Stralend Groen](https://www.stralendgroen.nl) | About 8000 products, so no list is kept: the MCP asks the shop's public WooCommerce Store API, which its robots.txt leaves open (it closes the search page `/?s=`). Prices as the shop shows them, with 0 % VAT for solar products; *2ekans* is second-hand or returned. |

One tool: `search_products` (query, shops, in_stock_only, max_results). Every word of the query must be in a product's name; Dutch words such as *omvormer*, *thuisbatterij*, *zonnepaneel* and *laadpaal* also find Solar Outlet's German names.

Each shop has its own switch and is on. **Test de winkels** on the app's page searches every shop that is on for an inverter.

Zonnefabriek is not in it: its site shows products without prices and has no shop.
