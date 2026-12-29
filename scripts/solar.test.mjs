// Tests Zonne-energie on pages shaped like those of the shops (December
// 2026), without a network:  node --test scripts/solar.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import solar from "../local_mcp/mcps/solar/mcp.mjs";
import { call, configure, testShops } from "../local_mcp/mcps/solar/server.mjs";

let pages; // [part of the url, body]
let asked;
globalThis.fetch = async (url) => {
  asked.push(String(url));
  const found = pages.find(([part]) => String(url).includes(part));
  const res = new Response(found ? found[1] : "", { status: found ? 200 : 404 });
  Object.defineProperty(res, "url", { value: String(url) });
  return res;
};
beforeEach(() => { asked = []; });
const run = async (args) => (await call("search_products", args)).structuredContent;

const variant = (title, price, available = true) => ({ title, price: String(price), available, compare_at_price: null, sku: "G1" });
const soProducts = { products: [
  { title: "SMA Sunny Tripower 8.0 SE Hybrid-Wechselrichter 8 kW, 2 MPPT, 3-phasig", vendor: "SMA", product_type: "Wechselrichter", handle: "sma-stp-8", variants: [variant("0 % MwSt.", 1199), variant("19 % MwSt.", 1426.81)] },
  { title: "Growatt MIC 1000TL-X2 Wechselrichter 1 kW, 1-phasig", vendor: "Growatt", product_type: "Wechselrichter", handle: "growatt-mic", variants: [variant("0 % MwSt.", 150, false), variant("19 % MwSt.", 178.5, false)] },
  { title: "Victron Skylla-TG 24/50 Ladegerät", vendor: "Victron", product_type: "Zubehör", handle: "skylla", variants: [variant("Default Title", 900)] },
  { title: "BYD HVM 11.0 Batteriespeicher 11 kWh", vendor: "BYD", product_type: "Batteriespeicher", handle: "byd-hvm", variants: [variant("Default Title", 3999)] },
] };
const sitemap = `<?xml version="1.0"?><urlset>
<url><loc><![CDATA[https://uwsolarinstallatieshop.nl/c/12-omvormers.html]]></loc></url>
<url><loc><![CDATA[https://uwsolarinstallatieshop.nl/omvormers/3-growatt-mic-1000tl-x2.html]]></loc></url>
<url><loc><![CDATA[https://uwsolarinstallatieshop.nl/thuisbatterijen/580-growatt-noah-2000.html]]></loc></url>
<url><loc><![CDATA[https://uwsolarinstallatieshop.nl/victron-zekeringen/90-victron-glaszekering-24-50.html]]></loc></url>
</urlset>`;
const uwPage = (name, price, stock, shown) => `<html><script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org/", "@type": "Product", name, category: "Omvormers", sku: "S1", gtin13: "8712345678901", brand: { "@type": "Brand", name: "Growatt" },
  offers: { "@type": "Offer", priceCurrency: "EUR", price, availability: `https://schema.org/${stock}` } })}</script><div class="product-prices">${shown}</div><p>Geleverd binnen 2 tot 6 werkdagen.</p></html>`;
const sgProduct = (name, path, cents, inStock, text) => ({ name, permalink: `https://www.stralendgroen.nl/${path}`, sku: "", is_in_stock: inStock, stock_availability: { text },
  prices: { price: String(cents), regular_price: String(cents), currency_minor_unit: 2 }, categories: [{ name: "Omvormers" }] });
const sgMic = [sgProduct("Growatt MIC 1000X &#8211; 1 kW", "product/growatt-mic-1000x/", 19900, true, "4 op voorraad"),
  sgProduct("Growatt MIC 1000X &#8211; 1 kW", "fr/product/growatt-mic-1000x/", 19900, true, "4 op voorraad"),
  sgProduct("Growatt MIC 1000X (2ekans) 641", "product/growatt-mic-1000x-2ekans-641/", 17900, false, "Niet meer leverbaar")];
const shop = [
  ["stralendgroen.nl/wp-json/wc/store/v1/products?search=Growatt%20omvormer%201000", "[]"],
  ["stralendgroen.nl/wp-json/wc/store/v1/products?search=omvormer&per_page=60", JSON.stringify(sgMic)],
  ["stralendgroen.nl/wp-json/wc/store/v1/products?search=omvormer%203-fase", JSON.stringify([sgProduct("Solaredge 4.0 kW omvormer 3-fase", "product/se4/", 14500, true, "19 op voorraad")])],
  ["stralendgroen.nl/wp-json/wc/store/v1/products?search=", "[]"],
  ["solaroutlet.de/products.json?limit=250&page=1", JSON.stringify(soProducts)],
  ["uwsolarinstallatieshop.nl/1_nl_0_sitemap.xml", sitemap],
  ["3-growatt-mic-1000tl-x2.html", uwPage("Growatt MIC 1000TL-X2", "178", "InStock", "<span>€&nbsp;178,00</span> Exclusief belasting")],
  ["580-growatt-noah-2000.html", uwPage("Growatt NOAH 2000", "420.93", "OutOfStock", "<span>€&nbsp;420,93</span> excl. btw <span>€&nbsp;509,33</span> incl. btw")],
];

