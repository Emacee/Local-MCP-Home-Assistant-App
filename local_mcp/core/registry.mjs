// The MCPs in this app. Adding one = a folder in mcps/ plus its id here,
// a user in the Dockerfile and its options in config.yaml.
export const MCP_IDS = ["nlgov", "marktplaats", "picnic", "fli", "pricewatch", "aanbod", "autoscout24", "autoparts", "tyres", "diy", "solar", "fashion", "deals", "ikea", "airbnb", "chrono24", "genius", "rdw", "esphome", "homeassistant"];
// "all": one address with every tool, for an MCP that is passed on as it is
// (Home Assistant); its own hints say which tools only read.
export const MODES = ["read", "write", "all"];
export const loadMcp = async (id) => {
  if (!MCP_IDS.includes(id)) throw new Error(`Unknown MCP: ${id}`);
  return (await import(`../mcps/${id}/mcp.mjs`)).default;
};
