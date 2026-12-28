// The gateway of the shared browser. It listens on port 9222 and speaks the
// Chrome DevTools Protocol (CDP) that Playwright's connectOverCDP uses:
//   GET  /health                          for the Supervisor's watchdog
//   POST /pair                            gives the token to Local MCP, once
//   GET  /<mcp>~<key>/json/version            starts that MCP's Chromium
//   WS   /<mcp>~<key>/devtools/browser/<id>   the connection itself
// Every MCP gets a Chromium of its own, as a user of its own, so that one MCP
// can never see the pages or cookies of another (over CDP a client controls
// its whole browser). <key> is HMAC-SHA256(access_token, "mcp:" + <mcp>):
// Local MCP holds the access_token and gives each MCP only its own key.
// A Chromium starts at the first request and stops when its MCP has not been
// connected for idle_minutes. Every start has a fresh profile: cookies and
// other state belong to the MCPs, not to this app.
import { spawn } from "node:child_process";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const DATA = process.env.DATA_DIR ?? "/data";
const PORT = Number(process.env.PORT ?? 9222);
// Chromium's own ports, on 127.0.0.1 only: one per MCP from here.
const CDP_BASE = PORT + 100;
const MAX_BROWSERS = 8;
const SUPERVISOR = process.env.SUPERVISOR_API ?? "http://supervisor";
// A user per browser: 1001, 1002, ...
const BROWSER_UID = 1000;

const options = JSON.parse(fs.readFileSync(path.join(DATA, "options.json"), "utf8"));
const LEVELS = { debug: 0, info: 1, warning: 2, error: 3 };
const level = LEVELS[options.log_level] ?? 1;
const log = (severity, msg, extra) => {
  if ((LEVELS[severity] ?? 1) < level) return;
  process.stderr.write(`${JSON.stringify({ time: new Date().toISOString(), level: severity, source: "browser", msg, ...extra })}\n`);
};
const idleMs = Math.max(1, Number(options.idle_minutes ?? 3)) * 60_000;

/* ---------------- access token ---------------- */

async function ensureAccessToken() {
  const configured = String(options.access_token ?? "").trim();
  if (configured) {
    if (configured.length < 24) {
      log("error", "access_token is shorter than 24 characters; clear it to have a safe one generated");
      process.exit(1);
    }
    return configured;
  }
  const file = path.join(DATA, "access_token");
  if (!fs.existsSync(file)) fs.writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  const token = fs.readFileSync(file, "utf8").trim();
  try {
    const res = await fetch(`${SUPERVISOR}/addons/self/options`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ options: { ...options, access_token: token } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    fs.rmSync(file);
    log("info", "Generated an access token; it is in the Configuration tab (access_token). Local MCP picks it up by itself.");
  } catch (err) {
    log("warning", "Could not save the generated access token in the Configuration tab; enter one there yourself", { err: String(err) });
  }
  return token;
}

const token = await ensureAccessToken();

/** The key of one MCP; Local MCP computes the same (core/main.mjs). */
export const keyFor = (master, mcp) => createHmac("sha256", master).update(`mcp:${mcp}`).digest("hex");

/** { mcp, rest } for a path with a valid key, or null. */
function authorized(url) {
  const match = /^\/([a-z0-9_]{1,32})~([0-9a-f]{64})(\/.*)?$/.exec(url ?? "");
  if (!match) return null;
  const given = Buffer.from(match[2]);
  const wanted = Buffer.from(keyFor(token, match[1]));
  if (!timingSafeEqual(given, wanted)) return null;
  return { mcp: match[1], rest: match[3] ?? "/" };
}

/* ---------------- pairing ---------------- */

// Local MCP asks for the token itself, so nobody has to copy it. Only a
// request from the address of Local MCP's own container gets it, and only
// once per token: clear access_token here to pair again.
const PAIR_HOST = process.env.PAIR_HOST ?? os.hostname().replace(/-browser$/, "-local-mcp");
const pairedFile = path.join(DATA, "paired");
const tokenHash = createHash("sha256").update(token).digest("hex");
const paired = () => fs.existsSync(pairedFile) && fs.readFileSync(pairedFile, "utf8").trim() === tokenHash;

async function pair(req, res) {
  if (paired()) return res.writeHead(409, { "Content-Type": "application/json" }).end('{"error":"already_paired"}');
  const peer = String(req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
  let allowed = [];
  try { allowed = (await dns.lookup(PAIR_HOST, { all: true })).map((a) => a.address); } catch { /* not installed */ }
  if (!allowed.includes(peer)) {
    log("warning", "Refused to pair: the request does not come from Local MCP", { from: peer });
    return res.writeHead(403).end();
  }
  fs.writeFileSync(pairedFile, tokenHash, { mode: 0o600 });
  log("info", "Gave the access token to Local MCP");
  res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ token }));
}

