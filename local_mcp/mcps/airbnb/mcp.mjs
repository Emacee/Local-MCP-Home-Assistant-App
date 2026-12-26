// Airbnb: search stays and read the details of a listing. Both tools only
// read; nothing can be booked.
import path from "node:path";
import { pathToFileURL } from "node:url";

export const TOOLS = ["airbnb_search", "airbnb_listing_details"];

// Airbnb's robots.txt disallows the search and listing pages for bots, and
// the source then answers every call with an error. The source can ignore
// robots.txt, for all calls or per call. Here only the option decides: the
// per-call argument is always set to it, so an assistant can't overrule it.
const ignoreRobots = (options) => options.ignore_robots_txt === true;

export default {
  id: "airbnb",
  title: "Airbnb",
  uid: 2013,
  modes: () => ["read"],
  // Runs inside its worker and shares its MCP SDK (core/inprocess.mjs).
  entry: (folder) => ({ entry: pathToFileURL(path.join(folder, "server/dist/index.mjs")).href }),
  env: (options) => ({ IGNORE_ROBOTS_TXT: ignoreRobots(options) ? "true" : "false" }),
  secrets: () => [],
  classify: (tool) => (TOOLS.includes(tool.name) && tool.annotations?.readOnlyHint === true
    ? { mode: "read" } : { reason: "onbekend of niet als alleen-lezen aangemerkt" }),
  prepare: (_name, args, options) => ({ ...args, ignoreRobotsText: ignoreRobots(options) }),
  status: ({ options }) => [ignoreRobots(options)
    ? { state: "ok", text: "werkt zonder account; robots.txt van Airbnb wordt genegeerd" }
    : { state: "warn", text: "robots.txt van Airbnb verbiedt zoeken: elke vraag geeft een fout tot je 'Robots.txt negeren' aanzet" }],
};
