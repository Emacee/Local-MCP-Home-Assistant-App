// Tyres: prices of Dutch tyre shops side by side. Needs no account and only
// reads public pages; it can't order anything.
export const TOOLS = ["search_tyres"];
// Each shop has its own switch in the configuration; on unless it is false.
export const SHOPS = { autobandenmarkt: "Autobandenmarkt", bandenconcurrent: "BandenConcurrent", euromaster: "Euromaster" };

export default {
  id: "tyres",
  title: "Autobanden",
  label: "Autobanden",
  uid: 2011,
  modes: () => ["read"],
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  // Pages of up to 1 MB pass through; without a limit they pile up as garbage.
  heapMb: 64,
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: ({ options }) => {
    const on = Object.entries(SHOPS).filter(([id]) => options[id] !== false).map(([, name]) => name);
    return [on.length ? { state: "ok", text: `werkt zonder account: ${on.join(", ")}` } : { state: "warn", text: "geen winkel aan: zet er een aan in de configuratie" }];
  },
  actions: {
    test: { label: "Test de bandenwinkels", run: async (_context, _value, progress) => (await import("./server.mjs")).testShops(progress) },
  },
};