/* ---------------- Chromium ---------------- */

const browsers = new Map(); // mcp → { slot, chromium, xvfb, profile, ready, clients, idleTimer, stopping }
const slots = new Map(); // mcp → number, kept while the gateway runs
const exiting = new Map(); // mcp → promise: a Chromium still stopping, on the port the next one needs

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpVersion(port) {
  const res = await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(2_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function removeProfile(profile, mcp) {
  for (let i = 0; i < 10; i++) {
    try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3 }); return; } catch (err) {
      if (i === 9) log("warning", "Could not remove a profile", { mcp, err: String(err) });
      await sleep(500);
    }
  }
}

function slotOf(mcp) {
  if (!slots.has(mcp)) {
    if (slots.size >= MAX_BROWSERS) throw new Error("too many MCPs use the browser");
    slots.set(mcp, slots.size + 1);
  }
  return slots.get(mcp);
}

function startBrowser(mcp) {
  const slot = slotOf(mcp);
  const uid = BROWSER_UID + slot;
  const port = CDP_BASE + slot;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `chromium-${mcp}-`));
  fs.chownSync(profile, uid, uid);
  fs.chmodSync(profile, 0o700);
  const env = { PATH: process.env.PATH, HOME: profile, LANG: "en_US.UTF-8" };
  let xvfb = null;
  if (!options.headless) {
    // A virtual screen: a browser with a window passes more bot checks than
    // a headless one.
    const display = `:${100 + slot}`;
    xvfb = spawn("Xvfb", [display, "-screen", "0", "1440x900x24", "-nolisten", "tcp"], { uid, gid: uid, stdio: "ignore", env });
    xvfb.on("error", (err) => log("error", "Could not start Xvfb", { mcp, err: String(err) }));
    env.DISPLAY = display;
  }
  const args = [
    `--remote-debugging-port=${port}`, "--remote-debugging-address=127.0.0.1",
    `--user-data-dir=${profile}`,
    ...(options.headless ? ["--headless=new"] : []),
    // A container has no user namespaces for Chromium's sandbox; Chromium
    // runs as a user of its own instead.
    "--no-sandbox",
    "--no-first-run", "--no-default-browser-check", "--disable-dev-shm-usage",
    // No GPU: Chromium's own software renderer, so pages still see WebGL.
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--disable-extensions", "--disable-sync", "--disable-background-networking",
    "--disable-component-update", "--metrics-recording-only", "--mute-audio", "--password-store=basic",
    "--disable-blink-features=AutomationControlled", "--window-size=1440,900", "--lang=nl-NL,nl,en-US,en",
    // Memory: fewer renderer processes, and a cap on each page's JavaScript heap.
    "--renderer-process-limit=2", "--js-flags=--max-old-space-size=256",
    "about:blank",
  ];
  const chromium = spawn("chromium", args, { uid, gid: uid, stdio: ["ignore", "ignore", "pipe"], env });
  chromium.stderr.on("data", (chunk) => {
    for (const line of String(chunk).split("\n")) if (line.trim()) log("debug", "chromium", { mcp, line });
  });
  chromium.on("error", (err) => log("error", "Could not start Chromium", { mcp, err: String(err) }));
  const current = { mcp, port, chromium, xvfb, profile, clients: 0, idleTimer: null, stopping: false };
  let exited;
  exiting.set(mcp, new Promise((resolve) => { exited = resolve; }));
  chromium.on("exit", (code, signal) => {
    xvfb?.kill();
    clearTimeout(current.idleTimer);
    // Chromium's helper processes can still be writing in the profile for a
    // moment, so a failed removal is tried again rather than fatal.
    removeProfile(profile, mcp).finally(exited);
    if (browsers.get(mcp) === current) {
      browsers.delete(mcp);
      if (!current.stopping) log("warning", "Chromium stopped", { mcp, code, signal });
    }
  });
  current.ready = (async () => {
    for (let i = 0; i < 100; i++) {
      if (chromium.exitCode !== null) throw new Error("Chromium did not start");
      try { return await cdpVersion(port); } catch { await sleep(200); }
    }
    throw new Error("Chromium did not answer within 20 seconds");
  })();
  current.ready.then((v) => log("info", "Chromium started", { mcp, version: v.Browser }), (err) => {
    log("error", "Could not start Chromium", { mcp, err: String(err) });
    stopBrowser(current, "failed");
  });
  return current;
}

