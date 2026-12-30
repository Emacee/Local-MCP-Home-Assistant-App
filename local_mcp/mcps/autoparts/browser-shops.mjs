// Shops that only answer a real browser: Winparts, AUTODOC and Mister-Auto.
// They use the Chromium of this MCP in the Local MCP Browser app. Their
// robots.txt closes search to robots, so each one is off until its option is
// switched on. The same care as http.mjs: one question at a time per shop,
// answers kept 10 minutes, and a rest of 10 minutes after a refusal.
//
// The reader is the same for every shop: it types the number in the shop's
// own search box and reads the results from the product data in the page
// (schema.org), or else from the product cards. It was written without
// access to these shops; "Test de winkels" on the app's page shows whether
// it works.
import { connect } from "../../core/cdp.mjs";
import { norm } from "./shops.mjs";

export const BROWSER_SHOPS = [
  { id: "winparts", option: "winparts", shop: "Winparts", home: "https://www.winparts.nl/" },
  { id: "autodoc", option: "autodoc", shop: "AUTODOC", home: "https://www.autodoc.nl/" },
  { id: "misterauto", option: "mister_auto", shop: "Mister-Auto", home: "https://www.mister-auto.nl/" },
];

const CACHE_MS = 10 * 60_000;
const REST_MS = 10 * 60_000;
const cache = new Map(); // "shop number" → { at, json }
const state = new Map(); // shop → { queue, restUntil }

// Runs in the page: puts the number in the search box and submits it.
const SEARCH = (number) => `(() => {
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 40 && r.height > 10 && getComputedStyle(el).visibility !== "hidden"; };
  const fields = [...document.querySelectorAll('input[type=search], input[type=text], input:not([type])')]
    .filter((el) => /zoek|search|keyword|query|artikel|onderdeel|^q$|^s$/i.test([el.name, el.id, el.placeholder, el.getAttribute("aria-label"), el.className].join(" ")));
  const field = fields.find(visible) ?? fields[0];
  if (!field) return false;
  field.focus();
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
  set.call(field, ${JSON.stringify(number)});
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
})()`;

// Runs in the page: what looks like a list of products with prices. Also
// used by Bouwmarkt (mcps/diy).
export const READ = `(() => {
  const euros = (t) => { const m = /(\\d{1,3}(?:[.\\s]\\d{3})+|\\d+)[,.](\\d{2})(?!\\d)/.exec(t ?? ""); return m ? Number(m[1].replace(/[.\\s]/g, "") + "." + m[2]) : null; };
  const abs = (u) => { try { return u ? new URL(u, location.href).href : null; } catch { return null; } };
  const out = [];
  // 1. schema.org data, as JSON-LD.
  const walk = (o) => {
    if (!o || typeof o !== "object") return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (o["@graph"]) walk(o["@graph"]);
    if (Array.isArray(o.itemListElement)) walk(o.itemListElement.map((e) => e.item ?? e));
    if ([].concat(o["@type"]).includes("Product")) {
      const offer = [].concat(o.offers ?? [])[0] ?? {};
      const price = Number(offer.price ?? offer.lowPrice);
      if (price > 0) out.push({ name: o.name, brand: o.brand?.name ?? o.brand, part_number: o.mpn ?? o.sku, price, url: abs(o.url ?? offer.url), text: [o.name, o.mpn, o.sku].join(" ") });
    }
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) { try { walk(JSON.parse(s.textContent)); } catch {} }
  if (out.length > 1) return { how: "schema.org", offers: out };
  // 2. Product cards: the smallest block with one product link and a price.
  const old = (el) => el.closest("del, s, strike, [class*=old i], [class*=strike i], [class*=crossed i], [class*=was i], [class*=regular i], [class*=before i]");
  const priceRe = /(€\\s?\\d)|(\\d[,.]\\d{2}\\s?€)/;
  const leaves = [...document.querySelectorAll("body *")].filter((el) => el.childElementCount === 0 && priceRe.test(el.textContent) && el.textContent.length < 40 && !old(el));
  const seen = new Set();
  for (const leaf of leaves) {
    let card = leaf.parentElement;
    while (card && card !== document.body && !card.querySelector("a[href]")) card = card.parentElement;
    if (!card || card === document.body || card.textContent.length > 2000) continue;
    const links = [...card.querySelectorAll("a[href]")].filter((a) => new URL(a.href, location.href).host === location.host && !/#$|javascript:/.test(a.getAttribute("href")));
    if (!links.length) continue;
    const url = abs(links[0].getAttribute("href"));
    if (seen.has(url)) continue;
    seen.add(url);
    const name = [...card.querySelectorAll("h2, h3, h4, [class*=title i], [class*=name i]")].map((e) => e.textContent.trim()).find((t) => t.length > 5)
      ?? links.map((a) => a.textContent.trim()).sort((a, b) => b.length - a.length)[0];
    if (new URL(url).pathname === "/" || url === location.href) continue;
    out.push({ kind: card.tagName + "." + [...card.classList].sort().join("."), name: name?.replace(/\\s+/g, " ").slice(0, 200), brand: null, part_number: null, price: euros(leaf.textContent), url, text: card.textContent.replace(/\\s+/g, " ").slice(0, 600) });
  }
  // Product cards come in rows of the same kind; a lone block with a price
  // (a banner, "free shipping from ...") is no product.
  const count = {};
  for (const o of out) count[o.kind] = (count[o.kind] ?? 0) + 1;
  const repeated = out.filter((o) => count[o.kind] > 1);
  return { how: "cards", offers: (repeated.length ? repeated : out).filter((o) => o.price > 0).slice(0, 30) };
})()`;

