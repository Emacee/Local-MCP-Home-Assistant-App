// Zonne-energie: solar panels, inverters, home batteries and charging points
// at Solar Outlet, Uwsolarinstallatie Shop and Stralend Groen. Needs no account and only
// reads public pages that their robots.txt allows; it can't order anything.
export const TOOLS = ["search_products"];
const SHOPS = [
  { option: "solaroutlet", shop: "Solar Outlet" },
  { option: "uwsolarinstallatie", shop: "Uwsolarinstallatie Shop" },
  { option: "stralendgroen", shop: "Stralend Groen" },
];

export default {
  id: "solar",
  title: "Zonne-energie",
  label: "Zonne-energie",
  uid: 2018,
  modes: () => ["read"],
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  // Solar Outlet's product list is about 2 MB of JSON; what is kept is small.
  heapMb: 64,
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  secrets: () => [],
  status: ({ options }) => {
    const on = SHOPS.filter((s) => options[s.option] !== false);
    return [on.length ? { state: "ok", text: `werkt zonder account: ${on.map((s) => s.shop).join(", ")}` } : { state: "warn", text: "geen winkel aan: zet er een aan in de configuratie" }];
  },
  actions: {
    test: { label: "Test de winkels", run: async (_context, _value, progress) => (await import("./server.mjs")).testShops(progress) },
  },
};
