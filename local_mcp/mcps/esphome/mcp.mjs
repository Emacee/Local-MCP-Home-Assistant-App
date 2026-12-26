// ESPHome: the MCP server of ESPHome Device Builder, as Home Assistant serves
// it. Devices, YAML and firmware.
import path from "node:path";

// Every reviewed tool; one that is not listed stays hidden.
export const TOOLS = {
  read: { mode: "read", option: null, tools: [
    "list_devices", "get_config", "validate_config", "get_job", "get_logs", "search_components",
    "get_component", "get_config_components", "search_boards", "list_secret_names",
    "list_automations", "get_available_automations", "get_automation_docs",
  ] },
  changes: { mode: "write", option: "allow_changes", tools: [
    "update_config", "edit_config", "add_component", "set_secret", "create_device",
    "upsert_automation", "delete_automation",
  ] },
  install: { mode: "write", option: "allow_install", tools: ["compile", "install", "cancel_job"] },
};
const groupOf = new Map(Object.values(TOOLS).flatMap((group) => group.tools.map((tool) => [tool, group])));
const on = (group, options) => group.option === null || options[group.option] === true;

export default {
  id: "esphome",
  title: "ESPHome",
  uid: 2007,
  modes: (options) => ["read", ...(Object.values(TOOLS).some((g) => g.mode === "write" && on(g, options)) ? ["write"] : [])],
  // The only thing this MCP may ask of Home Assistant; see core/bridge.mjs.
  homeAssistant: (options) => `mcp/${encodeURIComponent(options.llm_api_id || "mcp-5c53de3b_esphome")}`,
  command: (folder) => ({ command: process.execPath, args: [path.join(folder, "server.mjs")] }),
  env: (_options, _home, bridge) => ({ BRIDGE_SOCKET: bridge }),
  // The tools come from Home Assistant and change with ESPHome itself.
  liveTools: true,
  secrets: () => [],
  classify(tool, options) {
    const group = groupOf.get(tool.name);
    if (!group) return {};
    return on(group, options) ? { mode: group.mode } : { reason: `${group.option} staat uit` };
  },
  // Passwords stay in Home Assistant: YAML refers to them as !secret <name>.
  prepare(name, args) {
    if (name === "get_config" && /secrets\.ya?ml/i.test(String(args.configuration))) {
      throw new Error("Reading secrets.yaml is blocked by this app. Use list_secret_names, and refer to a secret as '!secret <name>'.");
    }
    return args;
  },
  status: () => [{ state: "ok", text: "verbonden via Home Assistant" }],
};
