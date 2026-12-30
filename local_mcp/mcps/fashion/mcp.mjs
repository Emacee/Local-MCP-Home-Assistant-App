// Kleding: clothing, shoes and accessories at Otrium and Zalando. Needs no
// account and only reads public pages; it can't order anything. Otrium's
// robots.txt allows this and it is on; Zalando keeps bots out, goes through
// the browser app and is off by default.
export const TOOLS = ["list_otrium_brands", "search_otrium", "search_zalando"];

export default {
  id: "fashion",
  title: "Kleding",
  label: "Kleding",
  uid: 2019,
  modes: () => ["read"],
  browser: (options) => options.zalando === true,
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  // Otrium's pages are about 600 kB; only a small part is kept.
  heapMb: 64,
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  secrets: (options) => [options.browser?.token].filter(Boolean),
  status: ({ options }) => {
    const on = [options.otrium !== false && "Otrium", options.zalando === true && "Zalando"].filter(Boolean);
    return [
      on.length ? { state: "ok", text: `werkt zonder account: ${on.join(", ")}` } : { state: "warn", text: "geen winkel aan: zet er een aan in de configuratie" },
      ...(options.zalando === true ? [{ state: "warn", text: "Zalando staat aan: houdt bots tegen; dit gaat via de browser" }] : []),
      ...(options.zalando === true && !options.browser?.token ? [{ state: "warn", text: "nog geen browser: installeer en start de app Local MCP Browser" }] : []),
    ];
  },
  actions: {
    test: { label: "Test de winkels", run: async (_context, _value, progress) => (await import("./server.mjs")).testShops(progress) },
  },
};
