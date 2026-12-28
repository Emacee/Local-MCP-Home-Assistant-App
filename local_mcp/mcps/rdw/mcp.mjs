// RDW: everything the RDW's open data knows about a Dutch number plate. Needs
// no account; it only reads opendata.rdw.nl.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const TOOLS = ["rdw-license-plate-lookup"];
const here = path.dirname(fileURLToPath(import.meta.url));

export default {
  id: "rdw",
  title: "RDW (kentekens)",
  label: "RDW",
  uid: 2016,
  modes: () => ["read"],
  // Runs inside its worker and shares its MCP SDK (core/inprocess.mjs).
  entry: (folder) => ({
    entry: pathToFileURL(path.join(folder, "server/build/index.mjs")).href,
    redirect: { express: pathToFileURL(path.join(here, "express-stub.mjs")).href },
  }),
  env: () => ({}),
  secrets: () => [],
  // The source marks its one tool with no hints; it only reads.
  classify: (tool) => (TOOLS.includes(tool.name) ? { mode: "read" } : { reason: "onbekend" }),
  status: () => [{ state: "ok", text: "werkt zonder account" }],
};
