// Car parts: prices of Dutch web shops side by side, by part number. Needs no
// account and only reads public pages; it can't order anything.
import { BROWSER_SHOPS } from "./browser-shops.mjs";

export const TOOLS = ["search_part"];
// Shops whose robots.txt closes search: each one only with its own option.
const CLOSED = [{ option: "carpardoo", shop: "Carpardoo" }, ...BROWSER_SHOPS];

export default {
  id: "autoparts",
  title: "Auto-onderdelen",
  label: "Auto-onderdelen",
  uid: 2009,
  modes: () => ["read"],
  // The Chromium of this MCP in the Local MCP Browser app, for some shops.
  browser: (options) => BROWSER_SHOPS.some((s) => options[s.option] === true),
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  // Pages of up to 1 MB pass through; without a limit they pile up as garbage.
  heapMb: 64,
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  secrets: (options) => [options.browser?.token].filter(Boolean),
  status: ({ options }) => [
    { state: "ok", text: "werkt zonder account" },
    ...CLOSED.filter((s) => options[s.option] === true).map((s) => ({ state: "warn", text: `${s.shop} staat aan: hun robots.txt verbiedt dit zoeken` })),
    ...(BROWSER_SHOPS.some((s) => options[s.option] === true) && !options.browser?.token ? [{ state: "warn", text: "nog geen browser: installeer en start de app Local MCP Browser" }] : []),
  ],
  actions: {
    test: { label: "Test de winkels", run: async (_context, _value, progress) => (await import("./server.mjs")).testShops(progress) },
  },
};
