// Tests the site readers of the deals MCP on pieces of the real pages
// (December 2026), without a network:  node --test scripts/deals.test.mjs
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

process.env.HOME = "/nonexistent"; // no cache or memory on disk
const { call } = await import("../local_mcp/mcps/deals/server.mjs");
const { lastDay } = await import("../local_mcp/mcps/deals/sites.mjs");

let pages; // [part of the url, { body, status }]
let asked;
globalThis.fetch = async (url) => {
  asked.push(url);
  const page = pages.find(([part]) => url.includes(part))?.[1] ?? { status: 404 };
  const res = new Response(page.body ?? "", { status: page.status ?? 200 });
  Object.defineProperty(res, "url", { value: url });
  return res;
};
beforeEach(() => { pages = []; asked = []; });
const run = async (name, args) => (await call(name, args)).structuredContent;

const row = (id, shop, link, brand, product, pack, price, before, per) => `<div class="price-row relative" data-winkel="${shop}" data-flip-id="price-${id}" data-v-6960ac28 data-v-3a44a054><!--[--><div class="col-images" data-v-3a44a054><a href="${link}" target="_blank" rel="sponsored nofollow" class="winkel-logo-link" data-v-3a44a054><img src="x.webp" class="winkel-img"></a></div><div class="col-product" data-v-3a44a054><a href="/${brand.toLowerCase()}" class="merk-label merk-link text-product-card-merkLabel-light dark:text-product-card-merkLabel-dark" data-v-3a44a054>${brand}</a><a href="/${brand.toLowerCase()}/x/maat-5" class="variant-name variant-link" data-v-3a44a054>${product}</a><p class="verpakking-info" data-v-3a44a054>${pack}</p></div><div class="col-price" data-v-3a44a054><span class="price-per-volume-badge" data-v-3a44a054>€${per} per luier</span><div class="price-main" data-v-3a44a054><span class="price-current" data-v-3a44a054>€${price}</span><span class="price-original" data-v-3a44a054>€${before}</span></div><p class="discount-amount" data-v-3a44a054>€8,98 korting (37%)</p><button type="button" class="cta-button" data-v-3a44a054>Koop bij ${shop}</button></div><!--]--><!--teleport start--><!--teleport end--></div>`;
const luier = (...rows) => ({ body: `<div id="complete-list" data-v-e723ca4e><div class="price-rows">${rows.join("")}</div></div>` });
const KV = row(33035, "Kruidvat", "https://www.kruidvat.nl/rascals-maat-5/p/6240106", "Rascal + Friends", "Premium luierbroekjes Maat 5", "2 standaard pakken van 26 luiers <!--[--> · Totaal 52 luiers<!--]-->", "15,00", "23,98", "0,29");
const AH = row(77500, "Albert Heijn", "/r/aanbieding/77500-300-0", "Pampers", "Baby-Dry Maat 5", "Pak van 40 luiers", "12,99", "17,99", "0,32");
const block = (id, title, shop, period) => `<div id="result_box_0" class="ab tc even"><div class="ab inner"><h2 id="ab_head_${id}" class="ab head" style="padding-bottom:4px;">${title} aanbieding</h2><a href="https://www.voordeelmuis.nl/cgi-bin/v.cgi?a=d&d=${id}"><img src="x.jpg"></a><br><span class="ab prompt">Aanbieding bij </span><span class="ab wk_name"><a id="ab_wk_name_${id}" onclick="_l(this)" href="https://www.voordeelmuis.nl/folder/x.htm" title="meer folder aanbiedingen">${shop}</a></span><span class="ab prompt"> van </span><span class="ab period" id="ab_period_${id}">${period}</span><div class="ab text"><span class="ab keywords"><a onclick="_l(this)"  class="ab tw" href="https://www.voordeelmuis.nl/cgi-bin/v.cgi?a=q&q=pampers" title="x">pampers</a> <a onclick="_l(this)"  class="ab tw_hit"  href="https://www.voordeelmuis.nl/cgi-bin/v.cgi?a=q&q=luiers" title="x">luiers</a></span></div></div></div>`;
const vdm = (...blocks) => ({ body: `<h1 class=current_query>U heeft ${blocks.length} actuele folder aanbiedingen gevonden</h1>${blocks.join("")}` });