test("both shops are on by default and can be switched off", async () => {
  configure({ options: { solaroutlet: false, uwsolarinstallatie: false, stralendgroen: false } });
  await assert.rejects(run({ query: "omvormer" }), /No shop is switched on/);
  assert.equal(asked.length, 0);
  assert.equal(solar.status({ options: {} })[0].state, "ok");
  assert.deepEqual(solar.secrets({}), [], "a worker asks every MCP for its secrets");
  assert.equal(solar.status({ options: { solaroutlet: false, uwsolarinstallatie: false, stralendgroen: false } })[0].state, "warn");
});

test("a Dutch word finds German names; numbers stand on their own; cheapest first", async () => {
  configure({ options: {} });
  pages = shop;
  const r = await run({ query: "Growatt omvormer 1000" });
  assert.deepEqual(r.shops, [{ shop: "Solar Outlet", found: 1 }, { shop: "Uwsolarinstallatie Shop", found: 1 }, { shop: "Stralend Groen", found: 2 }]);
  assert.deepEqual(r.products.map((p) => [p.shop, p.name, p.price]), [["Uwsolarinstallatie Shop", "Growatt MIC 1000TL-X2", 178], ["Stralend Groen", "Growatt MIC 1000X (2ekans) 641", 179],
    ["Solar Outlet", "Growatt MIC 1000TL-X2 Wechselrichter 1 kW, 1-phasig", 178.5], ["Stralend Groen", "Growatt MIC 1000X – 1 kW", 199]].sort((a, b) => a[2] - b[2]));
  // Its search found nothing for the whole query, so the longest word is asked; the French copy is left out.
  const sg = r.products.find((p) => p.price === 199);
  assert.equal(sg.url, "https://www.stralendgroen.nl/product/growatt-mic-1000x/");
  assert.equal(sg.availability, "4 op voorraad");
  const [uw] = r.products;
  const so = r.products.find((p) => p.shop === "Solar Outlet");
  assert.equal(uw.vat, "the shop shows this price without VAT only");
  assert.equal(uw.availability, "op voorraad");
  assert.equal(uw.delivery, "Geleverd binnen 2 tot 6 werkdagen");
  assert.equal(uw.url, "https://uwsolarinstallatieshop.nl/omvormers/3-growatt-mic-1000tl-x2.html");
  assert.deepEqual(so.prices.map((v) => [v.variant, v.price]), [["0 % MwSt.", 150], ["19 % MwSt.", 178.5]]);
  assert.equal(so.availability, "niet leverbaar");
  // No page that a robots.txt closes: Solar Outlet's search, Uwsolarinstallatie's or Stralend Groen's /?s=.
  assert.ok(!asked.some((u) => /\/search\?|[?&]s=|\/zoeken|controller=search|search_query=/.test(u)), "no search page is asked");
  // "50" is not in "24/50", nor "500" in "5000"; a category page is no product.
  assert.equal((await run({ query: "skylla 50", shops: ["solaroutlet"] })).shops[0].found, 0);
  assert.equal((await run({ query: "skylla 24", shops: ["solaroutlet"] })).shops[0].found, 1);
  assert.equal((await run({ query: "noah 200", shops: ["uwsolar"] })).shops[0].found, 0);
  assert.ok(!asked.some((u) => u.includes("/c/12-")));
});

test("the price with VAT where the page shows it, phases, stock and the test button", async () => {
  configure({ options: {} });
  pages = shop;
  const noah = (await run({ query: "noah", shops: ["uwsolar"] })).products[0];
  assert.deepEqual([noah.price, noah.price_excl_vat, noah.availability, noah.vat], [509.33, 420.93, "niet op voorraad", undefined]);
  assert.equal((await run({ query: "noah", in_stock_only: true })).products.length, 0);
  assert.deepEqual((await run({ query: "omvormer 3 fase" })).products.map((p) => p.name), ["Solaredge 4.0 kW omvormer 3-fase", "SMA Sunny Tripower 8.0 SE Hybrid-Wechselrichter 8 kW, 2 MPPT, 3-phasig"]);
  assert.equal((await run({ query: "thuisbatterij 11 kWh", shops: ["solaroutlet"] })).products[0].price, 3999);
  const steps = [];
  assert.equal(await testShops((s) => steps.push(s)), "3 van 3 werken");
  assert.deepEqual(steps.at(-1).map((s) => s.state), ["ok", "ok", "ok"]);
});
