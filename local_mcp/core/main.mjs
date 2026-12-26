// Starts everything and is the only process that ever sees all settings.
//
//   main (root)          reads the Configuration tab, starts the rest
//   ├── front            own user; public port, sign-in, status page
//   ├── worker nlgov     own user; only the NL-Gov settings
//   ├── worker picnic    own user; only the Picnic settings
//   ├── ...
//   └── bridge           own user; Supervisor token, one fixed path (ESPHome)
//
// Each process gets its settings over stdin, not through its environment. Only
// the bridge gets the Supervisor token. Each MCP has a private folder in /data and a
// socket that only the front may open, so one MCP can reach neither the files
// nor the endpoint of another.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadMcp, MCP_IDS } from "./registry.mjs";
import { createLog } from "./util.mjs";

const CORE = path.dirname(fileURLToPath(import.meta.url));
const DATA = process.env.DATA_DIR ?? "/data";
const RUN = process.env.RUN_DIR ?? "/run/local-mcp";
const OPTIONS_FILE = path.join(DATA, "options.json");
// These processes mostly wait, so a small buffer for new objects will do. The
// default lets each of them grow by tens of megabytes.
const NODE_ARGS = ["--max-semi-space-size=1"];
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
const logLevel = options.log_level ?? "info";
const log = createLog("main", logLevel);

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
    log("info", "Generated an access token; it is in the Configuration tab (access_token)");
  } catch (err) {
    log("warning", "Could not save the generated access token in the Configuration tab; enter one there yourself", { err: String(err) });
  }
  return token;
}

/* ---------------- processes ---------------- */

const children = new Map();
let stopping = false;

function start(name, { uid, script, args = [], input, home, heapMb }) {
  const startedAt = Date.now();
  const child = spawn(process.execPath, [...NODE_ARGS, ...(heapMb ? [`--max-old-space-size=${heapMb}`] : []), path.join(CORE, script), ...args], {
    uid,
    gid: uid,
    cwd: home,
    stdio: ["pipe", "inherit", "inherit"],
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
  child.on("exit", (code, signal) => {
    children.delete(name);
    if (stopping) return;
    const wait = Date.now() - startedAt > 60_000 ? 1_000 : 10_000;
    log("warning", "A process stopped; starting it again", { process: name, code, signal, in_ms: wait });
    setTimeout(() => stopping || start(name, { uid, script, args, input, home, heapMb }), wait);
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

const enabled = [];
for (const id of MCP_IDS) {
  const own = options[id] ?? {};
  if (own.enabled !== true) continue;
  const mcp = await loadMcp(id);
  const socket = socketDir(id, mcp.uid, FRONT_UID);
  const home = privateDir(path.join(DATA, id), mcp.uid);
  let bridge;
  if (mcp.homeAssistant) {
    bridge = socketDir("bridge", BRIDGE_UID, mcp.uid);
    start("bridge", {
      uid: BRIDGE_UID, script: "bridge.mjs", home: privateDir(path.join(RUN, "bridge-home"), BRIDGE_UID),
      input: { socket: bridge, url: `${SUPERVISOR}/core/api/${mcp.homeAssistant(own)}`, token: process.env.SUPERVISOR_TOKEN, logLevel },
    });
  }
  start(id, { uid: mcp.uid, script: "worker.mjs", args: [id], home, heapMb: mcp.heapMb, input: { options: own, socket, home, logLevel, bridge } });
  enabled.push({ id, title: mcp.title, modes: mcp.modes(own), socket });
}
if (!enabled.length) log("warning", "No MCP is switched on; do that in the Configuration tab");

start("front", {
  uid: FRONT_UID,
  script: "front.mjs",
  home: privateDir(path.join(DATA, "front"), FRONT_UID),
  input: {
    accessToken, logLevel, mcps: enabled, port: PORT, ingressPort: INGRESS_PORT,
    publicUrl: String(options.public_url ?? "").trim(),
    version: process.env.APP_VERSION ?? "",
  },
});
log("info", "Started", { mcps: enabled.map((m) => `${m.id}: ${m.modes.join("+")}`) });

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    for (const child of children.values()) child.kill("SIGTERM");
    const poll = setInterval(() => { if (!children.size) process.exit(0); }, 50);
    setTimeout(() => { clearInterval(poll); for (const c of children.values()) c.kill("SIGKILL"); process.exit(0); }, 6_000);
  });
}
