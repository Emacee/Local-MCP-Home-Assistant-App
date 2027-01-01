// Tests the shop readers of the tyres MCP on pieces of the real pages
// (December 2026), without a network:  node --test scripts/tyres.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { call, parseSize, tools } from "../local_mcp/mcps/tyres/server.mjs";

let pages; // [part of the url, { body, status, url }]
let asked;
globalThis.fetch = async (url) => {
  asked.push(url);
  const page = pages.find(([part]) => url.includes(part))?.[1] ?? { status: 404 };
  const res = new Response(page.body ?? "", { status: page.status ?? 200 });
  Object.defineProperty(res, "url", { value: page.url ?? url });
  return res;
};
beforeEach(() => { pages = []; asked = []; });
const run = async (name, args) => (await call(name, args)).structuredContent;

const abm = (total, list, extra = "") => ({ body: `search_results: "${total}",<select id="m" name="brand"><option value="Michelin">x</option></select>${extra}var impressions = ${JSON.stringify(list.map((p) => ({ id: p.id, products: [p] })))};${list.map((p) => `<a href="/banden/A/B/205-55-R16-91H/${p.id}">`).join("")}` });
const abmTyre = (id, brand, name, price, variant = "205/55 R16 91H") => ({ id, brand, name, variant, price, mpn: "1", ean: "4019238314687", dimension62: "In stock" });
const euTile = (brand, model, dim, price) => `<h2><a href="https://www.euromaster.nl/banden/${brand}/${model}/x?ecommerceCampaignLabel=" class="gtm-product-click" title="Meer informatie">\n<div class="tyre-product-title font-weight-bold">\n<span>${brand}</span>\n<span>${model}</span></div><div class="tyre-product-dim text-nowrap mb-2">\n${dim}\n</div></a><script>{"gtin": "4717784348162","offers":{"availability": "http://schema.org/InStock","price": "91.44"}}</script></h2><del class="product-price-bar font-weight-bold"> € 123,25 </del><div class="product-price mb-1 ">\n€\u00a0${price}\n<a></a></div><div>Montagetarief per band\n€ 42,00</div>`;
const bcTile = (slug, name, icon, price) => `<a class="z-[1] after:content-['']" href="https://www.bandenconcurrent.nl/bandenmerken/${slug}/205-55-16-91H/6209db7a92be/">${name}</a><svg><use href="/_app/sprite.B.svg#star"></use></svg><use href="/_app/sprite.B.svg#${icon}"></use><span class="t">205/55 R16 91H</span><span class="text-red">€\u00a0${price}</span> <span>per band</span><p class="x">Nog 2 stuks</p>`;

test("tyres: three shops, the price a customer pays, cheapest first", async () => {
  pages = [
    ["autobandenmarkt", abm(443, [abmTyre("R-1", "Dunlop", "Dunlop Winter", "75.71")])],
    ["euromaster", { body: `<div id="resultListLoader"></div>${euTile("MAXXIS", "WP6", "205/55 R16&nbsp;91&nbsp;H", "93,50")}<span>21 van 52 banden gevonden</span>` }],
    ["bandenconcurrent", { body: `${bcTile("rockblade/icecruiser-i", "Rockblade Icecruiser I", "snowflake", "46,99")}Weergave 7 van 319 resultaten` }],
  ];
  const r = await run("search_tyres", { size: "205/55R16", season: "winter" });
  assert.deepEqual(r.offers.map((o) => [o.shop, o.brand, o.model, o.size, o.price]), [
    ["BandenConcurrent", "Rockblade", "Icecruiser I", "205/55 R16 91H", 46.99],
    ["Autobandenmarkt", "Dunlop", "Winter", "205/55 R16 91H", 75.71],
    ["Euromaster", "MAXXIS", "WP6", "205/55 R16 91H", 93.5],
  ]);
  assert.deepEqual(r.shops.map((s) => s.found), [443, 319, 52]);
  assert.equal(r.offers[2].fitting_price, 42);
  assert.equal(r.offers[0].stock, "Nog 2 stuks");
});

test("tyres of a brand: the shop's own spelling, and nothing of other brands or seasons", async () => {
  pages = [
    ["brand=Michelin", abm(37, [abmTyre("R-2", "Michelin", "Michelin CrossClimate 2", "98.77"), abmTyre("R-3", "Michelin", "Michelin Alpin 5", "90.00")])],
    ["brand=michelin", abm(0, [abmTyre("R-4", "Delmax", "Delmax UP1", "38.45")])],
    ["euromaster", { status: 403 }],
    ["bandenconcurrent", { body: bcTile("michelin/crossclimate-2", "Michelin CrossClimate 2", "sun-cloud", "93,59") + bcTile("michelin/crossclimate-2", "Michelin CrossClimate 2", "sun", "10,00") }],
  ];
  const r = await run("search_tyres", { size: "205/55 R16 91V", season: "all_season", brand: "michelin", model: "crossclimate 2" });
  assert.deepEqual(r.offers.map((o) => [o.shop, o.price]), [["BandenConcurrent", 93.59], ["Autobandenmarkt", 98.77]]);
  assert.match(r.shops.find((s) => s.shop === "euromaster").error, /refuses automatic requests/);
  const before = asked.filter((u) => u.includes("euromaster")).length;
  await run("search_tyres", { size: "195/65 R15", season: "winter", shops: ["euromaster"] });
  assert.equal(asked.filter((u) => u.includes("euromaster")).length, before, "a shop that refused is left alone");
});

test("input", async () => {
  assert.deepEqual(parseSize("205/55ZR16"), { width: "205", ratio: "55", rim: "16" });
  assert.throws(() => parseSize("16 inch"));
  await assert.rejects(run("search_tyres", { size: "205/55 R16", season: "rain" }));
  await assert.rejects(run("search_tyres", { size: "205/55 R16", season: "winter", shops: ["constructor"] }));
  await assert.rejects(run("search_part", { part_number: "08.7165.11" }), /unknown tool/);
  assert.deepEqual(tools.map((t) => t.name), ["search_tyres"]);
  assert.ok(tools.every((t) => t.inputSchema.additionalProperties === false));
});

// The shop switches in the configuration.
import tyresMcp, { SHOPS } from "../local_mcp/mcps/tyres/mcp.mjs";
import { call as callTyres, configure, tools as tyreTools } from "../local_mcp/mcps/tyres/server.mjs";

test("every shop is on unless switched off", () => {
  configure({ options: { euromaster: false } });
  assert.match(tyreTools[0].description, /Autobandenmarkt, BandenConcurrent,/);
  assert.doesNotMatch(tyreTools[0].description, /Euromaster/);
  assert.equal(tyresMcp.status({ options: { euromaster: false } })[0].state, "ok");
  assert.equal(tyresMcp.status({ options: Object.fromEntries(Object.keys(SHOPS).map((id) => [id, false])) })[0].state, "warn");
});

test("a search refuses when no shop, or only switched-off shops, are asked", async () => {
  configure({ options: { autobandenmarkt: false, bandenconcurrent: false, euromaster: false } });
  await assert.rejects(callTyres("search_tyres", { size: "205/55 R16", season: "winter" }), /No shop is switched on/);
  configure({ options: { euromaster: false } });
  await assert.rejects(callTyres("search_tyres", { size: "205/55 R16", season: "winter", shops: ["euromaster"] }), /switched off/);
  configure({ options: {} });
});
