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
const { options, socket, home, logLevel, bridge, onDemand } = await readStdinJson();
const redact = createRedact(mcp.secrets(options, home));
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

// What the MCP server says about itself: { version, instructions, capabilities,
// tools, lists }. Kept in a file, so that a client can connect and see the
// tools while the server sleeps. main removes the file at every start.
let about = null;
const catalogFile = path.join(home, "catalog.json");
const useCatalog = onDemand && !mcp.liveTools && !mcp.local;
const LISTS = {
  "prompts/list": ["prompts", T.ListPromptsResultSchema],
  "resources/list": ["resources", T.ListResourcesResultSchema],
  "resources/templates/list": ["resources", T.ListResourceTemplatesResultSchema],
};

async function learn(client) {
  const tools = [];
  let cursor;
  do {
    const page = await client.request({ method: "tools/list", params: cursor ? { cursor } : {} }, T.ListToolsResultSchema);
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  const capabilities = client.getServerCapabilities() ?? {};
  const lists = {};
  if (useCatalog) {
    for (const [method, [capability, schema]] of Object.entries(LISTS)) {
      if (!capabilities[capability]) continue;
      const list = await client.request({ method, params: {} }, schema).catch(() => null);
      if (list && !list.nextCursor) lists[method] = list; // otherwise ask the server itself
    }
  }
  about = { version: client.getServerVersion()?.version, instructions: client.getInstructions(), capabilities, tools, lists };
  judgeTools();
  log("info", "The MCP server is running", {
    version: about.version,
    read: [...allowed.values()].filter((t) => t.mode === "read").length,
    write: [...allowed.values()].filter((t) => t.mode === "write").length,
    all: [...allowed.values()].filter((t) => t.mode === "all").length,
    withheld: withheld.length,
  });
  if (!useCatalog) return;
  try {
    fs.writeFileSync(`${catalogFile}.new`, JSON.stringify(about), { mode: 0o600 });
    fs.renameSync(`${catalogFile}.new`, catalogFile);
  } catch (err) {
    log("warning", "Could not save the list of tools", { err: String(err) });
  }
}

function judgeTools() {
  const next = new Map();
  const no = [];
  for (const tool of about.tools) {
    const { mode, reason } = mcp.classify(tool, options);
    if (!MODES.includes(mode)) {
      no.push({ tool: tool.name, reason: reason ?? "nog niet beoordeeld door deze app" });
      continue;
    }
    // The clients (Claude, Hermes) use these hints to group and gate tools,
    // so they always follow our own classification. On "all" they are the
    // server's own, with the least safe value where one is missing.
    const annotations = mode === "read"
      ? { ...tool.annotations, readOnlyHint: true, destructiveHint: false }
      : mode === "all" && tool.annotations?.readOnlyHint === true
        ? { ...tool.annotations, destructiveHint: false }
        : { ...tool.annotations, readOnlyHint: false, destructiveHint: tool.annotations?.destructiveHint ?? true };
    const title = toolTitle(mcp, tool);
    next.set(tool.name, { mode, tool: { ...tool, title, annotations: { ...annotations, title } } });
  }
  allowed = next;
  withheld = no;
}

if (useCatalog && fs.existsSync(catalogFile)) {
  try {
    about = JSON.parse(fs.readFileSync(catalogFile, "utf8"));
    judgeTools();
  } catch (err) {
    about = null;
    log("warning", "Could not read the list of tools", { err: String(err) });
  }
}

// Loaded only when used, to keep the other kind of worker small.
const upstream = mcp.local
  ? await (await import("./local.mjs")).createLocal({ load: mcp.local, onConnect: learn, settings: { options, home, log } })
  : mcp.remote
    ? (await import("./remote.mjs")).createRemote({ ...mcp.remote(options), log, onConnect: learn })
  : mcp.entry
    ? (await import("./inprocess.mjs")).createInProcess({ ...mcp.entry(folder), env: mcp.env(options, home, bridge), home, log, redact, onConnect: learn })
    : (await import("./upstream.mjs")).createUpstream({ ...mcp.command(folder), env: mcp.env(options, home, bridge), home, log, onConnect: learn });
/** Starts the server only when nothing is known about it yet. */
const known = async () => { if (!about || !useCatalog) await upstream.connect(); };

/* ---------------- MCP endpoint ---------------- */

const LABEL = { read: "lezen", write: "schrijven", all: "alle tools" };

async function createSession(mode) {
  await known();
  const caps = about.capabilities;
  // Prompts and resources only describe or read, so they belong to "read".
  const extras = mode !== "write" ? { ...(caps.prompts && { prompts: {} }), ...(caps.resources && { resources: {} }) } : {};
  const server = new Server(
    { name: `${id}-${mode}`, title: `${mcp.title} – ${LABEL[mode]}`, version: about.version ?? "0", icons },
    {
      capabilities: { tools: {}, ...extras },
      instructions: `${about.instructions ?? ""}\n\nThis connection offers only the ${mode} tools of ${mcp.title}. A tool named above that is not in the tool list is switched off by the owner.`.trim(),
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
    const result = await upstream.request({ method: "tools/call", params: { name, arguments: prepared } }, T.CallToolResultSchema, { signal: extra.signal });
    return mcp.finish ? mcp.finish(name, result) : result;
  });
  const forward = (request, result) => server.setRequestHandler(request, (req, extra) => (!req.params?.cursor && about.lists[req.method]) ||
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
  options, log, home,
  /** Connects anew and gives the tools as judged: [{ name, mode }]. */
  async reconnect() {
    await upstream.close();
    await upstream.connect();
    return [...allowed.entries()].map(([name, t]) => ({ name, mode: t.mode }));
  },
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
    await known();
    account = await (mcp.status?.(context) ?? []);
  } catch (err) {
    error = redact(err?.message ?? err);
  }
  const names = (mode) => [...allowed.values()].filter((t) => t.mode === mode).map((t) => t.tool.name);
  res.json({
    running: upstream.running(), error, account, withheld, source,
    tools: { read: names("read"), write: names("write"), all: names("all") },
    actions: Object.entries(mcp.actions ?? {}).map(([name, a]) => ({ name, label: a.label, input: a.input ?? null, job: jobView(jobs.get(name)) ?? null })),
    logins: login && options.browser?.token ? login.sites() : [],
  });
});
app.post("/internal/start", async (_req, res) => {
  const ok = await upstream.connect().then(() => true, () => false); // logged there
  res.json({ ok });
});
/* ---------------- buttons on the status page ---------------- */

