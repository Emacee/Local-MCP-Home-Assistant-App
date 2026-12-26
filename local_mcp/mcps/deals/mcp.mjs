// Deals of drugstores and supermarkets, diapers first. Needs no account and
// only reads public pages.
export const TOOLS = ["diaper_deals", "folder_deals"];

export default {
  id: "deals",
  title: "Aanbiedingen",
  label: "Aanbiedingen",
  uid: 2010,
  modes: () => ["read"],
  // Runs inside its worker, without a process of its own; see core/local.mjs.
  local: () => import("./server.mjs"),
  heapMb: 64,
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
  actions: {
    test: { label: "Test de sites", run: async () => (await import("./server.mjs")).testSites() },
  },
};
