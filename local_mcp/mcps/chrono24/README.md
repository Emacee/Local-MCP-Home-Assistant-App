# Chrono24

Search watch listings on Chrono24, read watches and dealers, and get price statistics. No account needed. Needs the **Local MCP Browser** app.

**Source:** [chrono24-mcp](https://github.com/samiashi/chrono24-mcp) by Sami El Achi (MIT), the commit in `source.yaml`. `build.sh` compiles it unchanged.

**Browser:** Chrono24 answers only a real browser. The source normally starts its own Chrome. Here, [browser.mjs](browser.mjs) takes the place of `playwright-core` for the source: it connects to the shared browser of the Local MCP Browser app over CDP and opens a fresh context there. The context's cookies, among them Cloudflare's clearance, are kept in this MCP's own folder (`profile/storage-state.json`). After 3 minutes without a request the context closes, so the browser app can stop Chromium; the next call opens a new one.

| Address | Tools |
|---|---|
| read | `search_listings`, `search_all`, `get_watch`, `get_watches`, `get_watch_photos`, `find_deals`, `get_price_stats`, `value_collection`, `list_brands`, `find_models`, `get_model_guide`, `list_filters`, `get_dealer_listings`, `get_dealer_ratings`, `get_dealer_rating_summary`, `get_dealer_rating_summaries`, `list_saved_searches`, `server_status`, `health_check` |
| write, with `allow_saved_searches` | `save_search`, `check_saved_searches`, `delete_saved_search`, `watch_listing`, `unwatch_listing`, `check_watched_listings` |

The write tools only change lists in this MCP's own folder; nothing is sent to Chrono24 apart from reading its pages. A tool that a new version of the source adds is withheld until it is reviewed here.

**Limits:** it reads Chrono24's web pages, which Chrono24 can change, and Chrono24's bot check can refuse the browser. Chrono24's robots.txt allows its search and listing pages. The source waits 3.5 seconds between pages.

Unofficial: not affiliated with Chrono24.
