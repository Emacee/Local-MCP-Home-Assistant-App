// The two shops. Neither has a search the robots.txt allows bots (Solar
// Outlet has, but it matches loosely), so each MCP keeps a list of the shop's
// products and searches it itself:
// - Solar Outlet (solaroutlet.de, a Shopify shop; solaroutlet.nl leads there):
//   /products.json gives every product with its prices and availability.
// - Uwsolarinstallatie Shop (PrestaShop): its sitemap lists every product
//   page; a product page's JSON-LD gives the price and availability. Its
//   robots.txt closes the search page, not the sitemap or the product pages.
import { getPage } from "../autoparts/http.mjs";

const SO = "https://solaroutlet.de";
const UW = "https://uwsolarinstallatieshop.nl";

const decode = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const money = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; };

/** One page of Solar Outlet's catalogue → [{ name, brand, type, url, available, prices }]. */
export async function solaroutletPage(page) {
  return getPage(`${SO}/products.json?limit=250&page=${page}`, ({ status, html }) => {
    if (status === 404) return [];
    let data;
    try { data = JSON.parse(html); } catch { throw new Error("Solar Outlet sent no product list"); }
    return (data.products ?? []).map((p) => {
      const variants = (p.variants ?? []).map((v) => ({ variant: v.title === "Default Title" ? null : v.title, price: money(v.price), was: money(v.compare_at_price), available: v.available === true, sku: v.sku || null }));
      return {
        name: String(p.title ?? "").slice(0, 200), brand: p.vendor || null, type: p.product_type || null,
        url: `${SO}/products/${encodeURIComponent(p.handle)}`, available: variants.some((v) => v.available),
        variants: variants.filter((v) => v.price),
      };
    }).filter((p) => p.name && p.variants.length);
  });
}

/** Every product page in Uwsolarinstallatie Shop's sitemap → [{ url, category, words }]. */
export async function uwsolarSitemap() {
  return getPage(`${UW}/1_nl_0_sitemap.xml`, ({ html }) => [...html.matchAll(/<loc><!\[CDATA\[(https:\/\/uwsolarinstallatieshop\.nl\/([a-z0-9-]+)\/\d+-([a-z0-9-]+)\.html)\]\]><\/loc>/g)]
    // /c/, /content/ and /merk/ are category and information pages.
    .filter(([, , category]) => !["c", "content", "merk"].includes(category))
    .map(([, url, category, slug]) => ({ url, category: category.replace(/-/g, " "), words: slug.replace(/-/g, " ") })));
}

/** A product page of Uwsolarinstallatie Shop → { name, brand, price, available, sku, ean }. */
export async function uwsolarProduct(url) {
  if (!url.startsWith(`${UW}/`)) throw new Error("not a page of Uwsolarinstallatie Shop");
  return getPage(url, ({ status, html }) => {
    if (status === 404) return null;
    for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([^]*?)<\/script>/g)) {
      let d;
      try { d = JSON.parse(json); } catch { continue; }
      if (d?.["@type"] !== "Product") continue;
      const offer = Array.isArray(d.offers) ? d.offers[0] : d.offers ?? {};
      // The product data has the price without VAT; the page shows both.
      const text = html.replace(/<(script|style)[^>]*>[^]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|\u00a0/g, " ").replace(/\s+/g, " ");
      // Inverters and panels show only a price without VAT ("Exclusief belasting").
      const both = /€ ?([\d.]+,\d{2}) excl\. btw € ?([\d.]+,\d{2}) incl\. btw/.exec(text);
      const euro = (s) => money(s.replace(/\./g, "").replace(",", "."));
      const delivery = /(Geleverd binnen [^.]{3,60}|Levertijd:? [^.]{3,60})\./.exec(text);
      return {
        name: decode(d.name).slice(0, 200), brand: d.brand?.name ?? null, category: d.category ?? null,
        price: both ? euro(both[2]) : money(offer.price), price_excl_vat: both ? euro(both[1]) : money(offer.price), with_vat: Boolean(both),
        available: /InStock|LimitedAvailability|PreOrder/.test(offer.availability ?? ""),
        delivery: delivery ? delivery[1].trim() : null, sku: d.sku ?? null, ean: d.gtin13 ?? null,
      };
    }
    throw new Error("the product page has no product data");
  });
}

// Stralend Groen (WooCommerce, about 8000 products): too many to keep a list,
// so it is asked through WooCommerce's public Store API, which its robots.txt
// leaves open (it closes only the search page, /?s=, and the cart).
const SG = "https://www.stralendgroen.nl";
const entities = (s) => decode(s).replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/<[^>]+>/g, "");

/** Products of Stralend Groen for a query → { found, products: [{ name, url, price, was, available, stock, categories, sku }] }. */
export async function stralendgroen(query, perPage = 30) {
  const url = `${SG}/wp-json/wc/store/v1/products?search=${encodeURIComponent(query)}&per_page=${perPage}`;
  return getPage(url, ({ status, html }) => {
    if (status === 404) throw new Error("Stralend Groen's product list is not there");
    let list;
    try { list = JSON.parse(html); } catch { throw new Error("Stralend Groen sent no product list"); }
    if (!Array.isArray(list)) throw new Error("Stralend Groen sent no product list");
    const cents = (v, unit) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) / 10 ** unit : null; };
    return {
      found: list.length,
      products: list.map((p) => {
        const unit = Number(p.prices?.currency_minor_unit ?? 2);
        const price = cents(p.prices?.price, unit);
        const regular = cents(p.prices?.regular_price, unit);
        return {
          name: entities(p.name).slice(0, 200), url: String(p.permalink ?? ""), price, was: regular && price && regular > price ? regular : null,
          available: p.is_in_stock === true, stock: entities(p.stock_availability?.text ?? "").slice(0, 80) || null,
          categories: (p.categories ?? []).map((c) => entities(c.name)).slice(0, 5), sku: p.sku || null,
        };
      }).filter((p) => p.name && p.price && p.url.startsWith(`${SG}/`)),
    };
  });
}
