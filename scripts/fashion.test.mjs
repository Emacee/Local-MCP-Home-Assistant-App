// Tests Kleding on pages shaped like Otrium's (December 2026), without a
// network:  node --test scripts/fashion.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import fashion from "../local_mcp/mcps/fashion/mcp.mjs";
import { call, configure, testShops } from "../local_mcp/mcps/fashion/server.mjs";

let pages; // [part of the url, html]
let asked;
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const found = pages.find(([part]) => String(url).endsWith(part));
  const res = new Response(found ? found[1] : "", { status: found ? 200 : 404 });
  Object.defineProperty(res, "url", { value: String(url) });
  return res;
};
beforeEach(() => { asked = []; });
const run = async (name, args) => (await call(name, args)).structuredContent;

const next = (page, pageProps) => `<html><body><div id="__next"></div><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ page, props: { pageProps } })}</script></body></html>`;
const product = (name, slug, price, was, sizes, categories, shop = ["men"]) => ({ __typename: "CatalogProduct", name, slug, price, regular_price: was, available_sizes: sizes,
  available_sizes_label: `${sizes.length} maten beschikbaar`, translated_category_names: categories, product_shop_type: shop, labels: [{ value: "Prijsdaling" }], brand: { name: "Nike" } });
const listing = (products, page, pagesTotal, total) => next("/brands/[...slug]", { initialListingState: { products, totalResults: total, totalPages: pagesTotal, page: page - 1 } });
const otrium = [
  ["otrium.nl/merken", next("/brands", { brands: [{ name: "Nike", slug: "nike" }, { name: "Levi's", slug: "levi-s" }, { name: "Nike ACG", slug: "nike-acg" }] })],
  ["otrium.nl/merken/nike/heren", listing([
    product("NIKE AIR MAX MEN'S SHOES BLACK", "air-max-black", 89.99, 160, ["eu-42", "us-9", "uk-8", "eu-44", "eu-42.5"], ["Heren", "Schoenen", "Sneakers"]),
    product("NIKE CLUB FLEECE HOODIE GREY", "club-hoodie", 39.99, 65, ["int-xl", "int-s", "int-m"], ["Heren", "Kleding", "Hoodies"]),
  ], 1, 2, 3)],
  ["otrium.nl/merken/nike/heren?page=2", listing([product("NIKE PEGASUS MEN'S ROAD RUNNING SHOES WHITE", "pegasus-white", 59, 59, ["eu-44"], ["Heren", "Schoenen"])], 2, 2, 3)],
  ["otrium.nl/merken/levi-s/heren", listing([product("501 ORIGINAL JEANS", "501", 49.99, 110, ["waist/length-w32l32", "waist/length-w30l32"], ["Heren", "Jeans"])], 1, 1, 1)],
];

test("Zalando is off and Otrium on by default; a browser only for Zalando", async () => {
  configure({ options: {} });
  await assert.rejects(run("search_zalando", { query: "sneakers" }), /Zalando is switched off/);
  await assert.rejects(run("search_uniqlo", { query: "trui" }), /Uniqlo is switched off/);
  await assert.rejects(run("search_suitsupply", { query: "pak" }), /Suitsupply is switched off/);
  assert.match(fashion.status({ options: { suitsupply: true, browser: { token: "t" } } })[1].text, /robots\.txt verbiedt/);
  assert.equal(fashion.browser({ uniqlo: true }), true);
  assert.equal(fashion.status({ options: { zalando: true, uniqlo: true, browser: { token: "t" } } }).filter((s) => s.state === "warn").length, 2, "a warning per browser shop");
  assert.equal(fashion.browser({}), false);
  assert.equal(fashion.browser({ zalando: true }), true);
  assert.equal(fashion.status({ options: {} })[0].state, "ok");
  assert.equal(fashion.status({ options: { zalando: true } }).filter((s) => s.state === "warn").length, 2, "a warning and no browser yet");
  configure({ options: { otrium: false } });
  await assert.rejects(run("search_otrium", { brand: "Nike" }), /Otrium is switched off/);
  assert.equal(asked.length, 0);
});

test("Otrium: brand, every page, Dutch words, sizes and price, cheapest first", async () => {
  configure({ options: {} });
  pages = otrium;
  assert.deepEqual((await run("list_otrium_brands", { contains: "nike" })).brands, ["Nike", "Nike ACG"]);
  const r = await run("search_otrium", { brand: "nike", gender: "men", query: "schoenen" });
  assert.deepEqual([r.brand, r.total_of_brand, r.read, r.found], ["Nike", 3, 3, 2]);
  assert.deepEqual(r.products.map((p) => [p.name, p.price]), [["NIKE PEGASUS MEN'S ROAD RUNNING SHOES WHITE", 59], ["NIKE AIR MAX MEN'S SHOES BLACK", 89.99]]);
  const air = r.products[1];
  assert.deepEqual([air.was, air.discount_pct, air.sizes, air.url], [160, 44, ["EU 42", "EU 42.5", "EU 44"], "https://www.otrium.nl/product/air-max-black"]);
  assert.equal(r.products[0].was, undefined, "no price before when there is no discount");
  assert.deepEqual((await run("search_otrium", { brand: "Nike", gender: "men", size: "m" })).products.map((p) => p.sizes), [["S", "M", "XL"]]);
  assert.equal((await run("search_otrium", { brand: "Nike", gender: "men", size: "42", max_price: 80 })).found, 0);
  assert.equal((await run("search_otrium", { brand: "Nike", gender: "men", query: "trui grijs" })).found, 1, "a hoodie is a trui, grey is grijs");
  const jeans = await run("search_otrium", { brand: "levis", gender: "men", size: "32/32" });
  assert.deepEqual([jeans.brand, jeans.products[0].sizes], ["Levi's", ["W30 L32", "W32 L32"]]);
  await assert.rejects(run("search_otrium", { brand: "Gucci" }), /no brand 'Gucci'/);
  await assert.rejects(run("search_otrium", { brand: "nik" }), /More brands match/);
  assert.ok(asked.every((u) => u.startsWith("https://www.otrium.nl/merken")), "only brand pages, never its search service");
});

test("the test button asks Otrium", async () => {
  configure({ options: {} });
  pages = [...otrium, ["otrium.nl/merken/nike", listing([], 1, 0, 0)]];
  const steps = [];
  assert.equal(await testShops((s) => steps.push(s)), "1 van 1 werkt");
  assert.match(steps.at(-1)[0].text, /3 merken/);
});
