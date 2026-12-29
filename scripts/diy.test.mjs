// Tests Bouwmarkt on pages shaped like those of the shops (December 2026),
// without a network:  node --test scripts/diy.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import diy from "../local_mcp/mcps/diy/mcp.mjs";
import { call, configure } from "../local_mcp/mcps/diy/server.mjs";

let pages; // [part of the url, final url, html]
let asked;
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const found = pages.find(([part]) => String(url).includes(part));
  const res = new Response(found ? found[2] : "", { status: found ? 200 : 404 });
  Object.defineProperty(res, "url", { value: found?.[1] ?? String(url) });
  return res;
};
beforeEach(() => { asked = []; });
const run = async (args) => (await call("search_products", args)).structuredContent;

const tsPage = (items) => `<title>Toolstation | Zoekresultaten voor x</title><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@graph": [
  { "@type": "WebSite", name: "Toolstation" },
  { "@type": "ItemList", itemListElement: items.map(([name, id, price, stock], i) => ({ "@type": "ListItem", position: i + 1, item: { "@type": "Product", name, url: `http://www.toolstation.nl/x/p${id}`,
    offers: { "@type": "Offer", price, priceCurrency: "EUR", availability: `https://schema.org/${stock}`, shippingDetails: { shippingRate: { value: 0 } } } } })) },
] })}</script>`;
const emCard = (title, sku, incl, excl, days) => `<div class="item product product-item h-full"><div class="product-item-card"><a class="absolute" href="https://www.elektramat.nl/${sku}/" data-sku="${sku}" data-title="${title.replace(/ /g, "&#x20;")}"></a>
  <div class="product-item-delivery"><span>Levertijd &nbsp; </span> <strong class="font-bold"> ${days} </strong></div>
  <span data-label="incl." data-price-amount="${incl}" data-price-type="finalPrice" class="price-wrapper"><span class="price">x</span></span>
  <span data-label="excl." data-price-amount="${excl}" data-price-type="basePrice" class="price-wrapper"><span class="price">y</span></span></div></div>`;

test("no shop is asked unless its option is on", async () => {
  configure({ options: {} });
  await assert.rejects(run({ query: "boormachine" }), /No shop is switched on/);
  assert.equal(asked.length, 0);
  assert.equal(diy.browser({ toolstation: true }), false, "a browser only for Hornbach");
  assert.equal(diy.browser({ hornbach: true }), true);
  assert.equal(diy.status({ options: { elektramat: true } }).filter((s) => s.state === "warn").length, 1);
});

test("Toolstation and Elektramat together, cheapest first, with availability", async () => {
  configure({ options: { toolstation: true, elektramat: true } });
  pages = [
    ["toolstation.nl/search?q=klopboor", "https://www.toolstation.nl/search?q=klopboor", tsPage([["Klopboor A", 111, 89.99, "InStock"], ["Klopboor B", 222, 49.5, "OutOfStock"]])],
    ["elektramat.nl/catalogsearch/result/?q=klopboor", "https://www.elektramat.nl/catalogsearch/result/?q=klopboor", emCard("Klopboor C (X1)", "401", "60.4999", "50", "1 werkdag")],
  ];
  const r = await run({ query: "klopboor" });
  assert.deepEqual(r.shops, [{ shop: "Toolstation", found: 2 }, { shop: "Elektramat", found: 1 }]);
  assert.deepEqual(r.products.map((p) => [p.shop, p.name, p.price, p.availability]), [
    ["Toolstation", "Klopboor B", 49.5, "niet op voorraad"], ["Elektramat", "Klopboor C (X1)", 60.5, "leverbaar"], ["Toolstation", "Klopboor A", 89.99, "op voorraad"]]);
  assert.equal(r.products[0].url, "https://www.toolstation.nl/x/p222");
  assert.equal(r.products[0].code, "222");
  assert.equal(r.products[1].price_excl_vat, 50);
  assert.equal(r.products[1].delivery, "levertijd 1 werkdag");
  const stocked = await run({ query: "klopboor", in_stock_only: true, shops: ["toolstation"] });
  assert.deepEqual(stocked.products.map((p) => p.name), ["Klopboor A"]);
});

test("a search that leads to a category says so; a changed page is an error", async () => {
  configure({ options: { elektramat: true } });
  pages = [
    ["q=stopcontact", "https://www.elektramat.nl/schakelmateriaal/stopcontacten/", emCard("Stopcontact", "9", "4.0293", "3.33", "1 werkdag")],
    ["q=kapot", "https://www.elektramat.nl/catalogsearch/result/?q=kapot", "<html>something else</html>".padEnd(200, " ")],
  ];
  const r = await run({ query: "stopcontact" });
  assert.equal(r.shops[0].category_page, "https://www.elektramat.nl/schakelmateriaal/stopcontacten/");
  assert.equal(r.products[0].price, 4.03);
  configure({ options: { toolstation: true } });
  pages = [["toolstation.nl/search?q=kapot", "https://www.toolstation.nl/search?q=kapot", "<html>other</html>"]];
  const broken = await run({ query: "kapot" });
  assert.match(broken.shops[0].error, /looks different/);
});
