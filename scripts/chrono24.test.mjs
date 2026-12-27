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
