// The only process with a network port. Checks who is calling and passes an
// MCP request on to the socket of exactly one MCP. It keeps no settings or
// credentials of any MCP and never looks inside a request or an answer.
import http from "node:http";
import net from "node:net";
import path from "node:path";
import fs from "node:fs";
import express from "express";
import { createOAuth } from "./oauth.mjs";
import { ask, statusApp } from "./page.mjs";
import { createSleep } from "./sleep.mjs";
import { createLog, createRedact, readStdinJson } from "./util.mjs";

const { accessToken, logLevel, mcps, idleMs, port, ingressPort, publicUrl, version } = await readStdinJson();
const log = createLog("front", logLevel, createRedact([accessToken]));
const MAX_BODY = 4 * 1024 * 1024;

const endpoints = new Map();
for (const mcp of mcps) {
  for (const mode of mcp.modes) {
    const address = `${mcp.id}/${mode}`;
    endpoints.set(address, { address, id: mcp.id, mode, title: mcp.title, socket: mcp.socket });
  }
}
const find = (id, mode) => endpoints.get(`${id}/${mode}`);

let publicOrigin = "";
if (publicUrl) {
  try { publicOrigin = new URL(publicUrl).origin; } catch { log("warning", "public_url is not a valid URL", { publicUrl }); }
}
// From the settings when possible: the Host header is up to the caller.
const origin = (req) => publicOrigin || `${req.protocol}://${req.get("host")}`;

const oauth = createOAuth({ file: path.join(process.env.HOME, "oauth.json"), accessToken, origin, find, log });

// Right after a start an MCP may need a few seconds before its socket answers.
const START_WAIT_MS = 20_000;
const answers = (socketPath) => new Promise((resolve) => {
  const socket = net.connect(socketPath);
  socket.once("connect", () => { socket.destroy(); resolve(true); });
  socket.once("error", () => resolve(false));
});
async function waitForSocket(socketPath, res) {
  const until = Date.now() + START_WAIT_MS;
  while (!res.destroyed && Date.now() < until && !(await answers(socketPath))) await new Promise((r) => setTimeout(r, 50));
}

const sleep = createSleep({ mcps, idleMs, log, send: (message) => { if (process.connected) process.send(message); } });
process.on("message", (message) => { if (message?.ended) sleep.ended(message.ended); });

/** Asks an MCP something for the status page; wakes it when needed. */
async function askAwake(mcp, method, path, body, lingerMs) {
  const { ready, release } = sleep.hold(mcp.id, lingerMs);
  try {
    await ready;
    await waitForSocket(mcp.socket, {});
    return await ask(mcp, method, path, body);
  } finally {
    release();
  }
}

// Every MCP runs once after a start, so that its list of tools is known and a
// problem shows in the log. One at a time: together they need the most memory.
async function introduce() {
  for (const mcp of mcps.filter((m) => m.onDemand)) {
    await askAwake(mcp, "POST", "/internal/start", {}, 0).catch((err) => log("warning", "An MCP does not answer", { mcp: mcp.id, err: String(err) }));
  }
  if (mcps.some((m) => m.onDemand)) log("info", "Every MCP is known; they start when they are used");
}

const app = express();
app.disable("x-powered-by");
app.set("trust proxy", "loopback, linklocal, uniquelocal");
app.get("/health", (_req, res) => res.json({ ok: true, name: "local-mcp" }));

const iconFile = new URL("../icon.png", import.meta.url);
if (fs.existsSync(iconFile)) {
  const icon = fs.readFileSync(iconFile);
  app.get(["/favicon.ico", "/icon.png", "/apple-touch-icon.png"], (_req, res) => res.set("Cache-Control", "public, max-age=86400").type("png").send(icon));
}

app.all("/:id/:mode/mcp", async (req, res) => {
  const ep = find(req.params.id, req.params.mode);
  if (!ep) return res.status(404).json({ error: "not_found" });
  const token = /^bearer\s+(\S+)\s*$/i.exec(req.headers.authorization ?? "")?.[1];
  if (!token || !oauth.valid(token, ep)) {
    res.set("WWW-Authenticate", `Bearer resource_metadata="${oauth.metadataUrl(req, ep)}"`);
    return res.status(401).json({ error: "unauthorized" });
  }
  if (Number(req.headers["content-length"] ?? 0) > MAX_BODY) return res.status(413).json({ error: "too_large" });

  const { ready, release } = sleep.hold(ep.id);
  res.once("close", release);
  await ready;
  await waitForSocket(ep.socket, res);
  if (res.destroyed) return;

  // An allow list: no token, cookie or address of the caller goes along.
  const headers = { host: "localhost" };
  for (const [name, value] of Object.entries(req.headers)) {
    if (["content-type", "content-length", "accept", "transfer-encoding"].includes(name) || name.startsWith("mcp-")) headers[name] = value;
  }
  const upstream = http.request({ socketPath: ep.socket, path: `/${ep.mode}/mcp`, method: req.method, headers }, (answer) => {
    res.status(answer.statusCode);
    for (const name of ["content-type", "content-length", "allow", "mcp-session-id"]) if (answer.headers[name]) res.set(name, answer.headers[name]);
    res.set("Cache-Control", "no-store");
    answer.pipe(res);
  });
  upstream.on("error", (err) => {
    if (res.headersSent) return res.destroy();
    if (!res.destroyed) {
      log("warning", "MCP does not answer", { address: ep.address, err: String(err) });
      res.status(503).json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: `${ep.title} is not running` } });
    }
  });
  res.on("close", () => upstream.destroy());
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY) { upstream.destroy(); req.destroy(); }
  });
  req.pipe(upstream);
});
app.use(oauth.router);
app.use((_req, res) => res.status(404).json({ error: "not_found" }));
app.use((err, _req, res, _next) => (res.headersSent ? res.end() : res.status(err.status ?? 500).json({ error: "bad_request" })));

const listening = (what) => (err) => {
  if (err) { log("error", `${what} could not start`, { err: String(err) }); process.exit(1); }
  log("info", `${what} is listening`);
};
const servers = [
  app.listen(port, listening(`MCP on port ${port}`)),
  statusApp({ mcps, ask: askAwake, oauth, origin: publicOrigin, port, version, log }).listen(ingressPort, listening("Status page")),
];
introduce();
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => { for (const s of servers) s.close(); setTimeout(() => process.exit(0), 200); });
