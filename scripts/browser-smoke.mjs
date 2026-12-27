// Tests the image of the Local MCP Browser app:
//   node scripts/browser-smoke.mjs <image>
// It needs Docker and Node 22 (for its WebSocket).
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const image = process.argv[2] ?? "local-mcp-browser:test";
const TOKEN = "smoke0123456789abcdefghijklmnopqrstuv";
const data = fs.mkdtempSync(path.join(os.tmpdir(), "browser-smoke-"));
fs.writeFileSync(path.join(data, "options.json"), JSON.stringify({ access_token: TOKEN, idle_minutes: 1, headless: false, log_level: "info" }));
const name = `browser-smoke-${process.pid}`;
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
docker("run", "-d", "--name", name, "-p", "127.0.0.1::9222", "-v", `${data}:/data`, image);
const port = docker("port", name, "9222/tcp").split("\n")[0].split(":").pop();
const base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The container's log: the gateway writes to stderr. */
const logs = () => {
  const r = spawnSync("docker", ["logs", name], { encoding: "utf8" });
  return r.stdout + r.stderr;
};
const chromium = () => Number(docker("exec", name, "sh", "-c", "pgrep -c -x chromium || true"));

let failed = false;
async function check(title, fn) {
  try { await fn(); console.log(`ok    ${title}`); } catch (err) { failed = true; console.log(`FAIL  ${title}\n      ${err.stack}`); }
}

/** One CDP command over the browser's WebSocket. */
function cdp(url, method) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.onerror = () => reject(new Error("WebSocket failed"));
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method }));
    ws.onmessage = (e) => { const msg = JSON.parse(e.data); if (msg.id === 1) { ws.close(); resolve(msg.result ?? msg.error); } };
  });
}

try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(`${base}/health`)).ok) break; } catch {} await sleep(200); }

  await check("it starts without Chromium, and only the right token gets in", async () => {
    assert.equal((await fetch(`${base}/health`)).status, 200);
    assert.equal(chromium(), 0, "no Chromium before a request");
    assert.equal((await fetch(`${base}/wrong${TOKEN.slice(5)}/json/version`)).status, 401);
    assert.equal((await fetch(`${base}/json/version`)).status, 401);
    await assert.rejects(cdp(`ws://127.0.0.1:${port}/x/devtools/browser/x`, "Browser.getVersion"));
  });

  await check("only Local MCP's own container can pair", async () => {
    assert.equal((await fetch(`${base}/pair`, { method: "POST" })).status, 403);
    assert.equal((await fetch(`${base}/pair`)).status, 401, "GET is no pairing");
    assert.match(logs(), /Refused to pair/);
  });

  await check("a request starts Chromium, and CDP works through the gateway", async () => {
    const res = await fetch(`${base}/${TOKEN}/json/version`);
    assert.equal(res.status, 200);
    const version = await res.json();
    assert.match(version.Browser, /^Chrome\//);
    assert.ok(version.webSocketDebuggerUrl.startsWith(`ws://127.0.0.1:${port}/${TOKEN}/devtools/browser/`), version.webSocketDebuggerUrl);
    const result = await cdp(version.webSocketDebuggerUrl, "Browser.getVersion");
    assert.match(result.product, /^Chrome\//);
    assert.ok(chromium() > 0);
    const user = docker("exec", name, "sh", "-c", "ps -o user= -C chromium | sort -u");
    assert.equal(user, "browser", "Chromium runs as its own user");
  });

  await check("Chromium stops after idle_minutes without clients", async () => {
    for (let i = 0; i < 90 && chromium() > 0; i++) await sleep(1_000);
    assert.equal(chromium(), 0);
    assert.match(logs(), /Chromium stopped: idle/);
  });

  await check("the token is not in the log", async () => {
    assert.ok(!logs().includes(TOKEN));
  });
} finally {
  execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" });
  fs.rmSync(data, { recursive: true, force: true });
}
console.log(failed ? "failed" : "all passed");
process.exit(failed ? 1 : 0);
