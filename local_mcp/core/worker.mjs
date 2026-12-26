// One MCP: `node worker.mjs <id>`, running as that MCP's own user.
//
// Listens on a unix socket for the front. /read/mcp and /write/mcp offer the
// same MCP server with a different set of tools. Requests are stateless: every
// request gets a fresh MCP session object, so nothing is remembered between
// requests or between clients.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import * as T from "@modelcontextprotocol/sdk/types.js";
import { loadMcp, MODES } from "./registry.mjs";
import { createLog, createRedact, parseSource, readStdinJson, toolTitle } from "./util.mjs";

const id = process.argv[2];
const mcp = await loadMcp(id);
const { options, socket, home, logLevel, bridge } = await readStdinJson();
const redact = createRedact(mcp.secrets(options));
const log = createLog(id, logLevel, redact);

const folder = fileURLToPath(new URL(`../mcps/${id}/`, import.meta.url));
const source = parseSource(fs.readFileSync(path.join(folder, "source.yaml"), "utf8"));
const iconFile = new URL("../icon.png", import.meta.url);
const icons = fs.existsSync(iconFile)
  ? [{ src: `data:image/png;base64,${fs.readFileSync(iconFile).toString("base64")}`, mimeType: "image/png", sizes: ["128x128"] }]
  : [];

/* ---------------- tools ---------------- */

// name → { tool, mode } for what may be used, plus why the rest may not.
let allowed = new Map();
let withheld = [];

async function loadTools(client) {
  const next = new Map();
  const no = [];
  let cursor;
  do {
    const page = await client.request({ method: "tools/list", params: cursor ? { cursor } : {} }, T.ListToolsResultSchema);
    for (const tool of page.tools) {
      const { mode, reason } = mcp.classify(tool, options);
      if (!MODES.includes(mode)) {
        no.push({ tool: tool.name, reason: reason ?? "nog niet beoordeeld door deze app" });
        continue;
      }
      // The clients (Claude, Hermes) use these hints to group and gate tools,
      // so they always follow our own classification.
      const annotations = mode === "read"
        ? { ...tool.annotations, readOnlyHint: true, destructiveHint: false }
        : { ...tool.annotations, readOnlyHint: false, destructiveHint: tool.annotations?.destructiveHint ?? true };
      const title = toolTitle(mcp, tool);
      next.set(tool.name, { mode, tool: { ...tool, title, annotations: { ...annotations, title } } });
    }
    cursor = page.nextCursor;
  } while (cursor);
  allowed = next;
  withheld = no;
  log("info", "The MCP server is running", {
    version: client.getServerVersion()?.version,
    read: [...next.values()].filter((t) => t.mode === "read").length,
    write: [...next.values()].filter((t) => t.mode === "write").length,
    withheld: no.length,
  });
}

// Loaded only when used, to keep the other kind of worker small.
const upstream = mcp.local
  ? await (await import("./local.mjs")).createLocal({ load: mcp.local, onConnect: loadTools })
  : (await import("./upstream.mjs")).createUpstream({ ...mcp.command(folder), env: mcp.env(options, home, bridge), home, log, onConnect: loadTools });

/* ---------------- MCP endpoint ---------------- */

const LABEL = { read: "lezen", write: "schrijven" };

