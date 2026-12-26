# Airbnb

Search Airbnb stays and read the details of a listing. Read only, no account needed.

**Source:** [mcp-server-airbnb](https://github.com/openbnb-org/mcp-server-airbnb) by OpenBnB (MIT), the commit in `source.yaml`. `build.sh` compiles it unchanged and bundles it into one file.

| Tool | What it does |
|---|---|
| `airbnb_search` | stays by place, dates, guests, pets, price and type, with links |
| `airbnb_listing_details` | description, amenities, house rules and location of one listing |

**robots.txt:** Airbnb's robots.txt disallows its search pages (`/s/`) and listing pages with options (`/rooms/...?`) for bots. The source respects it by default, and then every call ends in an error. The option **Ignore robots.txt** (`ignore_robots_txt`, off by default) makes it work. That goes against what Airbnb asks and possibly its terms of use, and Airbnb can block your IP address. The option alone decides: this app sets the source's per-call argument `ignoreRobotsText` to it on every call, so an assistant can't overrule it.

**Limits:** it reads Airbnb's web pages, which Airbnb can change. Prices are in US dollars, from airbnb.com. Places are looked up with OpenStreetMap's Nominatim. It can't book anything or see your Airbnb account.

Unofficial: not affiliated with Airbnb.
