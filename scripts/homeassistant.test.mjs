// The Home Assistant MCP (ha-mcp passed on):  node --test scripts/homeassistant.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import ha, { origin } from "../local_mcp/mcps/homeassistant/mcp.mjs";
import { createRedact } from "../local_mcp/core/util.mjs";

const URL_ = "http://192.168.1.100:9583/private_abcdef0123456789";
const tool = (readOnlyHint) => ({ name: "t", annotations: readOnlyHint === undefined ? {} : { readOnlyHint } });

test("ha-mcp's own hint decides the address; writing needs allow_write", () => {
  assert.deepEqual(ha.classify(tool(true), {}), { mode: "read" });
  assert.equal(ha.classify(tool(false), {}).mode, undefined);
  assert.deepEqual(ha.classify(tool(false), { allow_write: true }), { mode: "write" });
  assert.equal(ha.classify(tool(undefined), { allow_write: true }).mode, undefined, "no hint, no address");
  assert.deepEqual(ha.modes({}), ["read"]);
  assert.deepEqual(ha.modes({ allow_write: true }), ["read", "write"]);
});

test("the secret path never shows", () => {
  const redact = createRedact(ha.secrets({ url: URL_ }));
  assert.doesNotMatch(redact(`failed: ${URL_} and private_abcdef0123456789`), /abcdef0123456789/);
  assert.equal(origin(URL_), "http://192.168.1.100:9583");
  assert.doesNotMatch(JSON.stringify(ha.status({ options: { url: URL_ } })), /private/);
  assert.equal(ha.status({ options: {} })[0].state, "warn");
  assert.deepEqual(ha.remote({ url: ` ${URL_} ` }).url, URL_);
});
