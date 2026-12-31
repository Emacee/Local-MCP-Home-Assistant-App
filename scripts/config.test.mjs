// Checks the app's YAML files without a YAML library: no key twice in one
// mapping (YAML then keeps the last one silently, so a description lands on
// the wrong option), and every option of an MCP has a name in each language.
//   node --test scripts/config.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";

const FILES = ["local_mcp/config.yaml", "local_mcp/translations/nl.yaml", "local_mcp/translations/en.yaml",
  "browser/config.yaml", "browser/translations/nl.yaml", "browser/translations/en.yaml"];

/** The mappings of a block-style YAML file as nested objects (keys only). */
function keys(file) {
  const root = {};
  const stack = [{ indent: -1, node: root }];
  const duplicates = [];
  fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8").split("\n").forEach((line, i) => {
    const m = /^( *)([A-Za-z0-9_.-]+):(?:\s|$)/.exec(line);
    if (!m) return;
    const indent = m[1].length;
    while (stack.at(-1).indent >= indent) stack.pop();
    const parent = stack.at(-1).node;
    if (Object.hasOwn(parent, m[2])) duplicates.push(`${file}:${i + 1} ${m[2]}`);
    parent[m[2]] = {};
    stack.push({ indent, node: parent[m[2]] });
  });
  return { root, duplicates };
}

test("no key twice in one mapping", () => {
  assert.deepEqual(FILES.flatMap((f) => keys(f).duplicates), []);
});

test("every option of every MCP has a name in Dutch and English", () => {
  const { root: config } = keys("local_mcp/config.yaml");
  for (const lang of ["nl", "en"]) {
    const { root: t } = keys(`local_mcp/translations/${lang}.yaml`);
    for (const [mcp, fields] of Object.entries(config.options)) {
      if (!Object.keys(fields).length) continue; // a top-level option
      for (const field of Object.keys(fields)) {
        assert.ok(t.configuration?.[mcp]?.fields?.[field]?.name, `${lang}: ${mcp}.${field} has no name`);
      }
    }
  }
});

test("the MCPs in the configuration are in alphabetical order of their Dutch name", async () => {
  const { MCP_IDS } = await import("../local_mcp/core/registry.mjs");
  const nl = fs.readFileSync(new URL("../local_mcp/translations/nl.yaml", import.meta.url), "utf8");
  const name = Object.fromEntries([...nl.matchAll(/^  ([a-z0-9_]+):\n    name: "([^"]+)"/gm)].map((m) => [m[1], m[2]]));
  const collator = new Intl.Collator("nl", { sensitivity: "base" });
  const order = (file, section) => {
    const lines = fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8").split("\n");
    const start = lines.indexOf(`${section}:`);
    const ids = [];
    for (let i = start + 1; i < lines.length && (lines[i] === "" || lines[i].startsWith(" ")); i++) {
      const m = /^  ([a-z0-9_]+):\s*$/.exec(lines[i]);
      if (m && MCP_IDS.includes(m[1])) ids.push(m[1]);
    }
    return ids;
  };
  for (const [file, section] of [["local_mcp/config.yaml", "options"], ["local_mcp/config.yaml", "schema"], ["local_mcp/translations/nl.yaml", "configuration"], ["local_mcp/translations/en.yaml", "configuration"]]) {
    const ids = order(file, section);
    assert.equal(ids.length, MCP_IDS.length, `${file} ${section}: every MCP`);
    assert.deepEqual(ids, [...ids].sort((a, b) => collator.compare(name[a], name[b])), `${file} ${section}`);
  }
});
