// Hornbach shows every automated visitor a JavaScript check, so it is read
// through the Chromium of this MCP in the Local MCP Browser app, with the
// page reader of Car parts (schema.org data, or else product cards). Its
// robots.txt can't be read without a browser either; it is off until its
// option is switched on. It was written without access to Hornbach: "Test
// de winkels" on the app's page shows whether it works.
import { connect } from "../../core/cdp.mjs";
import { CHALLENGE, READ } from "../autoparts/browser-shops.mjs";

export const BROWSER_SHOPS = [
  { id: "hornbach", option: "hornbach", shop: "Hornbach", search: (q) => `https://www.hornbach.nl/s/${encodeURIComponent(q)}` },
];

const CACHE_MS = 10 * 60_000;
const REST_MS = 10 * 60_000;
const cache = new Map(); // "shop query" → { at, json }
const state = new Map(); // shop → { restUntil }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Runs in the page: whether an offer card says it is (not) in stock.
const STOCK = (text) => (/niet (meer )?(op voorraad|leverbaar|beschikbaar)|uitverkocht/i.test(text) ? "niet op voorraad"
  : /op voorraad|direct leverbaar|beschikbaar/i.test(text) ? "op voorraad" : null);

async function searchShop(browser, shop, query) {
  const page = await browser.newPage();
  try {
    await page.goto(shop.search(query), { settleMs: 2_000 });
    // A check in a real browser often passes by itself within seconds.
    for (let i = 0; i < 10 && (await page.evaluate(CHALLENGE)); i++) await sleep(2_000);
    if (await page.evaluate(CHALLENGE)) throw Object.assign(new Error("the shop shows a bot check to this browser"), { refused: true });
    await sleep(2_000);
    const { offers } = await page.evaluate(READ);
    return {
      total: offers.length,
      products: offers.map((o) => ({
        shop: shop.shop, name: o.name ?? null, brand: o.brand ? String(o.brand) : null, code: o.part_number ? String(o.part_number) : null,
        price: Math.round(o.price * 100) / 100, availability: STOCK(o.text ?? ""), availability_where: "volgens de pagina",
        delivery: null, rating: null, url: o.url,
      })),
    };
  } finally {
    await page.close();
  }
}

/** { shop, total, products } or { shop, error } for every browser shop that is on. */
export async function searchBrowserShops(settings, query, wanted) {
  const on = BROWSER_SHOPS.filter((s) => settings.options?.[s.option] === true && wanted(s.id));
  if (!on.length) return [];
  let browser;
  const answers = [];
  try {
    for (const shop of on) {
      const key = `${shop.id} ${query.toLowerCase()}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_MS) { answers.push({ shop: shop.shop, ...JSON.parse(hit.json) }); continue; }
      const s = state.get(shop.id) ?? { restUntil: 0 };
      state.set(shop.id, s);
      if (Date.now() < s.restUntil) { answers.push({ shop: shop.shop, error: "the shop refused an earlier request; try again in 10 minutes", products: [] }); continue; }
      try {
        browser ??= await connect(settings.options.browser);
        const result = await searchShop(browser, shop, query);
        cache.set(key, { at: Date.now(), json: JSON.stringify(result) });
        if (cache.size > 40) cache.delete(cache.keys().next().value);
        answers.push({ shop: shop.shop, ...result });
      } catch (err) {
        if (err.refused) s.restUntil = Date.now() + REST_MS;
        settings.log?.("debug", "A shop could not be read", { shop: shop.shop, err: String(err.message) });
        answers.push({ shop: shop.shop, error: err.message, products: [] });
      }
    }
  } finally {
    browser?.close();
  }
  return answers;
}
