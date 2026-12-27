// Tests the shop readers of the autoparts MCP on pieces of the real pages
// (December 2026), without a network:  node --test scripts/autoparts.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { call, tools } from "../local_mcp/mcps/autoparts/server.mjs";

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

const motoItem = (id, name, brand, number, price) => `<div class="gtm-item" data-item-position="1"><div class="prod-image"><a href="/producten/${id}-x" title="${name}"></a></div><div class="prod-info"><a href="/producten/${id}-x"><span class="prod-info-label cleared heading-s text-bold">${name}</span></a><table><tbody><tr><td class="cf-label"> Fabrikant:&nbsp;&nbsp; </td><td class="cf-value"><strong>${brand}</strong></td></tr><tr><td class="cf-label">Fabrikant nr.:&nbsp;&nbsp; </td><td class="cf-value"><strong>${number}</strong></td></tr></tbody></table></div><div class="new-product-listing__price-details"><span class="heading-xl nowrap">${price} €</span><div class="availability-label"> Op voorraad </div></div><div class="new-product-listing__item"><img src="x.svg" alt="Delivery icon"><div ><span>2-4 werkdagen</span></div></div></div>`;
const moto = (...items) => ({ body: `<h1>Zoekresultaten <small>(${items.length} producten)</small></h1>${items.join("")}` });
const maoPage = (sku, price) => ({
  url: `https://mijnautoonderdelen.nl/auto-onderdelen/brembo-${sku}-remschijven.htm`,
  body: `<script type="application/ld+json">[{"@type":"WebSite"}]</script><script type="application/ld+json">{"@context":"https:\\/\\/schema.org\\/","@type":"Product","name":"Remschijven Brembo 08.7165.11","sku":"${sku}","brand":{"@type":"Brand","name":"Brembo"},"offers":{"@type":"Offer","priceCurrency":"EUR","price":${price},"availability":"https:\\/\\/schema.org\\/InStock"}}</script><meta itemprop="gtin13" content="8020584018132"><div id="pdp_oems"><span class="mao-blueLink" onclick="document.location.href='/results/?search[]=1J0615601'">1J0615601</span><span onclick="document.location.href='/results/?search[]=1J0615601C'">1J0615601C</span></div>`,
});

test("a part: exact at both shops, brand found by itself, alternatives apart", async () => {
  pages = [
    ["motointegrator", moto(motoItem(1, "Remschijf BREMBO 8716511 achter, volledig, 1 Stuk", "BREMBO", "08.7165.11", "16,56"), motoItem(2, "Remschijven DELPHI BG3034C, 2 Stuk", "DELPHI", "BG3034C", "1.029,64"))],
    ["brembo-08716511-x.htm", maoPage("08716511", "21.392799999999998")],
  ];
  const r = await run("search_part", { part_number: "08.7165.11" });
  assert.deepEqual(r.exact.map((o) => [o.shop, o.price, o.pieces]), [["Motointegrator", 16.56, 1], ["MijnAutoOnderdelen", 21.39, null]]);
  assert.equal(r.exact[0].url, "https://www.motointegrator.nl/producten/1-x");
  assert.equal(r.exact[0].delivery, "2-4 werkdagen");
  assert.equal(r.exact[1].ean, "8020584018132");
  assert.deepEqual(r.exact[1].oem_numbers, ["1J0615601", "1J0615601C"]);
  assert.deepEqual(r.alternatives.map((o) => [o.brand, o.price, o.pieces]), [["DELPHI", 1029.64, 2]]);
  const before = asked.length;
  await run("search_part", { part_number: "08.7165.11" });
  assert.equal(asked.length, before, "answered from the cache");
});

test("a part that isn't there, and one that lands on a category page", async () => {
  pages = [["motointegrator", { body: "<h2>Sorry, er zijn geen resultaten gevonden voor</h2>" }], ["mijnautoonderdelen", { url: "https://mijnautoonderdelen.nl/remschijven/", body: "x" }]];
  const r = await run("search_part", { part_number: "ZZ-1", brand: "Brembo" });
  assert.deepEqual([r.exact, r.alternatives, r.shops.map((s) => s.found)], [[], [], [0, 0]]);
  assert.match((await run("search_part", { part_number: "ZZ-1" })).shops[1].note, /give the brand/);
});

test("a changed page is an error, not an empty answer", async () => {
  pages = [["motointegrator", { body: "<html>new design</html>" }]];
  assert.match((await run("search_part", { part_number: "NEW1" })).shops[0].error, /may have changed/);
});

test("input", async () => {
  await assert.rejects(run("search_part", { part_number: "x" }), /too short/);
  await assert.rejects(run("search_tyres", { size: "205/55 R16", season: "winter" }), /unknown tool/);
  assert.deepEqual(tools.map((t) => t.name), ["search_part"]);
  assert.ok(tools.every((t) => t.inputSchema.additionalProperties === false));
});

// Carpardoo: prices in its analytics data, links in its page state (December 2026).
const carpPage = () => {
  const data = { ecommerce: { currencyCode: "EUR", impressions: [
    { id: "1420-46361", articleNumber: "09.9999.11", name: "Remschijf COATED DISC LINE", price: 18.13, brand: "BREMBO" },
    { id: "1420-185795", articleNumber: "10211002", name: "Remschijf", price: 12.9, brand: "F.BECKER" },
  ] }, page: { event: "page", resultItemCount: 97 } };
  const quoted = JSON.stringify(data).replace(/"/g, "&quot;");
  return { body: `<script> const unsanitizedData = '${quoted}'; </script><script>window.__INITIAL_STATE__={"a":{"productId":"1420-46361-82","sku":"1420-46361","displaySku":"09.9999.11","name":"Remschijf","productUrl":"\\u002Fproduct\\u002F1420-46361-82","brandName":"BREMBO"},"b":{"sku":"1420-185795","productUrl":"\\u002Fproduct\\u002F1420-185795-82"}}</script>` };
};

test("Carpardoo is asked only when its option is on, and read from its data", async () => {
  const { configure } = await import("../local_mcp/mcps/autoparts/server.mjs");
  pages = [["motointegrator", moto()], ["carpardoo.nl/catalog/search", carpPage()]];
  configure({ options: {} });
  await run("search_part", { part_number: "09.9999.12" });
  assert.ok(!asked.some((u) => u.includes("carpardoo")), "off by default");
  configure({ options: { carpardoo: true } });
  const r = await run("search_part", { part_number: "09.9999.11" });
  assert.deepEqual(r.exact.map((o) => [o.shop, o.brand, o.price, o.url]), [["Carpardoo", "BREMBO", 18.13, "https://www.carpardoo.nl/product/1420-46361-82"]]);
  assert.deepEqual(r.alternatives.map((o) => [o.brand, o.part_number]), [["F.BECKER", "10211002"]]);
  assert.deepEqual(r.shops.find((s) => s.shop === "Carpardoo"), { shop: "Carpardoo", found: 97 });
  const { tools: listed } = await import("../local_mcp/mcps/autoparts/server.mjs");
  assert.match(JSON.parse(JSON.stringify(listed))[0].description, /Carpardoo/);
  configure({ options: {} });
});
