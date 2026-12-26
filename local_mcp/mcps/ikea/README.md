# IKEA

Products, prices and live stock per IKEA store. Read only, no account needed.

**Source:** [ikea-mcp](https://github.com/taejin5314/ikea-mcp) by taejin5314 (MIT), the commit in `source.yaml`. `build.sh` compiles it unchanged and bundles it into one file.

| Tool | What it does |
|---|---|
| `search_products`, `get_product_details` | find products, prices, sizes and colours |
| `list_stores`, `find_nearby_stores` | the stores of a country, or the nearest ones to a place |
| `check_store_stock`, `check_multi_item_stock`, `check_cart_availability` | stock at one store, for one item, several items or a shopping list |
| `compare_store_stock`, `find_best_store_for_item`, `find_best_store_for_cart` | which store has an item or the whole list |

**Country:** the source falls back to the American IKEA when a question names no country. This app fills in the country of the **Country** option (NL by default) for those tools, unless the question names a store, a list of stores or a place. Item numbers differ by country.

**Limits:** it reads IKEA's own public search and stock APIs, which IKEA can change; it can't order anything or see your IKEA account.

Unofficial: not affiliated with IKEA.
