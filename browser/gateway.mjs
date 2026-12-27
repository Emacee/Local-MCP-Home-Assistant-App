// The gateway of the shared browser. It listens on port 9222 and speaks the
// Chrome DevTools Protocol (CDP) that Playwright's connectOverCDP uses:
//   GET  /health                          for the Supervisor's watchdog
//   POST /pair                            gives the token to Local MCP, once
//   GET  /<token>/json/version            starts Chromium if needed
//   WS   /<token>/devtools/browser/<id>   the connection itself
// Chromium starts at the first request and stops when no client has been
// connected for idle_minutes. It runs as its own user, with a fresh profile
// every time: cookies and other state belong to the MCPs, not to this app.
import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const DATA = process.env.DATA_DIR ?? "/data";
const PORT = Number(process.env.PORT ?? 9222);
const CDP_PORT = PORT + 1; // Chromium's own port, on 127.0.0.1 only
const SUPERVISOR = process.env.SUPERVISOR_API ?? "http://supervisor";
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
const tokenBytes = Buffer.from(token);

/** The path without its token, or null when the token is wrong. */
function authorized(url) {
  const match = /^\/([^/?]+)(\/.*)?$/.exec(url ?? "");
  if (!match) return null;
  const given = Buffer.from(decodeURIComponent(match[1]));
  if (given.length !== tokenBytes.length || !timingSafeEqual(given, tokenBytes)) return null;
  return match[2] ?? "/";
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

let browser = null; // { chromium, xvfb, profile, ready }
let clients = 0;
let idleTimer = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cdpVersion() {
  const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`, { signal: AbortSignal.timeout(2_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function startBrowser() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "chromium-"));
  fs.chownSync(profile, BROWSER_UID, BROWSER_UID);
  const env = { PATH: process.env.PATH, HOME: profile, LANG: "en_US.UTF-8" };
  let xvfb = null;
  if (!options.headless) {
    // A virtual screen: a browser with a window passes more bot checks than
    // a headless one.
    xvfb = spawn("Xvfb", [":99", "-screen", "0", "1440x900x24", "-nolisten", "tcp"], { uid: BROWSER_UID, gid: BROWSER_UID, stdio: "ignore", env });
    env.DISPLAY = ":99";
  }
  const args = [
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profile}`,
    ...(options.headless ? ["--headless=new"] : []),
    // A container has no user namespaces for Chromium's sandbox; Chromium
    // runs as its own user instead.
    "--no-sandbox",
    "--no-first-run", "--no-default-browser-check", "--disable-dev-shm-usage",
    // No GPU: Chromium's own software renderer, so pages still see WebGL.
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--disable-extensions", "--disable-sync", "--disable-background-networking",
    "--disable-component-update", "--metrics-recording-only", "--mute-audio", "--password-store=basic",
    "--disable-blink-features=AutomationControlled", "--window-size=1440,900", "--lang=en-US",
    // Memory: fewer renderer processes, and a cap on each page's JavaScript heap.
    "--renderer-process-limit=2", "--js-flags=--max-old-space-size=256",
    "about:blank",
  ];
  const chromium = spawn("chromium", args, { uid: BROWSER_UID, gid: BROWSER_UID, stdio: ["ignore", "ignore", "pipe"], env });
  chromium.stderr.on("data", (chunk) => {
    for (const line of String(chunk).split("\n")) if (line.trim()) log("debug", "chromium", { line });
  });
  const current = { chromium, xvfb, profile };
  chromium.on("exit", (code, signal) => {
    xvfb?.kill();
    fs.rmSync(profile, { recursive: true, force: true });
    if (browser === current) {
      browser = null;
      if (!current.stopping) log("warning", "Chromium stopped", { code, signal });
    }
  });
  current.ready = (async () => {
    for (let i = 0; i < 100; i++) {
      if (chromium.exitCode !== null) throw new Error("Chromium did not start");
      try { return await cdpVersion(); } catch { await sleep(200); }
    }
    throw new Error("Chromium did not answer within 20 seconds");
  })();
  current.ready.then((v) => log("info", "Chromium started", { version: v.Browser }), (err) => {
    log("error", "Could not start Chromium", { err: String(err) });
    stopBrowser();
  });
  return current;
}

function stopBrowser() {
  const current = browser;
  if (!current) return;
  current.stopping = true;
  browser = null;
  current.chromium.kill("SIGTERM");
  setTimeout(() => current.chromium.kill("SIGKILL"), 5_000).unref();
  log("info", "Chromium stopped: idle");
}

async function ensureBrowser() {
  clearTimeout(idleTimer);
  browser ??= startBrowser();
  await browser.ready;
}

function scheduleIdle() {
  clearTimeout(idleTimer);
  if (clients === 0 && browser) idleTimer = setTimeout(stopBrowser, idleMs);
}

/* ---------------- HTTP and WebSocket ---------------- */

const server = http.createServer(async (req, res) => {
  if (req.url === "/health") return res.writeHead(200, { "Content-Type": "application/json" }).end('{"ok":true}');
  if (req.url === "/pair" && req.method === "POST") return pair(req, res);
  const rest = authorized(req.url);
  if (rest === null) return res.writeHead(401).end();
  if (req.method !== "GET" || !/^\/json\/version\/?$/.test(rest)) return res.writeHead(404).end();
  try {
    await ensureBrowser();
    const version = await cdpVersion();
    const id = new URL(version.webSocketDebuggerUrl).pathname;
    version.webSocketDebuggerUrl = `ws://${req.headers.host}/${encodeURIComponent(token)}${id}`;
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(version));
    scheduleIdle(); // a client that asks but never connects
  } catch (err) {
    res.writeHead(503, { "Content-Type": "application/json" }).end(JSON.stringify({ error: String(err.message ?? err) }));
  }
});

server.on("upgrade", async (req, socket, head) => {
  const rest = authorized(req.url);
  if (rest === null || !rest.startsWith("/devtools/")) {
    socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
    return;
  }
  clients++;
  let counted = true;
  const done = () => { if (counted) { counted = false; clients--; scheduleIdle(); } };
  socket.on("close", done);
  socket.on("error", done);
  try {
    await ensureBrowser();
  } catch {
    socket.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
    return;
  }
  const upstream = net.connect(CDP_PORT, "127.0.0.1", () => {
    const headers = Object.entries(req.headers)
      .filter(([name]) => name !== "host")
      .map(([name, value]) => `${name}: ${value}`).join("\r\n");
    upstream.write(`GET ${rest} HTTP/1.1\r\nhost: 127.0.0.1:${CDP_PORT}\r\n${headers}\r\n\r\n`);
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
    if (browser) { browser.stopping = true; browser.chromium.kill("SIGTERM"); browser.xvfb?.kill(); }
    server.close();
    setTimeout(() => process.exit(0), 1_000).unref();
  });
}
