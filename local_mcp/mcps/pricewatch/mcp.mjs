// Tweakers Pricewatch: products, specifications and shop prices. Needs no
// account and only reads public pages.
import path from "node:path";

// Every reviewed tool; one that is not listed stays hidden.
export const TOOLS = [
  "find_cheapest", "search_products", "get_product", "get_cheapest_offers", "get_specs",
  "get_category_filters", "browse_category", "list_categories",
];

export default {
  id: "pricewatch",
  title: "Tweakers Pricewatch",
  uid: 2005,
  modes: () => ["read"],
  command: (folder) => ({ command: path.join(folder, "venv/bin/tweakers-mcp") }),
  env: () => ({ PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1" }),
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
  actions: {
    test: {
      label: "Test de verbinding",
      run: async ({ call }) => {
        const found = (await call("search_products", { query: "iphone" })).structuredContent?.result ?? [];
        if (!found.length) throw new Error("Tweakers gaf geen resultaten");
        return `werkt, ${found.length} producten gevonden`;
      },
    },
  },
};
