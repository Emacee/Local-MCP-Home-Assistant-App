// Zalando, Uniqlo and Suitsupply refuse automated visitors, so they are read through the
// Chromium of this MCP in the Local MCP Browser app, with the page reader of
// Car parts. Each is off until its option is switched on. They were written
// without access to the shops' pages: "Test de winkels" on the app's page
// shows whether they work.
import { connect } from "../../core/cdp.mjs";
import { CHALLENGE, READ } from "../autoparts/browser-shops.mjs";

export const BROWSER_SHOPS = {
  zalando: { shop: "Zalando", host: "zalando.nl", search: (q) => `https://www.zalando.nl/catalogus/?q=${encodeURIComponent(q)}` },
  uniqlo: { shop: "Uniqlo", host: "uniqlo.com", search: (q) => `https://www.uniqlo.com/nl/nl/search?q=${encodeURIComponent(q)}` },
  // Suitsupply's robots.txt closes its search page to bots.
  suitsupply: { shop: "Suitsupply", host: "suitsupply.com", search: (q) => `https://suitsupply.com/nl-nl/search?q=${encodeURIComponent(q)}` },
};

const CACHE_MS = 10 * 60_000;
const REST_MS = 10 * 60_000;
const cache = new Map(); // "shop query" → { at, json }
const restUntil = new Map(); // shop → time
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** { total, products } of one shop for a query, through the browser. */
export async function searchBrowserShop(settings, id, query) {
  const shop = BROWSER_SHOPS[id];
  const key = `${id} ${query.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return JSON.parse(hit.json);
  if (Date.now() < (restUntil.get(id) ?? 0)) throw new Error(`${shop.shop} refused an earlier request; try again in 10 minutes`);
  if (!settings.options?.browser?.token) throw new Error("No browser yet: install and start the Local MCP Browser app");
  const browser = await connect(settings.options.browser);
  try {
    const page = await browser.newPage();
    try {
      await page.goto(shop.search(query), { settleMs: 2_000 });
      for (let i = 0; i < 10 && (await page.evaluate(CHALLENGE)); i++) await sleep(2_000);
      if (await page.evaluate(CHALLENGE)) { restUntil.set(id, Date.now() + REST_MS); throw new Error(`${shop.shop} shows a bot check to this browser`); }
      // Their product lists are drawn by scripts after the page loads.
      await sleep(3_000);
      const { offers } = await page.evaluate(READ);
      const result = {
        total: offers.length,
        products: offers.filter((o) => (o.url ?? "").includes(shop.host)).map((o) => ({
          shop: shop.shop, name: o.name ?? null, brand: o.brand ? String(o.brand) : null, price: Math.round(o.price * 100) / 100, url: o.url,
        })),
      };
      cache.set(key, { at: Date.now(), json: JSON.stringify(result) });
      if (cache.size > 40) cache.delete(cache.keys().next().value);
      return result;
    } finally {
      await page.close();
    }
  } finally {
    browser.close();
  }
}
