// End-to-end test of the whole app, with fake credentials only.
//
//   node scripts/smoke.mjs image <docker image> [report.json]
//   node scripts/smoke.mjs native <folder that mirrors /app> [report.json]   (root)
//
// Needs `npm ci` in local_mcp/core first (for the MCP client library).
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { TOOLS as MARKTPLAATS } from "../local_mcp/mcps/marktplaats/mcp.mjs";
import { TOOLS as FLI } from "../local_mcp/mcps/fli/mcp.mjs";
import { TOOLS as PRICEWATCH } from "../local_mcp/mcps/pricewatch/mcp.mjs";
import { TOOLS as AANBOD } from "../local_mcp/mcps/aanbod/mcp.mjs";
import { TOOLS as AUTOSCOUT24 } from "../local_mcp/mcps/autoscout24/mcp.mjs";
import { TOOLS as AUTOPARTS } from "../local_mcp/mcps/autoparts/mcp.mjs";
import { TOOLS as TYRES } from "../local_mcp/mcps/tyres/mcp.mjs";
import { TOOLS as IKEA } from "../local_mcp/mcps/ikea/mcp.mjs";
import { TOOLS as AIRBNB } from "../local_mcp/mcps/airbnb/mcp.mjs";
import { READ as CHRONO24_READ, WRITE as CHRONO24_WRITE } from "../local_mcp/mcps/chrono24/mcp.mjs";
import { TOOLS as DEALS } from "../local_mcp/mcps/deals/mcp.mjs";
import { TOOLS as DIY } from "../local_mcp/mcps/diy/mcp.mjs";
import { TOOLS as SOLAR } from "../local_mcp/mcps/solar/mcp.mjs";
import { TOOLS as FASHION } from "../local_mcp/mcps/fashion/mcp.mjs";
import { TOOLS as GENIUS } from "../local_mcp/mcps/genius/mcp.mjs";
import { TOOLS as RDW } from "../local_mcp/mcps/rdw/mcp.mjs";
import { TOOLS as ESPHOME } from "../local_mcp/mcps/esphome/mcp.mjs";
import picnicMcp, { TOOLS as PICNIC } from "../local_mcp/mcps/picnic/mcp.mjs";

const require = createRequire(new URL("../local_mcp/core/package.json", import.meta.url));
const { Client } = require("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = require("@modelcontextprotocol/sdk/client/streamableHttp.js");

const LABEL = { nlgov: "NL-Gov", marktplaats: "Marktplaats", picnic: "Picnic", fli: "Fli (vluchten)", pricewatch: "Tweakers Pricewatch", aanbod: "Tweakers V&A", autoscout24: "AutoScout24", autoparts: "Auto-onderdelen", tyres: "Autobanden", diy: "Bouwmarkt", solar: "Zonnepanelen", fashion: "Kleding", deals: "Aanbiedingen", ikea: "IKEA", airbnb: "Airbnb", chrono24: "Chrono24", genius: "Genius", rdw: "RDW", esphome: "ESPHome", homeassistant: "Home Assistant" };
const [kind, target, reportFile] = process.argv.slice(2);
const native = kind === "native";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts });

// Unmistakable values, so a leak anywhere is easy to find.
const SECRET = {
  token: `tokentoken${randomBytes(20).toString("hex")}`, supervisor: "supervisorsecret0123456789",
  knmi: "knmisecretkey0123456789", cookie: "mpcookiesecret0123456789", password: "picnicsecret0123456789",
  genius: "geniussecretkey0123456789", ha: "private_hasecretpath0123456789",
};
const OPTIONS = {
  public_url: "https://local-mcp.example.com", access_token: SECRET.token, log_level: "debug", idle_minutes: 0,
  nlgov: { enabled: true, knmi_api_key: SECRET.knmi, ned_api_key: "https://not-a-key.example.com" },
  marktplaats: { enabled: true, marktplaats_cookie: `Cookie: MpSession=${SECRET.cookie}; x=%22"$y"`, allow_account_read: true, allow_favorites: true, allow_bids: false, min_interval_ms: 200 },
  // No e-mail address: then Picnic is never contacted.
  picnic: { enabled: true, email: "", password: SECRET.password, country_code: "NL", allow_cart_changes: true, allow_delivery_changes: false, allow_account_details: false },
  fli: { enabled: true, default_currency: "EUR", default_cabin_class: "ECONOMY" },
  pricewatch: { enabled: true },
  aanbod: { enabled: true },
  autoscout24: { enabled: true, market: "nl" },
  autoparts: { enabled: true },
  tyres: { enabled: true },
  // No shop switched on: nothing is asked of them.
  diy: { enabled: true },
  solar: { enabled: true, solaroutlet: false, uwsolarinstallatie: false, stralendgroen: false },
  fashion: { enabled: true, otrium: false },
  deals: { enabled: true },
  genius: { enabled: true, api_key: SECRET.genius },
  rdw: { enabled: true },
  ikea: { enabled: true, country: "NL" },
  airbnb: { enabled: true, ignore_robots_txt: false },
  // No browser in the test: it starts and offers its tools all the same.
  chrono24: { enabled: true, currency: "EUR", allow_saved_searches: true },
  esphome: { enabled: true, llm_api_id: "mcp-test_esphome", allow_changes: true, allow_install: false },
  // The fake below stands in for the ha-mcp app as well.
  homeassistant: { enabled: true, url: `http://${native ? "127.0.0.1" : "host.docker.internal"}:18109/${SECRET.ha}` },
};

