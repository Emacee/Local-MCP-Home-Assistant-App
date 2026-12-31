// Home Assistant: the MCP server of the Home Assistant MCP Server app (ha-mcp),
// passed on behind this app's sign-in, so it needs no webhook. That app keeps
// running on its own; this one connects to it over HTTP on the local network
// and passes on every tool, on one address. What is offered is set in ha-mcp
// itself (read-only mode, disabled tools); each tool keeps its own hints.

/** The address without its secret path, for messages. */
export const origin = (url) => { try { return new URL(url).origin; } catch { return "het adres"; } };
const url = (options) => String(options.url ?? "").trim();
/** The secret part of the address: everything after the host. */
const secretPath = (options) => { try { const p = new URL(url(options)).pathname.replace(/^\/+|\/+$/g, ""); return p.length >= 8 ? p : ""; } catch { return ""; } };

export default {
  id: "homeassistant",
  title: "Home Assistant",
  label: "Home Assistant",
  uid: 2020,
  modes: () => ["all"],
  remote: (options) => ({ url: url(options), describe: origin }),
  // ha-mcp's tools change with its own settings (read-only mode, disabled tools).
  liveTools: true,
  secrets: (options) => [url(options), secretPath(options)].filter(Boolean),
  classify: () => ({ mode: "all" }),
  status: ({ options }) => (url(options)
    ? [{ state: "ok", text: `verbonden met ${origin(url(options))}` }]
    : [{ state: "warn", text: "vul url in: het adres van de app Home Assistant MCP Server, uit zijn logboek" }]),
  actions: {
    test: {
      label: "Test de verbinding",
      run: async ({ reconnect }) => {
        const tools = await reconnect();
        if (!tools.length) throw new Error("verbonden, maar ha-mcp biedt geen enkele tool aan");
        return `werkt: ${tools.length} tools van ha-mcp`;
      },
    },
  },
};
