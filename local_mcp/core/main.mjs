// Starts everything and is the only process that ever sees all settings.
//
//   main (root)          reads the Configuration tab, starts the rest
//   ├── front            own user; public port, sign-in, status page
//   ├── worker nlgov     own user; only the NL-Gov settings
//   ├── worker picnic    own user; only the Picnic settings
//   ├── ...
//   └── bridge           own user; Supervisor token, one fixed path (ESPHome)
//
// An MCP only runs while it is used (see sleep.mjs): the front asks for a start
// or a stop by name, over a channel that carries nothing else.
//
// Each process gets its settings over stdin, not through its environment. Only
// the bridge gets the Supervisor token. Each MCP has a private folder in /data and a
// socket that only the front may open, so one MCP can reach neither the files
// nor the endpoint of another.
import { execFileSync, spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadMcp, MCP_IDS } from "./registry.mjs";
import { createLog, NODE_OPTIONS } from "./util.mjs";

const CORE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR ?? "/data";
const RUN = process.env.RUN_DIR ?? "/run/local-mcp";
const OPTIONS_FILE = path.join(DATA, "options.json");
// These processes mostly wait, so a small buffer for new objects will do. The
// default lets each of them grow by tens of megabytes.
const NODE_ARGS = [NODE_OPTIONS];
const FRONT_UID = 2000;
const BRIDGE_UID = 2100;
const SUPERVISOR = process.env.SUPERVISOR_API ?? "http://supervisor";
const PORT = Number(process.env.PORT ?? 8110);
const INGRESS_PORT = Number(process.env.INGRESS_PORT ?? 8111);

process.umask(0o077);
// Other users must not read the settings file or the Supervisor token that
// the base image keeps in a folder.
fs.chmodSync(DATA, 0o711);
fs.chmodSync(OPTIONS_FILE, 0o600);
for (const dir of ["/run/s6/container_environment", "/var/run/s6/container_environment"]) {
  if (fs.existsSync(dir)) fs.chmodSync(dir, 0o700);
}

const options = JSON.parse(fs.readFileSync(OPTIONS_FILE, "utf8"));
// How long an MCP stays running after its last request; 0 = always running.
const IDLE_MS = process.env.IDLE_SECONDS ? Number(process.env.IDLE_SECONDS) * 1000 : Number(options.idle_minutes ?? 10) * 60_000;
const logLevel = options.log_level ?? "info";
const log = createLog("main", logLevel);

/* ---------------- access token ---------------- */

/** Saves options in the Configuration tab, and here. */
async function saveOptions(changes) {
  const res = await fetch(`${SUPERVISOR}/addons/self/options`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.SUPERVISOR_TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ options: { ...options, ...changes } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  Object.assign(options, changes);
}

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
    await saveOptions({ access_token: token });
    fs.rmSync(file);
    log("info", "Generated an access token; it is in the Configuration tab (access_token)");
  } catch (err) {
    log("warning", "Could not save the generated access token in the Configuration tab; enter one there yourself", { err: String(err) });
  }
  return token;
}

/* ---------------- processes ---------------- */

const children = new Map();
// MCPs that sleep: id → { parts: [[name, spec]], wanted, ending }
const sleepers = new Map();
let stopping = false;

const partsLeft = (group) => group.parts.some(([name]) => children.has(name));
function wake(id) {
  const group = sleepers.get(id);
  if (!group || stopping) return;
  group.wanted = true;
  if (group.ending) return; // starts again when the old processes are gone
  for (const [name, spec] of group.parts) if (!children.has(name)) start(name, spec);
}
function sleep(id) {
  const group = sleepers.get(id);
  if (!group || stopping) return;
  group.wanted = false;
  if (group.ending) return;
  group.ending = true;
  const running = group.parts.map(([name]) => children.get(name)).filter(Boolean);
  for (const child of running) child.kill("SIGTERM");
  setTimeout(() => { for (const child of running) child.kill("SIGKILL"); }, 6_000).unref();
  ended(id);
}
function ended(id) {
  const group = sleepers.get(id);
  if (!group.ending || partsLeft(group)) return;
  group.ending = false;
  if (group.wanted) wake(id);
  else if (children.get("front")?.connected) children.get("front").send({ ended: id });
}

