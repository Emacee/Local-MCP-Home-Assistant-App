// Tweakers Vraag & Aanbod: second-hand listings. Needs no account and only
// reads public pages; it can't contact a seller.
import path from "node:path";

// Every reviewed tool; one that is not listed stays hidden.
export const TOOLS = ["list_categories", "search_listings", "get_listing"];

export default {
  id: "aanbod",
  title: "Tweakers Vraag & Aanbod",
  label: "Tweakers V&A",
  uid: 2006,
  modes: () => ["read"],
  command: (folder) => ({ command: path.join(folder, "venv/bin/tweakers-aanbod-mcp") }),
  env: () => ({ PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1" }),
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
  actions: {
    test: {
      label: "Test de verbinding",
      run: async ({ call }) => {
        const found = (await call("list_categories")).structuredContent?.result ?? [];
        if (!found.length) throw new Error("Tweakers gaf geen categorieën");
        return `werkt, ${found.length} categorieën gevonden`;
      },
    },
  },
};