async function createSession(mode) {
  const client = await upstream.connect();
  const caps = client.getServerCapabilities() ?? {};
  // Prompts and resources only describe or read, so they belong to "read".
  const extras = mode === "read" ? { ...(caps.prompts && { prompts: {} }), ...(caps.resources && { resources: {} }) } : {};
  const server = new Server(
    { name: `${id}-${mode}`, title: `${mcp.title} – ${LABEL[mode]}`, version: client.getServerVersion()?.version ?? "0", icons },
    {
      capabilities: { tools: {}, ...extras },
      instructions: `${client.getInstructions() ?? ""}\n\nThis connection offers only the ${mode} tools of ${mcp.title}. A tool named above that is not in the tool list is switched off by the owner.`.trim(),
    },
  );
  server.setRequestHandler(T.ListToolsRequestSchema, () => ({
    tools: [...allowed.values()].filter((t) => t.mode === mode).map((t) => t.tool),
  }));
  server.setRequestHandler(T.CallToolRequestSchema, async (req, extra) => {
    const { name, arguments: args } = req.params;
    if (allowed.get(name)?.mode !== mode) {
      log("warning", "Refused a tool", { tool: String(name).slice(0, 80), mode });
      return { content: [{ type: "text", text: `Tool "${name}" is not available on this ${mode} connection.` }], isError: true };
    }
    log("debug", "Tool call", { tool: name, mode });
    let prepared = args ?? {};
    try {
      if (mcp.prepare) prepared = mcp.prepare(name, prepared, options);
    } catch (err) {
      return { content: [{ type: "text", text: err.message }], isError: true };
    }
    return upstream.request({ method: "tools/call", params: { name, arguments: prepared } }, T.CallToolResultSchema, { signal: extra.signal });
  });
  const forward = (request, result) => server.setRequestHandler(request, (req, extra) =>
    upstream.request({ method: req.method, params: req.params ?? {} }, result, { signal: extra.signal }));
  if (extras.prompts) {
    forward(T.ListPromptsRequestSchema, T.ListPromptsResultSchema);
    forward(T.GetPromptRequestSchema, T.GetPromptResultSchema);
  }
  if (extras.resources) {
    forward(T.ListResourcesRequestSchema, T.ListResourcesResultSchema);
    forward(T.ListResourceTemplatesRequestSchema, T.ListResourceTemplatesResultSchema);
    forward(T.ReadResourceRequestSchema, T.ReadResourceResultSchema);
  }
  return server;
}

const rpcError = (res, status, code, message) => res.status(status).json({ jsonrpc: "2.0", error: { code, message }, id: null });
const app = express();
app.disable("x-powered-by");
const json = express.json({ limit: "4mb" });

for (const mode of mcp.modes(options)) {
  app.post(`/${mode}/mcp`, json, async (req, res) => {
    let server;
    try {
      server = await createSession(mode);
    } catch {
      return rpcError(res, 503, -32000, `${mcp.title} is not running; see the app's log in Home Assistant`);
    }
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => {
      transport.close().catch(() => undefined);
      server.close().catch(() => undefined);
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });
  app.all(`/${mode}/mcp`, (_req, res) => res.set("Allow", "POST").status(405).json({ error: "method_not_allowed" }));
}

/* ---------------- for the status page (front only) ---------------- */

const context = {
  options, log,
  async call(name, args = {}) {
    const result = await upstream.request({ method: "tools/call", params: { name, arguments: args } }, T.CallToolResultSchema);
    const text = redact(result.content?.find((c) => c.type === "text")?.text ?? "");
    if (result.isError) throw new Error(text || "mislukt");
    return { ...result, text };
  },
};

app.get("/internal/status", async (_req, res) => {
  let account = [];
  let error = "";
  try {
    await upstream.connect();
    account = await (mcp.status?.(context) ?? []);
  } catch (err) {
    error = redact(err?.message ?? err);
  }
  const names = (mode) => [...allowed.values()].filter((t) => t.mode === mode).map((t) => t.tool.name);
  res.json({
    running: upstream.running(), error, account, withheld, source,
    tools: { read: names("read"), write: names("write") },
    actions: Object.entries(mcp.actions ?? {}).map(([name, a]) => ({ name, label: a.label, input: a.input ?? null })),
  });
});
app.post("/internal/action/:name", json, async (req, res) => {
  const action = Object.hasOwn(mcp.actions ?? {}, req.params.name) ? mcp.actions[req.params.name] : null;
  if (!action) return res.status(404).json({ ok: false, text: "Onbekende actie" });
  try {
    res.json({ ok: true, text: redact(await action.run(context, String(req.body?.value ?? ""))) });
  } catch (err) {
    log("warning", "Action failed", { action: req.params.name, err: String(err?.message ?? err) });
    res.json({ ok: false, text: redact(err?.message ?? err) });
  }
});
app.use((_req, res) => res.status(404).json({ error: "not_found" }));
app.use((err, _req, res, _next) => {
  if (res.headersSent) return res.end();
  log("warning", "Request failed", { err: String(err) });
  res.status(err.status ?? 500).json({ error: "bad_request" });
});

fs.rmSync(socket, { force: true });
const listener = app.listen(socket, (err) => {
  if (err) {
    log("error", "Could not open the socket", { err: String(err) });
    process.exit(1);
  }
  fs.chmodSync(socket, 0o660); // group = front, from the folder's setgid bit
});
upstream.connect().catch(() => undefined);

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, async () => {
    setTimeout(() => process.exit(0), 4_000).unref();
    listener.close();
    await upstream.close();
    process.exit(0);
  });
}