function start(name, spec) {
  const { uid, script, args = [], input, home, heapMb, sleeper } = spec;
  const startedAt = Date.now();
  const child = spawn(process.execPath, [...NODE_ARGS, ...(heapMb ? [`--max-old-space-size=${heapMb}`] : []), path.join(CORE, script), ...args], {
    uid,
    gid: uid,
    cwd: home,
    stdio: ["pipe", "inherit", "inherit", ...(name === "front" ? ["ipc"] : [])],
    // A fixed list. In particular no SUPERVISOR_TOKEN.
    env: {
      PATH: process.env.PATH, HOME: home, TMPDIR: path.join(home, "tmp"), NODE_ENV: "production",
      ...(process.env.EXTRA_CA_FILE ? { NODE_EXTRA_CA_CERTS: process.env.EXTRA_CA_FILE } : {}),
    },
  });
  children.set(name, child);
  child.stdin.on("error", () => undefined);
  child.stdin.end(JSON.stringify(input));
  child.on("error", (err) => log("error", "Could not start a process", { process: name, err: String(err) }));
  if (name === "front") {
    child.on("message", (message) => {
      if (typeof message?.wake === "string") wake(message.wake);
      if (typeof message?.sleep === "string") sleep(message.sleep);
    });
  }
  child.on("exit", (code, signal) => {
    children.delete(name);
    if (stopping) return;
    if (sleepers.get(sleeper)?.ending) return ended(sleeper);
    // A new front knows of no MCP that is awake.
    if (name === "front") for (const id of sleepers.keys()) sleep(id);
    // 75: the worker asks to start again with new settings (a sign-in).
    const wait = code === 75 ? 200 : Date.now() - startedAt > 60_000 ? 1_000 : 10_000;
    if (code === 75) log("info", "Starting an MCP again for its new session", { process: name });
    else log("warning", "A process stopped; starting it again", { process: name, code, signal, in_ms: wait });
    setTimeout(() => {
      if (stopping || children.has(name) || (sleeper && !sleepers.get(sleeper).wanted)) return;
      start(name, spec);
    }, wait);
  });
}

/** A folder where `uid` makes a socket that only `gid` can open (setgid). */
function socketDir(name, uid, gid) {
  const dir = path.join(RUN, name);
  fs.mkdirSync(dir);
  fs.chownSync(dir, uid, gid);
  fs.chmodSync(dir, 0o2750);
  return path.join(dir, "mcp.sock");
}

/** A folder only `uid` can use. chown -h so a planted symlink isn't followed. */
function privateDir(dir, uid) {
  fs.mkdirSync(path.join(dir, "tmp"), { recursive: true, mode: 0o700 });
  execFileSync("chown", ["-hR", `${uid}:${uid}`, dir]);
  fs.chmodSync(dir, 0o700);
  return dir;
}

const accessToken = await ensureAccessToken();
fs.rmSync(RUN, { recursive: true, force: true });
fs.mkdirSync(RUN, { recursive: true, mode: 0o711 });
fs.chmodSync(RUN, 0o711);

