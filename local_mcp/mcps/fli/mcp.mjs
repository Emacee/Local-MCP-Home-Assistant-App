// Fli: flight search through Google Flights. Needs no account and only reads;
// booking happens on the website of the airline or agency.
import path from "node:path";

// Every reviewed tool; one that is not listed stays hidden.
export const TOOLS = ["search_flights", "search_dates", "search_explore", "get_booking_options", "find_airports"];
const CURRENCY = TOOLS.filter((name) => name !== "find_airports");

export default {
  id: "fli",
  title: "Fli (vluchten)",
  uid: 2004,
  modes: () => ["read"],
  command: (folder) => ({ command: path.join(folder, "venv/bin/fli-mcp") }),
  env: (options) => ({
    PYTHONUNBUFFERED: "1",
    PYTHONDONTWRITEBYTECODE: "1",
    FASTMCP_SHOW_SERVER_BANNER: "false",
    FASTMCP_CHECK_FOR_UPDATES: "off",
    FLI_MCP_DEFAULT_CURRENCY: options.default_currency || "EUR",
    FLI_MCP_DEFAULT_CABIN_CLASS: options.default_cabin_class || "ECONOMY",
    ...(options.max_results ? { FLI_MCP_MAX_RESULTS: String(options.max_results) } : {}),
  }),
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : {}),
  // The source uses its own default currency only as a last resort; without
  // one in the question Google picks it, often dollars.
  prepare: (name, args, options) => (CURRENCY.includes(name) && !args.currency ? { ...args, currency: options.default_currency || "EUR" } : args),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
};
