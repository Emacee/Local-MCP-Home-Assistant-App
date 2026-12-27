// Chrono24: watch listings, prices, price statistics and dealer ratings. It
// reads Chrono24 through the shared browser of the Local MCP Browser app,
// because Chrono24 only answers a real browser. Writing is limited to the
// MCP's own lists of saved searches and watched listings.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const READ = [
  "search_listings", "get_watch", "get_watches", "list_brands", "find_models", "list_filters",
  "get_price_stats", "get_dealer_listings", "get_dealer_ratings", "get_dealer_rating_summary",
  "get_dealer_rating_summaries", "find_deals", "search_all", "value_collection",
  "list_saved_searches", "server_status", "get_model_guide", "get_watch_photos", "health_check",
];
// They change only the saved searches and watched listings in the MCP's own
// folder.
export const WRITE = [
  "save_search", "check_saved_searches", "delete_saved_search",
  "watch_listing", "unwatch_listing", "check_watched_listings",
];
export const CURRENCIES = ["EUR", "USD", "GBP", "CHF"];

export default {
  id: "chrono24",
  title: "Chrono24",
  uid: 2014,
  // main passes browser_url and browser_token as options.browser.
  browser: true,
  modes: (options) => ["read", ...(options.allow_saved_searches ? ["write"] : [])],
  entry: (folder) => ({
    entry: pathToFileURL(path.join(folder, "server/build/index.js")).href,
    redirect: { "playwright-core": pathToFileURL(path.join(folder, "server/browser.mjs")).href },
  }),
  env: (options, home) => ({
    BROWSER_URL: options.browser?.url ?? "",
    BROWSER_TOKEN: options.browser?.token ?? "",
    PROFILE_DIR: path.join(home, "profile"),
    CURRENCY_ID: CURRENCIES.includes(options.currency) ? options.currency : "EUR",
    // The shared browser decides how it runs; this only makes the source send
    // a normal user agent with the browser's own version.
    HEADLESS: "true",
    CHROME_CHANNEL: "false",
  }),
  secrets: (options) => [options.browser?.token].filter(Boolean),
  classify: (tool, options) => {
    if (READ.includes(tool.name) && tool.annotations?.readOnlyHint === true) return { mode: "read" };
    if (WRITE.includes(tool.name)) return options.allow_saved_searches ? { mode: "write" } : { reason: "allow_saved_searches staat uit" };
    return { reason: "onbekend of niet als alleen-lezen aangemerkt" };
  },
  actions: {
    test: {
      label: "Test Chrono24",
      // One real page through the shared browser: shows whether Chrono24's
      // Cloudflare check lets it through from this address.
      run: async ({ call }) => {
        const result = await call("list_brands", { query: "Omega" });
        const count = result.structuredContent?.count;
        if (!count) throw new Error("Chrono24 gaf geen merken terug");
        return `werkt: Chrono24 antwoordt via de browser (${count} merk${count === 1 ? "" : "en"} voor "Omega")`;
      },
    },
  },
  status: ({ options }) => [options.browser?.token
    ? { state: "ok", text: "gebruikt de browser van Local MCP Browser" }
    : { state: "warn", text: "nog geen browser: installeer en start de app Local MCP Browser" }],
};