// Stand-in for the Supervisor and Home Assistant's MCP endpoint. A process of
// its own, because the checks below block this one. It compares header names
// case-sensitively, as the real one does.
const fakePort = 18109;
const fake = spawn("node", ["-e", `
  require("node:http").createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c)).on("end", () => {
      const raw = Object.fromEntries(req.rawHeaders.flatMap((v, i, a) => (i % 2 ? [] : [[v, a[i + 1]]])));
      if (req.url === "/${SECRET.ha}") {
        if (req.method !== "POST") return res.writeHead(405).end();
        const m = JSON.parse(body);
        if (m.id === undefined) return res.writeHead(202).end();
        const hint = (ro) => ({ readOnlyHint: ro, destructiveHint: !ro, idempotentHint: ro, openWorldHint: false });
        const result = m.method === "initialize" ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "ha-mcp", version: "10" } }
          : m.method === "tools/list" ? { tools: [["ha_get_state", true], ["ha_search_entities", true], ["ha_call_service", false], ["ha_unhinted", null]].map(([name, ro]) => ({ name, inputSchema: { type: "object" }, ...(ro === null ? {} : { annotations: hint(ro) }) })) }
          : { content: [{ type: "text", text: "ha called " + m.params.name }] };
        return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
      }
      if (req.url !== "/core/api/mcp/mcp-test_esphome") return res.writeHead(404).end();
      if (raw.Authorization !== "Bearer ${SECRET.supervisor}") return res.writeHead(401).end();
      const m = JSON.parse(body);
      if (m.id === undefined) return res.writeHead(202).end();
      if (m.method !== "initialize" && !raw["MCP-Protocol-Version"]) return res.writeHead(400).end();
      const result = m.method === "initialize" ? { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "fake", version: "1" } }
        : m.method === "tools/list" ? { tools: ${JSON.stringify([...Object.values(ESPHOME).flatMap((g) => g.tools), "brand_new_tool"])}.map((name) => ({ name: "esphome-device-builder__" + name, inputSchema: { type: "object" } })) }
        : { content: [{ type: "text", text: "called " + m.params.name }] };
      res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
    });
  }).listen(${fakePort}, "0.0.0.0");`], { stdio: "inherit" });

process.on("exit", () => fake.kill());

let port = 18110;
let app;
function startApp(options, data = fs.mkdtempSync(path.join(os.tmpdir(), "local-mcp-")), idleSeconds = "") {
  fs.chmodSync(data, 0o755);
  fs.writeFileSync(path.join(data, "options.json"), JSON.stringify(options), { mode: 0o644 });
  port += 2;
  if (native) {
    const runDir = fs.mkdtempSync("/run/lmcp-");
    const log = fs.openSync(path.join(data, "..", `${path.basename(data)}.log`), "a");
    const child = spawn("node", [path.join(target, "core/main.mjs")], {
      env: { PATH: process.env.PATH, DATA_DIR: data, RUN_DIR: runDir, PORT: String(port), INGRESS_PORT: String(port + 1), SUPERVISOR_TOKEN: SECRET.supervisor, SUPERVISOR_API: `http://127.0.0.1:${fakePort}`, IDLE_SECONDS: idleSeconds },
      stdio: ["ignore", log, log],
    });
    const closed = new Promise((r) => child.on("exit", r));
    app = {
      data, runDir, ingress: port + 1, url: `http://127.0.0.1:${port}`,
      as: (uid, code) => run("setpriv", [`--reuid=${uid}`, `--regid=${uid}`, "--clear-groups", "node", "-e", code], { cwd: "/" }),
      root: (code) => run("node", ["-e", code]),
      logs: () => fs.readFileSync(path.join(data, "..", `${path.basename(data)}.log`), "utf8"),
      stop: async () => { child.kill("SIGTERM"); await closed; },
    };
  } else {
    const name = `local-mcp-smoke-${process.pid}-${port}`;
    run("docker", ["run", "-d", "--name", name, "-e", `SUPERVISOR_TOKEN=${SECRET.supervisor}`, "--add-host", "host.docker.internal:host-gateway", "-e", `IDLE_SECONDS=${idleSeconds}`, "-e", `SUPERVISOR_API=http://host.docker.internal:${fakePort}`, "-v", `${data}:/data`, "-p", `127.0.0.1:${port}:8110`, target]);
    app = {
      data: "/data", runDir: "/run/local-mcp", ingress: 8111, url: `http://127.0.0.1:${port}`, name,
      as: (uid, code) => run("docker", ["exec", "-u", `${uid}:${uid}`, name, "node", "-e", code]),
      root: (code) => run("docker", ["exec", "-u", "0", name, "node", "-e", code]),
      logs: () => run("sh", ["-c", `docker logs ${name} 2>&1`]),
      stop: async () => { run("docker", ["rm", "-f", name]); },
    };
  }
  app.dir = data;
  return app;
}
async function ready() {
  for (let i = 0; i < 160; i++) {
    if (await fetch(`${app.url}/health`).then((r) => r.ok, () => false)) return;
    await sleep(500);
  }
  throw new Error("the app did not come up");
}