// Each MCP gets a Chromium of its own in the browser app, and only the key to
// that one; browser_token itself stays here. The browser app computes the
// same (browser/gateway.mjs).
const browserKey = (master, id) => (master ? `${id}~${createHmac("sha256", master).update(`mcp:${id}`).digest("hex")}` : "");
const enabled = [];
const browserUsers = []; // { id, own } of the MCPs that use the browser app
for (const id of MCP_IDS) {
  let own = options[id] ?? {};
  if (own.enabled !== true) continue;
  const mcp = await loadMcp(id);
  // The shared browser (Local MCP Browser app), only for an MCP that uses it.
  if (mcp.browser === true || (typeof mcp.browser === "function" && mcp.browser(own))) {
    own = { ...own, browser: { url: String(options.browser_url ?? "").trim(), token: browserKey(String(options.browser_token ?? "").trim(), id) } };
    browserUsers.push({ id, own });
  }
  const socket = socketDir(id, mcp.uid, FRONT_UID);
  const home = privateDir(path.join(DATA, id), mcp.uid);
  const onDemand = IDLE_MS > 0 && !mcp.keepRunning?.(own);
  // What the MCP offers may differ with other settings or another version.
  fs.rmSync(path.join(home, "catalog.json"), { recursive: true, force: true });
  const parts = [];
  let bridge;
  if (mcp.homeAssistant) {
    bridge = socketDir("bridge", BRIDGE_UID, mcp.uid);
    parts.push(["bridge", {
      uid: BRIDGE_UID, script: "bridge.mjs", home: privateDir(path.join(RUN, "bridge-home"), BRIDGE_UID),
      input: { socket: bridge, url: `${SUPERVISOR}/core/api/${mcp.homeAssistant(own)}`, token: process.env.SUPERVISOR_TOKEN, logLevel },
    }]);
  }
  parts.push([id, { uid: mcp.uid, script: "worker.mjs", args: [id], home, heapMb: mcp.heapMb, input: { options: own, socket, home, logLevel, bridge, onDemand } }]);
  if (onDemand) {
    for (const [, spec] of parts) spec.sleeper = id;
    sleepers.set(id, { parts, wanted: false, ending: false });
  } else {
    for (const [name, spec] of parts) start(name, spec);
  }
  enabled.push({ id, title: mcp.title, modes: mcp.modes(own), socket, onDemand });
}
if (!enabled.length) log("warning", "No MCP is switched on; do that in the Configuration tab");

start("front", {
  uid: FRONT_UID,
  script: "front.mjs",
  home: privateDir(path.join(DATA, "front"), FRONT_UID),
  input: {
    accessToken, logLevel, mcps: enabled, idleMs: IDLE_MS, port: PORT, ingressPort: INGRESS_PORT,
    publicUrl: String(options.public_url ?? "").trim(),
    version: process.env.APP_VERSION ?? "",
  },
});
log("info", "Started", { mcps: enabled.map((m) => `${m.id}: ${m.modes.join("+")}`) });

/* ---------------- the browser app ---------------- */

// Without a browser_token, ask the Local MCP Browser app for its token. It
// gives it once, and only to this container. Retried while that app isn't
// installed or started yet.
async function pairBrowser() {
  const base = String(options.browser_url ?? "").trim().replace(/\/+$/, "");
  for (let attempt = 0; !stopping; attempt++) {
    let res;
    try {
      res = await fetch(`${base}/pair`, { method: "POST", signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      if (attempt === 0) log("info", "Waiting for the Local MCP Browser app, to get its token", { err: String(err.cause?.code ?? err.message ?? err) });
      await new Promise((r) => setTimeout(r, Math.min(30_000 * 2 ** Math.min(attempt, 4), 300_000)).unref?.());
      continue;
    }
    if (res.status === 409) {
      log("warning", "The browser app gave its token away before. Clear access_token in the Local MCP Browser app and restart it, or copy its token to browser_token here");
      return;
    }
    const token = res.ok ? String((await res.json().catch(() => ({}))).token ?? "") : "";
    if (token.length < 24) {
      log("warning", "The browser app did not give a token", { status: res.status });
      return;
    }
    for (const { id, own } of browserUsers) own.browser.token = browserKey(token, id);
    try {
      await saveOptions({ browser_token: token });
      log("info", "Got the token of the Local MCP Browser app; it is in the Configuration tab (browser_token)");
    } catch (err) {
      log("warning", "Got the token of the browser app but could not save it; it is used until a restart", { err: String(err) });
    }
    // A running MCP gets the token at its next start.
    for (const { id } of browserUsers) {
      if (sleepers.has(id)) sleep(id); // wakes again at the next request
      else children.get(id)?.kill("SIGTERM"); // started again at once
    }
    return;
  }
}
if (browserUsers.length && !String(options.browser_token ?? "").trim()) pairBrowser();

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    for (const child of children.values()) child.kill("SIGTERM");
    const poll = setInterval(() => { if (!children.size) process.exit(0); }, 50);
    setTimeout(() => { clearInterval(poll); for (const c of children.values()) c.kill("SIGKILL"); process.exit(0); }, 6_000);
  });
}
