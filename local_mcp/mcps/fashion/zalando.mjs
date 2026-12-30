// Zalando refuses automated visitors (HTTP 403 even for its home page), so it
// is read through the Chromium of this MCP in the Local MCP Browser app, with
// the page reader of Car parts. It is off until its option is switched on.
// It was written without access to Zalando's pages: "Test de winkels" on the
// app's page shows whether it works.
import { connect } from "../../core/cdp.mjs";
import { CHALLENGE, READ } from "../autoparts/browser-shops.mjs";

const CACHE_MS = 10 * 60_000;
const REST_MS = 10 * 60_000;
const cache = new Map(); // query → { at, json }
let restUntil = 0;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** { total, products } for a query, through the browser. */
export async function searchZalando(settings, query) {
  const key = query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return JSON.parse(hit.json);
  if (Date.now() < restUntil) throw new Error("Zalando refused an earlier request; try again in 10 minutes");
  if (!settings.options?.browser?.token) throw new Error("No browser yet: install and start the Local MCP Browser app");
  const browser = await connect(settings.options.browser);
  try {
    const page = await browser.newPage();
    try {
      await page.goto(`https://www.zalando.nl/catalogus/?q=${encodeURIComponent(query)}`, { settleMs: 2_000 });
      for (let i = 0; i < 10 && (await page.evaluate(CHALLENGE)); i++) await sleep(2_000);
      if (await page.evaluate(CHALLENGE)) { restUntil = Date.now() + REST_MS; throw new Error("Zalando shows a bot check to this browser"); }
      await sleep(2_000);
      const { offers } = await page.evaluate(READ);
      const result = {
        total: offers.length,
        products: offers.filter((o) => /zalando\.nl\//.test(o.url ?? "")).map((o) => ({
          shop: "Zalando", name: o.name ?? null, brand: o.brand ? String(o.brand) : null, price: Math.round(o.price * 100) / 100, url: o.url,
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