const redirect_uri = "https://client.example/callback";
const form = (p, body) => fetch(app.url + p, { method: "POST", body: new URLSearchParams(body), redirect: "manual" });
async function register(address, uri = redirect_uri) {
  return fetch(`${app.url}/${address}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "smoke", redirect_uris: [uri] }) });
}
async function approve(address) {
  const { client_id } = await (await register(address)).json();
  const code_verifier = randomBytes(32).toString("base64url");
  const code_challenge = createHash("sha256").update(code_verifier).digest("base64url");
  const res = await form(`/${address}/authorize`, { client_id, redirect_uri, code_challenge, token: SECRET.token });
  assert.equal(res.status, 302);
  return { client_id, code_verifier, code: new URL(res.headers.get("location")).searchParams.get("code") };
}
const exchange = (address, a) => form(`/${address}/token`, { grant_type: "authorization_code", code: a.code, redirect_uri, client_id: a.client_id, code_verifier: a.code_verifier });
async function signIn(address) {
  const a = await approve(address);
  return { ...a, ...(await (await exchange(address, a)).json()) };
}
async function connect(address, token) {
  const client = new Client({ name: "smoke", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${app.url}/${address}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  return client;
}
const status = (address, token) => fetch(`${app.url}/${address}/mcp`, {
  method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token && { authorization: `Bearer ${token}` }) },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
}).then((r) => r.status);

let failed = 0;
async function check(label, fn) {
  try { await fn(); console.log(`ok    ${label}`); } catch (err) { failed += 1; console.log(`FAIL  ${label}\n      ${err.stack}`); }
}
const listed = (groups, mode, on) => Object.values(groups).filter((g) => g.mode === mode && (g.option === null || on.includes(g.option))).flatMap((g) => g.tools).sort();
const ALL = ["nlgov/read", "marktplaats/read", "marktplaats/write", "picnic/read", "picnic/write", "fli/read", "pricewatch/read", "aanbod/read", "autoscout24/read", "autoparts/read", "tyres/read", "diy/read", "solar/read", "fashion/read", "deals/read", "ikea/read", "airbnb/read", "chrono24/read", "chrono24/write", "genius/read", "rdw/read", "esphome/read", "esphome/write", "homeassistant/all"];
const UID = { front: 2000, nlgov: 2001, marktplaats: 2002, picnic: 2003, fli: 2004, pricewatch: 2005, aanbod: 2006, esphome: 2007, autoscout24: 2008, autoparts: 2009, deals: 2010, tyres: 2011, ikea: 2012, airbnb: 2013, chrono24: 2014, genius: 2015, rdw: 2016, diy: 2017, solar: 2018, fashion: 2019, homeassistant: 2020, bridge: 2100 };

startApp(OPTIONS);
try {
  await ready();
  const tokens = {};
  await check("no token, no access; the answer points at the right sign-in", async () => {
    for (const address of ALL) {
      const res = await fetch(`${app.url}/${address}/mcp`, { method: "POST", body: "{}" });
      assert.equal(res.status, 401);
      assert.equal(res.headers.get("www-authenticate"), `Bearer resource_metadata="https://local-mcp.example.com/.well-known/oauth-protected-resource/${address}/mcp"`);
      assert.equal(await status(address, SECRET.token), 401, "the access token itself is no bearer token");
    }
    const meta = await (await fetch(`${app.url}/.well-known/oauth-authorization-server/picnic/read`)).json();
    assert.equal(meta.issuer, "https://local-mcp.example.com/picnic/read");
    assert.equal(meta.token_endpoint, "https://local-mcp.example.com/picnic/read/token");
    for (const p of ["/nlgov/write/mcp", "/other/read/mcp", "/internal/status", "/picnic/read/internal/status", "/picnic/internal/mcp"]) {
      assert.equal((await fetch(app.url + p)).status, 404, p);
    }
  });
  await check("signing in works for every address", async () => {
    for (const address of ALL) tokens[address] = await signIn(address);
  });
  await check("a token, code or registration of one address is useless on every other", async () => {
    for (const from of ALL) for (const to of ALL) {
      assert.equal(await status(to, tokens[from].access_token), from === to ? 200 : 401, `${from} → ${to}`);
      if (from === to) continue;
      assert.equal((await form(`/${to}/token`, { grant_type: "refresh_token", refresh_token: tokens[from].refresh_token })).status, 400);
    }
    const a = await approve("picnic/read");
    assert.equal((await exchange("picnic/write", a)).status, 400);
    assert.equal((await form("/picnic/write/authorize", { client_id: a.client_id, redirect_uri, code_challenge: "x", token: SECRET.token })).status, 400);
    assert.equal((await exchange("picnic/read", a)).status, 200);
    assert.equal((await exchange("picnic/read", a)).status, 400, "a code works once");
  });
  await check("OAuth refuses bad input and rotates refresh tokens", async () => {
    assert.equal((await register("picnic/read", "javascript:alert(1)")).status, 400);
    const a = await approve("nlgov/read");
    assert.equal((await exchange("nlgov/read", { ...a, code_verifier: "wrong" })).status, 400);
    const t = await signIn("nlgov/read");
    const refresh = () => form("/nlgov/read/token", { grant_type: "refresh_token", refresh_token: t.refresh_token, client_id: t.client_id });
    assert.equal((await refresh()).status, 200);
    assert.equal((await refresh()).status, 400);
    const q = new URLSearchParams({ client_id: t.client_id, redirect_uri, response_type: "code", code_challenge: "x", code_challenge_method: "S256", resource: "https://local-mcp.example.com/picnic/write/mcp" });
    const res = await fetch(`${app.url}/nlgov/read/authorize?${q}`, { redirect: "manual" });
    assert.match(res.headers.get("location"), /error=invalid_target/);
  });

  const report = {};
  const tools = {};
  await check("each address offers exactly its own tools, with the right hints", async () => {
    for (const address of ALL) {
      const client = await connect(address, tokens[address].access_token);
      const list = (await client.listTools()).tools;
      tools[address] = list.map((t) => t.name).sort();
      assert.ok(list.length > 0);
      for (const t of list) {
        if (!address.endsWith("/all")) assert.equal(t.annotations.readOnlyHint, address.endsWith("/read"), t.name);
        assert.ok(t.title.startsWith(`${LABEL[address.split("/")[0]]} · `) && t.annotations.title === t.title, `title of ${t.name}: ${t.title}`);
      }
      await client.close();
    }
    assert.deepEqual(tools["marktplaats/read"], listed(MARKTPLAATS, "read", ["allow_account_read"]));
    assert.deepEqual(tools["marktplaats/write"], ["set_favorite"]);
    assert.deepEqual(tools["picnic/read"], listed(PICNIC, "read", []));
    assert.deepEqual(tools["picnic/write"], listed(PICNIC, "write", ["allow_cart_changes"]));
    for (const [id, list] of Object.entries({ fli: FLI, pricewatch: PRICEWATCH, aanbod: AANBOD, autoscout24: AUTOSCOUT24, autoparts: AUTOPARTS, tyres: TYRES, diy: DIY, solar: SOLAR, fashion: FASHION, deals: DEALS, ikea: IKEA, airbnb: AIRBNB, genius: GENIUS, rdw: RDW })) assert.deepEqual(tools[`${id}/read`], [...list].sort());
    assert.deepEqual(tools["chrono24/read"], [...CHRONO24_READ].sort());
    assert.deepEqual(tools["chrono24/write"], [...CHRONO24_WRITE].sort());
    assert.deepEqual(tools["esphome/read"], listed(ESPHOME, "read", []));
    assert.deepEqual(tools["esphome/write"], listed(ESPHOME, "write", ["allow_changes"]));
    assert.deepEqual(tools["homeassistant/all"], ["ha_call_service", "ha_get_state", "ha_search_entities", "ha_unhinted"]);
    {
      const client = await connect("homeassistant/all", tokens["homeassistant/all"].access_token);
      const hints = Object.fromEntries((await client.listTools()).tools.map((t) => [t.name, [t.annotations.readOnlyHint, t.annotations.destructiveHint]]));
      await client.close();
      assert.deepEqual(hints, { ha_get_state: [true, false], ha_search_entities: [true, false], ha_call_service: [false, true], ha_unhinted: [false, true] }, "ha-mcp's own hints; none is not read-only");
    }
    const nl = tools["nlgov/read"];
    for (const name of ["nl_gov_ask", "bag_address_detail", "tweede_kamer_debatten", "knmi_warnings"]) assert.ok(nl.includes(name), name);
    for (const name of ["ned_energie_search", "ns_reisinformatie", "gehoord_debat_get"]) assert.ok(!nl.includes(name), name);
    // Two MCPs may use the same name; reading and writing within one may not.
    for (const id of new Set(ALL.map((address) => address.split("/")[0]))) {
      const names = [...(tools[`${id}/read`] ?? []), ...(tools[`${id}/write`] ?? [])];
      assert.equal(new Set(names).size, names.length, `${id}: no tool appears twice`);
    }
  });
  await check("a tool of the other address or a switched-off tool can't be called", async () => {
    for (const [address, name] of [
      ["picnic/read", "picnic_clear_cart"], ["picnic/write", "picnic_get_cart"], ["picnic/write", "picnic_cancel_delivery"],
      ["picnic/write", "hub_relogin"], ["picnic/read", "picnic_verify_2fa_code"], ["marktplaats/read", "set_favorite"],
      ["marktplaats/write", "place_bid"], ["nlgov/read", "picnic_get_cart"], ["nlgov/read", "ns_reisinformatie"],
    ]) {
      const client = await connect(address, tokens[address].access_token);
      const res = await client.callTool({ name, arguments: {} });
      assert.ok(res.isError && /not available on this/.test(res.content[0].text), `${address} ${name}`);
      await client.close();
    }
  });
  await check("tools really run", async () => {
    const mp = await connect("marktplaats/read", tokens["marktplaats/read"].access_token);
    assert.ok((await mp.callTool({ name: "list_categories", arguments: {} })).structuredContent);
    const picnic = await connect("picnic/read", tokens["picnic/read"].access_token);
    const res = await picnic.callTool({ name: "picnic_get_cart", arguments: {} });
    assert.match(res.content[0].text, /not available right now/);
    const nl = await connect("nlgov/read", tokens["nlgov/read"].access_token);
    const dry = await nl.callTool({ name: "nl_gov_ask", arguments: { question: "inwoners Utrecht", dryRun: true } });
    assert.ok(dry.content.length);
    const fli = await connect("fli/read", tokens["fli/read"].access_token);
    assert.match(JSON.stringify(await fli.callTool({ name: "find_airports", arguments: { query: "Schiphol" } })), /AMS/);
    const pricewatch = await connect("pricewatch/read", tokens["pricewatch/read"].access_token);
    assert.match(JSON.stringify(await pricewatch.callTool({ name: "list_categories", arguments: { filter: "smartphones" } })), /smartphones/);
    const esphome = await connect("esphome/read", tokens["esphome/read"].access_token);
    assert.match(JSON.stringify(await esphome.callTool({ name: "get_config", arguments: { configuration: "desk.yaml" } })), /called esphome-device-builder__get_config/);
    for (const configuration of ["secrets.yaml", "./SECRETS.yml"]) {
      assert.match(JSON.stringify(await esphome.callTool({ name: "get_config", arguments: { configuration } })), /blocked by this app/);
    }
    // No real question to a shop: that would test the shop, not this app.
    const autoparts = await connect("autoparts/read", tokens["autoparts/read"].access_token);
    const short1 = await autoparts.callTool({ name: "search_part", arguments: { part_number: "x" } });
    assert.ok(short1.isError && /too short/.test(short1.content[0].text));
    const tyres = await connect("tyres/read", tokens["tyres/read"].access_token);
    const wrong = await tyres.callTool({ name: "search_tyres", arguments: { size: "round", season: "winter" } });
    assert.ok(wrong.isError && /205\/55 R16/.test(wrong.content[0].text));
    // list_stores reads only the catalog of the source: no question to IKEA.
    const ikea = await connect("ikea/read", tokens["ikea/read"].access_token);
    const stores = JSON.parse((await ikea.callTool({ name: "list_stores", arguments: {} })).content[0].text).stores;
    assert.ok(stores.length > 5 && stores.every((s) => s.countryCode === "NL"), "IKEA uses the configured country");
    const diy = await connect("diy/read", tokens["diy/read"].access_token);
    const none = await diy.callTool({ name: "search_products", arguments: { query: "boormachine" } });
    assert.ok(none.isError && /No shop is switched on/.test(none.content[0].text), "no shop is asked unless switched on");
    await diy.close();
    const solar = await connect("solar/read", tokens["solar/read"].access_token);
    const off = await solar.callTool({ name: "search_products", arguments: { query: "omvormer" } });
    assert.ok(off.isError && /No shop is switched on/.test(off.content[0].text), "both solar shops can be switched off");
    await solar.close();
    const fashion = await connect("fashion/read", tokens["fashion/read"].access_token);
    const zal = await fashion.callTool({ name: "search_zalando", arguments: { query: "sneakers" } });
    assert.ok(zal.isError && /Zalando is switched off/.test(zal.content[0].text), "Zalando is off unless switched on");
    const uq = await fashion.callTool({ name: "search_uniqlo", arguments: { query: "trui" } });
    assert.ok(uq.isError && /Uniqlo is switched off/.test(uq.content[0].text), "Uniqlo is off unless switched on");
    const ss = await fashion.callTool({ name: "search_suitsupply", arguments: { query: "pak" } });
    assert.ok(ss.isError && /Suitsupply is switched off/.test(ss.content[0].text), "Suitsupply is off unless switched on");
    const otr = await fashion.callTool({ name: "search_otrium", arguments: { brand: "Nike" } });
    assert.ok(otr.isError && /Otrium is switched off/.test(otr.content[0].text), "Otrium can be switched off");
    await fashion.close();
    const deals = await connect("deals/read", tokens["deals/read"].access_token);
    const short = await deals.callTool({ name: "folder_deals", arguments: { keyword: "x" } });
    assert.ok(short.isError && /too short/.test(short.content[0].text));
    // A made-up key: Genius itself refuses it, and the answer says so.
    const genius = await connect("genius/read", tokens["genius/read"].access_token);
    const refused = await genius.callTool({ name: "genius_search", arguments: { q: "Bohemian Rhapsody" } });
    // (A test without a network gets "not reachable" or an HTTP error instead.)
    assert.ok(refused.isError && /Genius/.test(refused.content[0].text), refused.content[0].text);
    await Promise.all([genius.close(), ikea.close(), deals.close(), tyres.close(), autoparts.close(), esphome.close(), pricewatch.close(), fli.close(), mp.close(), picnic.close(), nl.close()]);
  });

  await check("one MCP can't reach the files, socket, memory or settings of another", async () => {
    const pids = JSON.parse(app.root(`const fs=require("fs");console.log(JSON.stringify(fs.readdirSync("/proc").filter(p=>/^\\d+$/.test(p)).map(p=>{try{return{pid:p,uid:fs.statSync("/proc/"+p).uid,cmd:fs.readFileSync("/proc/"+p+"/cmdline","utf8").split("\\0").join(" "),groups:/Groups:[ \\t]*(.*)/.exec(fs.readFileSync("/proc/"+p+"/status","utf8"))[1].trim()}}catch{return null}}).filter(p=>p&&p.uid>=2000&&p.uid<=2100)))`));
    for (const [name, uid] of Object.entries(UID)) {
      const own = pids.filter((p) => p.uid === uid);
      // One process where the MCP runs inside its worker (local, or a Node source in-process).
      const single = ["front", "bridge", "autoparts", "tyres", "deals", "nlgov", "picnic", "ikea", "airbnb", "chrono24", "genius", "rdw", "diy", "solar", "fashion", "homeassistant"];
      assert.ok(own.length >= (single.includes(name) ? 1 : 2), `${name} runs as its own user`);
      for (const p of own) {
        assert.ok(["", String(uid)].includes(p.groups), `${name} has no extra groups: ${p.groups}`);
        // Read as that user: in a container not even root may do this.
        const seen = p.cmd + app.as(uid, `process.stdout.write(require("fs").readFileSync("/proc/${p.pid}/environ","utf8"))`);
        assert.ok(seen.includes("PATH="), "the environment could be read");
        assert.ok(!seen.includes(SECRET.supervisor) && !seen.includes(SECRET.token), `${name}: no app-wide secret`);
        for (const [mcp, key] of [["nlgov", "knmi"], ["marktplaats", "cookie"], ["picnic", "password"]]) {
          assert.ok(!p.cmd.includes(SECRET[key]), "no secret on a command line");
          if (mcp !== name) assert.ok(!seen.includes(SECRET[key]), `${name} doesn't hold the secret of ${mcp}`);
        }
      }
    }
    for (const [name, uid] of Object.entries(UID)) {
      for (const [other, otherUid] of Object.entries(UID)) {
        if (other === name) continue;
        const pid = pids.find((p) => p.uid === otherUid).pid;
        const out = JSON.parse(app.as(uid, `
          const fs=require("fs"),net=require("net");
          const tries={options:()=>fs.readFileSync("${app.data}/options.json"),folder:()=>fs.readdirSync("${app.data}/${other}"),environ:()=>fs.readFileSync("/proc/${pid}/environ"),kill:()=>process.kill(${pid},0),write:()=>fs.writeFileSync("${app.data}/x","")};
          const got=Object.entries(tries).filter(([,f])=>{try{f();return true}catch{return false}}).map(([n])=>n);
          const done=()=>console.log(JSON.stringify(got));
          if("${other}"==="front"||"${name}"==="front")done();else net.connect("${app.runDir}/${other}/mcp.sock").on("connect",function(){got.push("socket");this.destroy();done()}).on("error",done);`));
        assert.deepEqual(out, name === "esphome" && other === "bridge" ? ["socket"] : [], `${name} → ${other}`);
      }
    }
  });
  await check("the status page works, and only for Home Assistant", async () => {
    const page = app.root(`fetch("http://127.0.0.1:${app.ingress}/").then(async r=>console.log(r.status,await r.text()))`);
    assert.match(page, /^200 /);
    for (const text of ["NL-Gov", "Marktplaats", "Picnic", "https://local-mcp.example.com/picnic/write/mcp", "jasp-nerd", "WAINUT", "Ivo Toby", "Punit Arani", "Ramses Leroi", "Frank Wiersma", "Adam Benhassen", "vul e-mail en wachtwoord in"]) assert.ok(page.includes(text), text);
    const pressed = app.root(`fetch("http://127.0.0.1:${app.ingress}/action/picnic/relogin",{method:"POST"}).then(async r=>console.log(r.status,await r.text()))`);
    // A quick action answers at once: its result is in the card.
    assert.match(pressed, /^200 [^]*data-job="action\/picnic\/relogin"><p class="ok">✓ [^<]*vul e-mail/);
    // A long one runs as a job; the page follows it until every shop has a result.
    const started = JSON.parse(app.root(`fetch("http://127.0.0.1:${app.ingress}/action/autoparts/test",{method:"POST",headers:{accept:"application/json"}}).then(async r=>console.log(await r.text()))`));
    assert.equal(typeof started.running, "boolean");
    let progress = started;
    for (let i = 0; i < 60 && progress.running; i++) {
      await sleep(1_000);
      progress = JSON.parse(app.root(`fetch("http://127.0.0.1:${app.ingress}/action/autoparts/test",{headers:{accept:"application/json"}}).then(async r=>console.log(await r.text()))`));
    }
    assert.equal(progress.running, false, "the test of the shops ends");
    assert.match(progress.html, /<ul class="steps">[^]*Motointegrator[^]*MijnAutoOnderdelen/);
    assert.match(progress.html, /van 2 (werkt|werken)/);
    assert.match(app.root(`fetch("http://127.0.0.1:${app.ingress}/").then(async r=>console.log(await r.text()))`), /data-job="action\/autoparts\/test"><ul class="steps">/, "the last result stays on the page");
    assert.match(app.root(`fetch("http://127.0.0.1:${app.ingress}/",{method:"POST",headers:{"sec-fetch-site":"cross-site"}}).then(r=>console.log(r.status))`), /403/);
    if (!native) {
      const ip = run("docker", ["inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}", app.name]).trim();
      assert.equal(await fetch(`http://${ip}:8111/`).then((r) => r.status, () => 403), 403);
    }
    for (const value of Object.values(SECRET)) assert.ok(!page.includes(value));
    const withheld = [...page.matchAll(/<code>([a-z0-9_]+)<\/code> \(nog niet beoordeeld/g)].map((m) => m[1]);
    Object.assign(report, { tools: Object.fromEntries(Object.entries(tools).map(([k, v]) => [k, v.length])), unreviewed: withheld });
  });
  await check("a crashed MCP comes back and leaves the others alone", async () => {
    app.root(`const fs=require("fs");for(const p of fs.readdirSync("/proc"))try{if(/^\\d+$/.test(p)&&fs.statSync("/proc/"+p).uid===2002&&fs.readFileSync("/proc/"+p+"/cmdline","utf8").includes("marktplaats-mcp"))process.kill(+p,"SIGKILL")}catch{}`);
    assert.equal(await status("picnic/read", tokens["picnic/read"].access_token), 200);
    await sleep(1500);
    const client = await connect("marktplaats/read", tokens["marktplaats/read"].access_token);
    assert.ok((await client.listTools()).tools.length > 0);
    await client.close();
  });
  await check("no secret in the log or readable in /data", async () => {
    const logs = app.logs();
    assert.ok(logs.length > 200);
    for (const [name, value] of Object.entries(SECRET)) assert.ok(!logs.includes(value), `${name} is in the log`);
    const oauth = app.root(`console.log(require("fs").readFileSync("${app.data}/front/oauth.json","utf8"))`);
    assert.ok(!oauth.includes(tokens["picnic/read"].access_token) && !oauth.includes(SECRET.token));
  });
  if (reportFile) fs.writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.log("      tools per address:", JSON.stringify(report.tools), "unreviewed:", JSON.stringify(report.unreviewed));

  const dir = app.dir;
  await app.stop();
  startApp({ ...OPTIONS, picnic: { enabled: false } }, dir);
  await ready();
  await check("sign-ins survive a restart; a switched-off MCP is gone", async () => {
    for (let i = 0; i < 40 && await status("nlgov/read", tokens["nlgov/read"].access_token) !== 200; i++) await sleep(500);
    assert.equal(await status("nlgov/read", tokens["nlgov/read"].access_token), 200);
    assert.equal(await status("picnic/read", tokens["picnic/read"].access_token), 404);
  });
  await app.stop();
  startApp({ ...OPTIONS, access_token: `other${SECRET.token}` }, dir);
  await ready();
  await check("another access_token revokes every sign-in", async () => {
    assert.equal(await status("nlgov/read", tokens["nlgov/read"].access_token), 401);
  });
  await app.stop();

  // From here on the MCPs sleep after three quiet seconds.
  startApp({ ...OPTIONS, log_level: "info" }, undefined, "3");
  await ready();
  const running = (uid) => JSON.parse(app.root(`const fs=require("fs");console.log(JSON.stringify(fs.readdirSync("/proc").filter(p=>/^\\d+$/.test(p)).filter(p=>{try{return fs.statSync("/proc/"+p).uid===${uid}&&fs.readFileSync("/proc/"+p+"/cmdline","utf8")}catch{return false}})))`)).length;
  const SLEEPERS = Object.entries(UID).filter(([name]) => name !== "front");
  const awake = () => SLEEPERS.filter(([, uid]) => running(uid)).map(([name]) => name);
  const until = async (what, test, seconds = 60) => {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(250)) if (await test()) return;
    throw new Error(`${what}; awake: ${awake()}`);
  };
  const again = {};
  await check("after a start every MCP is tried once and then sleeps, without leftover processes", async () => {
    await until("not every MCP was tried", () => app.logs().includes("Every MCP is known"));
    await until("they don't sleep", () => awake().length === 0, 15);
    const page = app.root(`fetch("http://127.0.0.1:${app.ingress}/").then(async r=>console.log(await r.text()))`);
    assert.equal(page.match(/slaapt, start bij gebruik/g)?.length, 10, `all but ESPHome and Picnic, which are asked for their state, and the small local MCPs: ${page.match(/<h2[^>]*>[^<]*|draait niet|draait\b|slaapt, start bij gebruik/g)}`);
    assert.ok(picnicMcp.keepRunning({ email: "a", password: "b" }) && !picnicMcp.keepRunning({ email: "", password: "" }), "a Picnic login stays");
  });
  await check("a client sees the same tools while the MCP server itself keeps sleeping", async () => {
    await until("they don't sleep after a look at the page", () => awake().length === 0, 45);
    for (const address of ALL) {
      again[address] = await signIn(address);
      const client = await connect(address, again[address].access_token);
      assert.deepEqual((await client.listTools()).tools.map((t) => t.name).sort(), tools[address], address);
      if (client.getServerCapabilities().prompts) assert.ok((await client.listPrompts()).prompts);
      await client.close();
      const [id] = address.split("/");
      if (id !== "esphome") assert.equal(running(UID[id]), 1, `${id}: only the small process runs`);
    }
  });
  await check("a call wakes the MCP; requests around falling asleep never fail", async () => {
    await until("they don't sleep", () => awake().length === 0, 45);
    const call = async (address, name, args) => {
      const client = await connect(address, again[address].access_token);
      const res = await client.callTool({ name, arguments: args });
      await client.close();
      assert.ok(!res.isError, JSON.stringify(res).slice(0, 300));
      return JSON.stringify(res);
    };
    await Promise.all([
      call("fli/read", "find_airports", { query: "Schiphol" }).then((text) => assert.match(text, /AMS/)),
      call("esphome/read", "get_config", { configuration: "desk.yaml" }).then((text) => assert.match(text, /called/)),
      call("homeassistant/all", "ha_call_service", {}).then((text) => assert.match(text, /ha called ha_call_service/)),
      ...[2950, 3000, 3030, 3060, 3100].reduce(([last], wait) => [last
        .then(() => Promise.all([1, 2, 3].map(() => call("marktplaats/read", "list_categories", {}))))
        .then(() => sleep(wait))], [Promise.resolve()]),
    ]);
    await until("they don't sleep again", () => awake().length === 0, 15);
  });
} finally {
  if (failed) console.log(app.logs().split("\n").slice(-60).join("\n"));
  await app.stop();
}
console.log(failed ? `${failed} failed` : "all passed");
fake.kill();
process.exit(failed ? 1 : 0);
