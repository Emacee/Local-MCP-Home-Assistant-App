// Chrono24: which tool goes to which address, and the browser settings.
import assert from "node:assert/strict";
import { test } from "node:test";
import chrono24, { READ, WRITE } from "../local_mcp/mcps/chrono24/mcp.mjs";

const tool = (name, readOnlyHint) => ({ name, annotations: { readOnlyHint } });

test("read tools go to the read address, list-keeping tools only with the option", () => {
  for (const name of READ) assert.deepEqual(chrono24.classify(tool(name, true), {}), { mode: "read" });
  for (const name of WRITE) {
    assert.deepEqual(chrono24.classify(tool(name, false), { allow_saved_searches: true }), { mode: "write" });
    assert.ok(chrono24.classify(tool(name, false), {}).reason);
  }
  assert.deepEqual(chrono24.modes({}), ["read"]);
  assert.deepEqual(chrono24.modes({ allow_saved_searches: true }), ["read", "write"]);
});

test("a tool that is new or not marked read-only is withheld", () => {
  assert.ok(chrono24.classify(tool("buy_watch", true), { allow_saved_searches: true }).reason);
  assert.ok(chrono24.classify(tool("get_watch", false), {}).reason);
});

test("the browser settings reach the source, and the token is a secret", () => {
  const env = chrono24.env({ currency: "CHF", browser: { url: "http://b:9222", token: "secret-token" } }, "/data/chrono24");
  assert.equal(env.BROWSER_URL, "http://b:9222");
  assert.equal(env.BROWSER_TOKEN, "secret-token");
  assert.equal(env.CURRENCY_ID, "CHF");
  assert.equal(env.PROFILE_DIR, "/data/chrono24/profile");
  assert.equal(chrono24.env({ currency: "XYZ" }, "/h").CURRENCY_ID, "EUR");
  assert.deepEqual(chrono24.secrets({ browser: { token: "secret-token" } }), ["secret-token"]);
  assert.equal(chrono24.status({ options: {} })[0].state, "warn");
});

// Cloudflare's check: a 403 first, then the real page. The source must get the
// status of the real page (local_mcp/mcps/chrono24/check.mjs).
import { EventEmitter } from "node:events";
process.env.CHECK_MS = "4000";
const { patchPage } = await import("../local_mcp/mcps/chrono24/check.mjs");
const frame = {};
const answer = (status) => ({ status: () => status, request: () => ({ isNavigationRequest: () => true }), frame: () => frame });
function fakePage(script) {
  const page = new EventEmitter();
  let checkUp = false;
  page.mainFrame = () => frame;
  page.title = async () => (checkUp ? "Just a moment..." : "Chrono24");
  page.evaluate = async () => checkUp;
  page.goto = async () => {
    const first = answer(script.first);
    checkUp = script.check;
    page.emit("response", first);
    if (script.clearsAfterMs != null) setTimeout(() => { checkUp = false; page.emit("response", answer(200)); }, script.clearsAfterMs);
    return first;
  };
  return patchPage(page);
}

test("after Cloudflare's check, goto gives the status of the real page", async () => {
  assert.equal((await fakePage({ first: 403, check: true, clearsAfterMs: 1500 }).goto("https://www.chrono24.com/")).status(), 200);
  assert.equal((await fakePage({ first: 200, check: false }).goto("https://www.chrono24.com/")).status(), 200, "a normal page at once");
  assert.equal((await fakePage({ first: 403, check: false }).goto("https://www.chrono24.com/")).status(), 403, "a real refusal stays one");
  assert.equal((await fakePage({ first: 403, check: true }).goto("https://www.chrono24.com/")).status(), 403, "a check that never passes stays a 403");
});
