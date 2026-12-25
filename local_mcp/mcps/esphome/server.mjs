// Passes MCP messages from stdio on to the MCP server that Home Assistant has
// for ESPHome. Goes through core/bridge.mjs, so it holds no token.
import http from "node:http";
import readline from "node:readline";

// Home Assistant itself ends an MCP call after 60 seconds.
const TIMEOUT_MS = 90_000;
let protocolVersion = "";
// Home Assistant calls a tool "esphome-device-builder__get_config", while the
// descriptions of the tools refer to each other as "get_config".
const fullName = new Map();

const post = (message) => new Promise((resolve, reject) => {
  const body = Buffer.from(JSON.stringify(message));
  const headers = { "content-type": "application/json", "content-length": body.length, ...(protocolVersion && { "mcp-protocol-version": protocolVersion }) };
  const req = http.request({ socketPath: process.env.BRIDGE_SOCKET, path: "/", method: "POST", headers, signal: AbortSignal.timeout(TIMEOUT_MS) }, (res) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c)).on("error", reject).on("end", () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString("utf8") }));
  });
  req.on("error", reject);
  req.end(body);
});

const REASONS = {
  401: "Home Assistant refused this app's access",
  403: "Home Assistant refused access to the ESPHome tools",
  404: "Home Assistant has no such tool set: check llm_api_id, the MCP Server integration, and that ESPHome Device Builder is added in the Model Context Protocol integration",
  502: "Home Assistant is not reachable (starting up?)",
};
const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

readline.createInterface({ input: process.stdin }).on("line", async (line) => {
  if (!line.trim()) return;
  const message = JSON.parse(line);
  const wantsAnswer = message.id !== undefined && message.method !== undefined;
  const full = message.method === "tools/call" && fullName.get(message.params?.name);
  if (full) message.params.name = full;
  try {
    const { status, text } = await post(message);
    if (!wantsAnswer) return;
    if (status !== 200) throw new Error(REASONS[status] ?? `Home Assistant answered HTTP ${status}`);
    const answer = JSON.parse(text);
    if (message.method === "initialize") protocolVersion = answer.result?.protocolVersion ?? "";
    for (const tool of (message.method === "tools/list" && answer.result?.tools) || []) {
      const short = tool.name.split("__").pop();
      fullName.set(short, tool.name);
      tool.name = short;
    }
    send(answer);
  } catch (err) {
    if (wantsAnswer) send({ jsonrpc: "2.0", id: message.id, error: { code: -32603, message: String(err?.message ?? err) } });
  }
});
