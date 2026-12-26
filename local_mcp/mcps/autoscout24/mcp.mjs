// AutoScout24: cars for sale, prices and dealers. Needs no account and only
// reads public pages; it can't contact a seller.
import path from "node:path";

// Every reviewed tool; one that is not listed stays hidden.
export const TOOLS = ["search_listings", "get_listing", "price_analysis", "get_dealer", "list_makes_models"];

export default {
  id: "autoscout24",
  title: "AutoScout24",
  uid: 2008,
  modes: () => ["read"],
  command: (folder) => ({ command: path.join(folder, "bin/autoscout24-mcp") }),
  // Only plain HTTP: the browser fallback (camoufox) is not in this app.
  env: (options) => ({ AS24_MARKET: options.market || "nl", AS24_FETCHERS: "http" }),
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
  actions: {
    test: {
      label: "Test de verbinding",
      run: async ({ call }) => {
        let result;
        try {
          result = await call("list_makes_models");
        } catch (err) {
          // The source advises installing a browser, which isn't possible here.
          if (/camoufox/.test(err.message)) throw new Error("AutoScout24 blokkeert dit IP-adres nu; probeer het over een kwartier opnieuw");
          throw err;
        }
        const makes = Object.keys(result.structuredContent?.makes_models ?? {});
        if (!makes.length) throw new Error("AutoScout24 gaf geen merken");
        return `werkt, ${makes.length} merken gevonden`;
      },
    },
  },
};
