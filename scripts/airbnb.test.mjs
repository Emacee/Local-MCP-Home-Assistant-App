// Unit tests of the Airbnb MCP's own code: the robots.txt option decides, not the assistant.
import { test } from "node:test";
import assert from "node:assert/strict";
import airbnb from "../local_mcp/mcps/airbnb/mcp.mjs";

test("robots.txt is respected unless the option is on", () => {
  assert.deepEqual(airbnb.env({}), { IGNORE_ROBOTS_TXT: "false" });
  assert.deepEqual(airbnb.env({ ignore_robots_txt: true }), { IGNORE_ROBOTS_TXT: "true" });
});

test("the per-call argument always follows the option", () => {
  const args = { location: "Amsterdam", ignoreRobotsText: true };
  assert.deepEqual(airbnb.prepare("airbnb_search", args, { ignore_robots_txt: false }), { location: "Amsterdam", ignoreRobotsText: false });
  assert.deepEqual(airbnb.prepare("airbnb_listing_details", { id: "1" }, { ignore_robots_txt: true }), { id: "1", ignoreRobotsText: true });
});

test("only the two known read-only tools are read tools", () => {
  assert.deepEqual(airbnb.classify({ name: "airbnb_search", annotations: { readOnlyHint: true } }), { mode: "read" });
  assert.ok(airbnb.classify({ name: "airbnb_book", annotations: { readOnlyHint: true } }).reason);
  assert.ok(airbnb.classify({ name: "airbnb_search", annotations: {} }).reason);
});
