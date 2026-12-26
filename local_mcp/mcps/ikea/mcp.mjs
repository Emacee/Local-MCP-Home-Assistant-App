// IKEA: products, prices and live stock per store. Every tool of the source
// only reads; it can't order anything.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TOOLS = [
  "list_stores", "find_nearby_stores", "search_products", "get_product_details",
  "check_store_stock", "check_multi_item_stock", "compare_store_stock",
  "find_best_store_for_item", "check_cart_availability", "find_best_store_for_cart",
];
// The countries the source knows (src/data/countries.ts).
export const COUNTRIES = ["NL", "DE", "FR", "GB", "IE", "IT", "ES", "SE", "NO", "DK", "FI", "PL", "US", "CA", "AU", "KR", "JP"];

// The source falls back to the American IKEA when no country is given. These
// tools get the configured country instead, unless they were told where to
// look (a store, a list of stores or a place).
const COUNTRY_WHEN_NO_PLACE = new Set([
  "list_stores", "search_products", "get_product_details", "check_store_stock",
  "compare_store_stock", "find_best_store_for_item", "find_best_store_for_cart",
]);

export default {
  id: "ikea",
  title: "IKEA",
  uid: 2012,
  modes: () => ["read"],
  // Runs inside its worker and shares its MCP SDK (core/inprocess.mjs).
  entry: (folder) => ({ entry: pathToFileURL(path.join(folder, "server/dist/index.mjs")).href }),
  env: () => ({}),
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) && tool.annotations?.readOnlyHint === true
    ? { mode: "read" } : { reason: "onbekend of niet als alleen-lezen aangemerkt" }),
  prepare(name, args, options) {
    const country = COUNTRIES.includes(options.country) ? options.country : "NL";
    if (!COUNTRY_WHEN_NO_PLACE.has(name) || args.countryCode || args.storeIds || args.near) return args;
    return { ...args, countryCode: country };
  },
  status: ({ options }) => [{ state: "ok", text: `werkt zonder account; land: ${options.country || "NL"}` }],
};
