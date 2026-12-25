// Marktplaats and 2dehands. Searching needs no account; the rest uses the
// session cookie from the Configuration tab.
import path from "node:path";
import { readCookie } from "./cookie.mjs";

// Every reviewed tool. A tool that is not listed stays hidden, so an update of
// the source can't hand an assistant something nobody has looked at.
export const TOOLS = {
  search: { mode: "read", option: null, tools: [
    "search_listings", "get_listing_details", "get_seller_profile", "list_seller_listings",
    "list_categories", "list_category_filters", "check_new_listings", "analyze_prices",
  ] },
  account: { mode: "read", option: "allow_account_read", tools: [
    "get_my_account", "list_conversations", "get_conversation", "list_my_listings",
    "list_favorites", "list_my_bids", "list_saved_searches",
  ] },
  favorites: { mode: "write", option: "allow_favorites", tools: ["set_favorite"] },
  messages: { mode: "write", option: "allow_messages", tools: ["send_message", "contact_seller"] },
  listings: { mode: "write", option: "allow_listing_changes", tools: ["extend_my_listing"] },
  bids: { mode: "write", option: "allow_bids", tools: ["place_bid"] },
};
const groupOf = new Map(Object.values(TOOLS).flatMap((group) => group.tools.map((tool) => [tool, group])));
const on = (group, options) => group.option === null || options[group.option] === true;
const anyOn = (options, test) => Object.values(TOOLS).some((group) => test(group) && on(group, options));
const canWrite = (options) => anyOn(options, (group) => group.mode === "write");
const needsAccount = (options) => anyOn(options, (group) => group.option !== null);

const SITES = [
  { site: "marktplaats", host: "marktplaats.nl", option: "marktplaats_cookie", env: "MARKTPLAATS_COOKIE" },
  { site: "2dehands", host: "2dehands.be", option: "tweedehands_cookie", env: "TWEEDEHANDS_COOKIE" },
];

export default {
  id: "marktplaats",
  title: "Marktplaats",
  uid: 2002,
  modes: (options) => (canWrite(options) ? ["read", "write"] : ["read"]),
  command: (folder) => ({ command: path.join(folder, "venv/bin/marktplaats-mcp") }),
  env: (options, home) => ({
    MCP_TRANSPORT: "stdio",
    PYTHONUNBUFFERED: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    // No banner, and no call to PyPI at every start.
    FASTMCP_SHOW_SERVER_BANNER: "false",
    FASTMCP_CHECK_FOR_UPDATES: "off",
    MARKTPLAATS_MIN_INTERVAL_MS: String(options.min_interval_ms ?? 200),
    MARKTPLAATS_AUDIT_LOG: path.join(home, "writes.jsonl"),
    MARKTPLAATS_SESSION_FILE: path.join(home, "unused-session.json"),
    // A second lock: without a write permission the source itself refuses too.
    ...(canWrite(options) ? {} : { MARKTPLAATS_READ_ONLY: "1" }),
    ...(needsAccount(options)
      ? Object.fromEntries(SITES.map(({ option, env }) => [env, readCookie(options[option]).value]).filter(([, v]) => v))
      : {}),
  }),
  secrets: (options) => SITES.flatMap(({ option }) => {
    const { value } = readCookie(options[option]);
    return [options[option], ...value.split(";").map((part) => part.slice(part.indexOf("=") + 1).trim()).filter((v) => v.length >= 12)];
  }).filter(Boolean),
  classify(tool, options) {
    const group = groupOf.get(tool.name);
    if (!group) return {};
    return on(group, options) ? { mode: group.mode } : { reason: `uitgeschakeld: ${group.option}` };
  },
  status: ({ options }) => SITES.map(({ host, option }) => {
    const { value, problem } = readCookie(options[option]);
    if (problem) return { state: "bad", text: `${host}: ${problem}` };
    return value ? { state: "ok", text: `${host}: cookie ingevuld` } : { state: "off", text: `${host}: geen cookie, alleen zoeken` };
  }),
  actions: {
    check: {
      label: "Controleer sessies",
      async run({ options, call }) {
        const used = SITES.filter(({ option }) => readCookie(options[option]).value);
        if (!used.length) return "Er is geen cookie ingevuld.";
        if (!needsAccount(options)) return "Alle accountrechten staan uit.";
        const lines = await Promise.all(used.map(({ site, host }) => call("get_my_account", { site })
          .then(() => `${host}: sessie werkt`, (err) => `${host}: ${err.message}`)));
        return lines.join(" · ");
      },
    },
  },
};