export const CHALLENGE = `/just a moment|een moment geduld|attention required|access denied|client challenge|captcha/i.test(document.title) || !!document.querySelector('iframe[src*="challenges.cloudflare.com"], #challenge-form, [id*=captcha i]')`;

async function searchShop(browser, shop, number) {
  const page = await browser.newPage();
  try {
    await page.goto(shop.home, { settleMs: 2_000 });
    // A challenge in a real browser often passes by itself within seconds.
    for (let i = 0; i < 10 && (await page.evaluate(CHALLENGE)); i++) await new Promise((r) => setTimeout(r, 2_000));
    if (await page.evaluate(CHALLENGE)) throw Object.assign(new Error("the shop shows a bot check to this browser"), { refused: true });
    const start = await page.url();
    if (!(await page.evaluate(SEARCH(number)))) throw new Error("the page looks different than expected: no search box");
    await page.input({ type: "key", key: "Enter" });
    // The result is a new page, or the same page rewritten by its scripts.
    for (let i = 0; i < 20; i++) {
      await new Promise((r) => setTimeout(r, 750));
      if ((await page.url().catch(() => start)) !== start) break;
    }
    await new Promise((r) => setTimeout(r, 2_500));
    if (await page.evaluate(CHALLENGE)) throw Object.assign(new Error("the shop shows a bot check to this browser"), { refused: true });
    const { offers } = await page.evaluate(READ);
    const wanted = norm(number);
    return {
      total: offers.length,
      offers: offers.map((o) => ({
        shop: shop.shop, name: o.name ?? null, brand: o.brand ? String(o.brand) : null,
        part_number: o.part_number ? String(o.part_number) : (norm(o.text).includes(wanted) ? number : null),
        exact: norm(o.text).includes(wanted),
        price: Math.round(o.price * 100) / 100, pieces: null, stock: null, url: o.url,
      })),
    };
  } finally {
    await page.close();
  }
}

/** { shop, total, offers } or { shop, error } for every shop that is on. */
export async function searchBrowserShops(settings, number, only = () => true) {
  const on = BROWSER_SHOPS.filter((s) => settings.options?.[s.option] === true && only(s.id));
  if (!on.length) return [];
  let browser;
  const answers = [];
  try {
    for (const shop of on) {
      const key = `${shop.id} ${norm(number)}`;
      const hit = cache.get(key);
      if (hit && Date.now() - hit.at < CACHE_MS) { answers.push({ shop: shop.shop, ...JSON.parse(hit.json) }); continue; }
      const s = state.get(shop.id) ?? { restUntil: 0 };
      state.set(shop.id, s);
      if (Date.now() < s.restUntil) { answers.push({ shop: shop.shop, error: "the shop refused an earlier request; try again in 10 minutes", offers: [] }); continue; }
      try {
        browser ??= await connect(settings.options.browser);
        const result = await searchShop(browser, shop, number);
        cache.set(key, { at: Date.now(), json: JSON.stringify(result) });
        if (cache.size > 40) cache.delete(cache.keys().next().value);
        answers.push({ shop: shop.shop, ...result });
      } catch (err) {
        if (err.refused) s.restUntil = Date.now() + REST_MS;
        settings.log?.("debug", "A shop could not be read", { shop: shop.shop, err: String(err.message) });
        answers.push({ shop: shop.shop, error: err.message, offers: [] });
      }
    }
  } finally {
    browser?.close();
  }
  return answers;
}
