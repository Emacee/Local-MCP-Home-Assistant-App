// Bouwmarkt: products, prices and availability at Toolstation, Hornbach and
// Elektramat. Needs no account and only reads public pages; it can't order
// anything. Toolstation's and Elektramat's robots.txt close search to bots, and
// Hornbach keeps them out with a check, so every shop has its own option, off
// by default.
import { BROWSER_SHOPS } from "./browser-shops.mjs";

export const TOOLS = ["search_products"];
const SHOPS = [
  { option: "toolstation", shop: "Toolstation", warning: "hun robots.txt verbiedt dit zoeken voor bots" },
  { option: "elektramat", shop: "Elektramat", warning: "hun robots.txt verbiedt dit zoeken voor bots" },
  { option: "hornbach", shop: "Hornbach", warning: "houdt bots tegen met een controle; dit gaat via de browser" },
];

export default {
  id: "diy",
  title: "Bouwmarkt",
  label: "Bouwmarkt",
  uid: 2017,
  modes: () => ["read"],
  // Hornbach goes through the Chromium of this MCP in the Local MCP Browser app.
  browser: (options) => BROWSER_SHOPS.some((s) => options[s.option] === true),
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  // Pages of up to 2 MB pass through; without a limit they pile up as garbage.
  heapMb: 64,
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  secrets: (options) => [options.browser?.token].filter(Boolean),
  status: ({ options }) => {
    const on = SHOPS.filter((s) => options[s.option] === true);
    return [
      on.length ? { state: "ok", text: `werkt zonder account: ${on.map((s) => s.shop).join(", ")}` } : { state: "warn", text: "geen winkel aan: zet er een aan in de configuratie" },
      ...on.map((s) => ({ state: "warn", text: `${s.shop} staat aan: ${s.warning}` })),
      ...(BROWSER_SHOPS.some((s) => options[s.option] === true) && !options.browser?.token ? [{ state: "warn", text: "nog geen browser: installeer en start de app Local MCP Browser" }] : []),
    ];
  },
  actions: {
    test: { label: "Test de winkels", run: async (_context, _value, progress) => (await import("./server.mjs")).testShops(progress) },
  },
};