// An action runs as a job: the button starts it, and the page asks how far it
// is (GET), so a test of many shops can take minutes without a request
// waiting that long. The last job of each action is kept until the next one.
const jobs = new Map(); // action name → { running, started, finished, ok, text, steps }
const jobView = (job) => job && { running: job.running, started: job.started, finished: job.finished, ok: job.ok, text: job.text, steps: job.steps };
app.post("/internal/action/:name", json, async (req, res) => {
  const name = req.params.name;
  const action = Object.hasOwn(mcp.actions ?? {}, name) ? mcp.actions[name] : null;
  if (!action) return res.status(404).json({ ok: false, text: "Onbekende actie" });
  if (jobs.get(name)?.running) return res.json({ ok: true, job: jobView(jobs.get(name)) });
  const job = { running: true, started: Date.now(), finished: null, ok: null, text: "", steps: [] };
  jobs.set(name, job);
  const progress = (steps) => {
    if (!Array.isArray(steps)) return;
    job.steps = steps.slice(0, 30).map((st) => ({
      label: String(st.label ?? "").slice(0, 60), state: ["pending", "running", "ok", "bad"].includes(st.state) ? st.state : "pending",
      text: redact(String(st.text ?? "")).slice(0, 300),
    }));
  };
  const done = Promise.resolve()
    .then(() => action.run(context, String(req.body?.value ?? ""), progress))
    .then((text) => { job.ok = true; job.text = redact(String(text ?? "")).slice(0, 2000); },
      (err) => {
        log("warning", "Action failed", { action: name, err: String(err?.message ?? err) });
        job.ok = false; job.text = redact(err?.message ?? err).slice(0, 2000);
      })
    .finally(() => { job.running = false; job.finished = Date.now(); });
  // A quick action (a code, a key test) answers at once.
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 1_500))]);
  res.json({ ok: true, job: jobView(job) });
});
app.get("/internal/action/:name", (req, res) => res.json({ ok: true, job: jobView(jobs.get(req.params.name)) ?? null }));
/* ---------------- signing in in the browser (core/login.mjs) ---------------- */

const login = mcp.login ? (await import("./login.mjs")).createLogin({ mcp, options, home, log }) : null;
// After a sign-in the source needs the new cookies: main starts this worker
// again (exit code 75, "new settings").
const restartSoon = () => setTimeout(() => process.exit(75), 300);
const viewRoute = (verb, handler) => app.post(`/internal/login/:site/${verb}`, json, async (req, res) => {
  if (!login) return res.status(404).json({ ok: false, text: "Geen inloggen voor deze MCP" });
  try {
    res.json({ ok: true, ...(await handler(req.params.site, req.body ?? {})) });
  } catch (err) {
    res.json({ ok: false, text: redact(err?.message ?? err) });
  }
});
viewRoute("start", async (site) => { await login.start(site); return {}; });
viewRoute("frame", (site) => login.frame(site));
viewRoute("input", async (site, body) => { await login.input(site, body.event); return {}; });
viewRoute("finish", async (site) => { const text = await login.finish(site); restartSoon(); return { text }; });
viewRoute("cancel", async () => { await login.cancel(); return {}; });
viewRoute("forget", async (site) => { const text = login.forget(site); restartSoon(); return { text }; });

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
if (!onDemand) upstream.connect().catch(() => undefined);
// Renews kept sessions now and then, while the MCP is in use.
if (login && options.browser?.token) {
  setTimeout(() => login.refresh(), 10_000).unref();
  setInterval(() => login.refresh(), 6 * 60 * 60_000).unref();
}

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, async () => {
    setTimeout(() => process.exit(0), 4_000).unref();
    listener.close();
    await upstream.close();
    process.exit(0);
  });
}