test("diapers: per diaper from Luier.nl, folder deals of the chosen shops, new marked once", async () => {
  pages = [
    ["winkel=kruidvat", luier(KV)],
    ["winkel=albert-heijn", luier(AH)],
    ["a=q&q=luiers", vdm(block(3420650, "Pampers luierbroekjes", "Kruidvat", "24-27&nbsp;dec"), block(3421971, "Luiers", "Nettorama", "21-27&nbsp;dec"), block(3421972, "Pampers", "Albert&nbsp;Heijn", "29&nbsp;dec-4&nbsp;jan"))],
  ];
  const r = await run("diaper_deals", { shops: ["kruidvat", "albert_heijn", "lidl"], size: "5" });
  assert.deepEqual(r.offers.map((o) => [o.shop, o.price, o.price_before, o.price_per_diaper]), [["Kruidvat", 15, 23.98, 0.29], ["Albert Heijn", 12.99, 17.99, 0.32]]);
  assert.equal(r.offers[0].url, "https://www.kruidvat.nl/rascals-maat-5/p/6240106");
  assert.equal(r.offers[0].package, "2 standaard pakken van 26 luiers · Totaal 52 luiers");
  assert.equal(r.offers[1].url, "https://luier.nl/pampers/x/maat-5", "no link through /r/");
  assert.ok(asked.some((u) => u.includes("winkel=kruidvat") && u.includes("maat=5") && u.includes("sort=prijs-per-asc")));
  assert.ok(!asked.some((u) => u.includes("winkel=lidl")), "Luier.nl doesn't follow Lidl");
  assert.deepEqual(r.folder_deals.map((o) => [o.shop, o.product, o.period]), [["Kruidvat", "Pampers luierbroekjes", "24-27 dec"], ["Albert Heijn", "Pampers", "29 dec-4 jan"]]);
  assert.equal(r.folder_deals[0].url, "https://www.voordeelmuis.nl/cgi-bin/v.cgi?a=d&d=3420650");
  assert.equal(r.folder_deals[0].picture, "https://www.voordeelmuis.nl/img/jpg240/3420/3420650.jpg");
  assert.equal(r.folder_deals[0].keywords, "pampers luiers");
  assert.ok([...r.offers, ...r.folder_deals].every((o) => o.new));
  assert.match(r.note, /Lidl/);

  const before = asked.length;
  const again = await run("diaper_deals", { shops: ["kruidvat", "albert_heijn", "lidl"], size: "5", only_new: true });
  assert.equal(asked.length, before, "answered from the cache");
  assert.deepEqual([again.offers.length, again.folder_deals.length], [0, 0]);
});

test("Voordeelmuis gets no second request within 10 minutes", async () => {
  // The first test asked Voordeelmuis for "luiers" just now.
  pages = [["a=q&q=koffie", vdm(block(1, "Koffie", "PLUS", "22-28&nbsp;dec"))]];
  const refused = await run("folder_deals", { keyword: "Koffie" });
  assert.match(refused.sites[0].error, /10 minutes.*in \d+ minutes/);
  assert.equal(asked.length, 0);
  const remembered = await run("folder_deals", { keyword: "luiers", shops: ["albert_heijn"] });
  assert.deepEqual(remembered.offers.map((o) => [o.shop, o.new]), [["Albert Heijn", false]], "a keyword asked before still answers");
  assert.equal(asked.length, 0);
});

test("a changed or refusing site is an error, not an empty list", async () => {
  pages = [["winkel=trekpleister", { body: "<html>nieuw ontwerp</html>" }]];
  const r = await run("diaper_deals", { shops: ["trekpleister"] });
  assert.match(r.sites[0].error, /looks different/);
  pages = [["winkel=kruidvat", { status: 403 }]];
  const s = await run("diaper_deals", { shops: ["kruidvat"], kind: "pants" });
  assert.match(s.sites[0].error, /refuses automatic requests/);
  await assert.rejects(call("diaper_deals", { shops: ["jumbo"] }), /shops must be from/);
  await assert.rejects(call("diaper_deals", { size: "9" }), /size must be one of/);
});

test("the last day of a folder period", () => {
  const dec = new Date("2026-12-26T12:00:00");
  assert.equal(lastDay("24-27 dec", dec), "2026-12-27");
  assert.equal(lastDay("29 dec-4 jan", dec), "2027-01-04");
  assert.equal(lastDay("deze week", dec), null);
});