function stopBrowser(current, why) {
  if (!current || current.stopping) return;
  current.stopping = true;
  if (browsers.get(current.mcp) === current) browsers.delete(current.mcp);
  current.chromium.kill("SIGTERM");
  setTimeout(() => current.chromium.kill("SIGKILL"), 5_000).unref();
  if (why === "idle") log("info", "Chromium stopped: idle", { mcp: current.mcp });
}

async function ensureBrowser(mcp) {
  let current = browsers.get(mcp);
  if (!current) {
    await exiting.get(mcp);
    current = browsers.get(mcp); // another request may have started it meanwhile
  }
  if (!current) {
    current = startBrowser(mcp);
    browsers.set(mcp, current);
  }
  clearTimeout(current.idleTimer);
  await current.ready;
  return current;
}

function scheduleIdle(current) {
  clearTimeout(current.idleTimer);
  if (current.clients === 0 && !current.stopping) current.idleTimer = setTimeout(() => stopBrowser(current, "idle"), idleMs);
}

/* ---------------- HTTP and WebSocket ---------------- */

const server = http.createServer(async (req, res) => {
  if (req.url === "/health") return res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
  if (req.url === "/pair" && req.method === "POST") return pair(req, res);
  const auth = authorized(req.url);
  if (auth === null) return res.writeHead(401).end();
  if (req.method !== "GET" || !/^\/json\/version\/?$/.test(auth.rest)) return res.writeHead(404).end();
  try {
    const current = await ensureBrowser(auth.mcp);
    const version = await cdpVersion(current.port);
    const id = new URL(version.webSocketDebuggerUrl).pathname;
    version.webSocketDebuggerUrl = `ws://${req.headers.host}${req.url.replace(/\/json\/version\/?$/, "")}${id}`;
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(version));
    scheduleIdle(current); // a client that asks but never connects
  } catch (err) {
    res.writeHead(503, { "Content-Type": "application/json" }).end(JSON.stringify({ error: String(err.message ?? err) }));
  }
});

server.on("upgrade", async (req, socket, head) => {
  const auth = authorized(req.url);
  if (auth === null || !auth.rest.startsWith("/devtools/")) {
    socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
    return;
  }
  const rest = auth.rest;
  let current;
  try {
    current = await ensureBrowser(auth.mcp);
  } catch {
    socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
    return;
  }
  current.clients++;
  let counted = true;
  const done = () => { if (counted) { counted = false; current.clients--; scheduleIdle(current); } };
  socket.on("close", done);
  socket.on("error", done);
  const upstream = net.connect(current.port, "127.0.0.1", () => {
    const headers = Object.entries(req.headers)
      .filter(([name]) => name !== "host")
      .map(([name, value]) => `${name}: ${value}`).join("\r\n");
    upstream.write(`GET ${rest} HTTP/1.1\r\nhost: 127.0.0.1:${current.port}\r\n${headers}\r\n\r\n`);
    if (head?.length) upstream.write(head);
    upstream.pipe(socket);
    socket.pipe(upstream);
  });
  upstream.on("error", () => socket.destroy());
  upstream.on("close", () => socket.destroy());
  socket.on("close", () => upstream.destroy());
});

server.listen(PORT, () => log("info", "Waiting for MCPs", { port: PORT, idle_minutes: idleMs / 60_000, headless: Boolean(options.headless) }));

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    for (const current of browsers.values()) { current.stopping = true; current.chromium.kill("SIGTERM"); current.xvfb?.kill(); }
    server.close();
    setTimeout(() => process.exit(0), 1_000).unref();
  });
}
