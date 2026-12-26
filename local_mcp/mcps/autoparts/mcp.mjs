// Car parts and tyres: prices of Dutch web shops side by side. Needs no
// account and only reads public pages; it can't order anything.
export const TOOLS = ["search_part", "search_tyres"];

export default {
  id: "autoparts",
  title: "Auto-onderdelen en banden",
  label: "Auto-onderdelen",
  uid: 2009,
  modes: () => ["read"],
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  // Pages of up to 1 MB pass through; without a limit they pile up as garbage.
  heapMb: 64,
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
  actions: {
    test: { label: "Test de winkels", run: async () => (await import("./server.mjs")).testShops() },
  },
};
