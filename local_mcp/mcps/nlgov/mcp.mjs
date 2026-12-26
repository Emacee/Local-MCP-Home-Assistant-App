// NL-Gov: Dutch government open data. Every tool of the source only reads.
import path from "node:path";
import { pathToFileURL } from "node:url";

const KEYS = {
  knmi_api_key: "KNMI_API_KEY",
  overheid_api_key: "OVERHEID_API_KEY",
  bag_api_key: "BAG_API_KEY",
  dso_api_key: "DSO_API_KEY",
  ned_api_key: "NED_API_KEY",
  ep_online_api_key: "EP_ONLINE_API_KEY",
  ns_api_key: "NS_API_KEY",
  dnb_api_key: "DNB_API_KEY",
  gehoord_key: "GEHOORD_KEY",
  lido_username: "LIDO_USERNAME",
  lido_password: "LIDO_PASSWORD",
};

// A tool whose description names a key is hidden until that key is filled in.
// These three name one but also work without it.
const WORKS_WITHOUT_KEY = new Set(["bag_address_detail", "nl_gov_ask", "tweede_kamer_debatten"]);

const value = (options, option) => {
  const text = String(options[option] ?? "").trim();
  // A form mix-up once stored a URL in a key field; that is never a key.
  return /^https?:\/\//i.test(text) ? "" : text;
};
const hasKey = (options, env) => Object.entries(KEYS).some(([option, name]) => name === env && value(options, option));

export default {
  id: "nlgov",
  title: "NL-Gov",
  uid: 2001,
  modes: () => ["read"],
  // Runs inside its worker and shares its MCP SDK (core/inprocess.mjs).
  entry: (folder) => ({ entry: pathToFileURL(path.join(folder, "server/dist/src/index.js")).href }),
  env: (options) => ({
    MCP_TRANSPORT: "stdio",
    NL_GOV_TIMEZONE: "Europe/Amsterdam",
    ...Object.fromEntries(Object.entries(KEYS).map(([option, env]) => [env, value(options, option)]).filter(([, v]) => v)),
  }),
  secrets: (options) => Object.keys(KEYS).map((option) => options[option]).filter(Boolean),
  classify(tool, options) {
    if (tool.annotations?.readOnlyHint !== true) return { reason: "niet door de bron als alleen-lezen aangemerkt" };
    if (!WORKS_WITHOUT_KEY.has(tool.name)) {
      const missing = [...new Set(String(tool.description ?? "").match(/\b[A-Z][A-Z_]*_KEY\b/g) ?? [])].filter((env) => !hasKey(options, env));
      if (missing.length) return { reason: `sleutel niet ingevuld: ${missing.join(", ").toLowerCase()}` };
    }
    return { mode: "read" };
  },
  status: ({ options }) => {
    const set = Object.keys(KEYS).filter((option) => value(options, option));
    return [{ state: "ok", text: set.length ? `sleutels ingevuld: ${set.join(", ")}` : "werkt zonder account; met API-sleutels komen er tools bij" }];
  },
};
