// One reader per shop. Each returns { total, offers } and throws when the page
// isn't what it expects, so a changed site never looks like "nothing found".
import { getPage } from "./http.mjs";

/* ---------------- text helpers ---------------- */

const ENTITIES = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", euro: "€" };
export const text = (html) => String(html ?? "")
  .replace(/<[^>]*>/g, " ")
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (
    dec || hex ? String.fromCodePoint(Math.min(parseInt(dec ?? hex, dec ? 10 : 16), 0x10ffff)) : ENTITIES[name.toLowerCase()] ?? all))
  .replace(/\s+/g, " ").trim();
export const pick = (html, re) => { const m = re.exec(html); return m ? text(m[1]) : null; };
export const euros = (value) => (value ? Number(value.replace(/\./g, "").replace(",", ".")) : null);
/** "08.7165.11" and "08 7165-11" are the same number. */
export const norm = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const slug = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The pieces of a page that each start with a match of `re`. */
export function pieces(html, re) {
  const found = [...html.matchAll(re)];
  return found.map((m, i) => ({ match: m, html: html.slice(m.index, found[i + 1]?.index ?? m.index + 20_000) }));
}
export const changed = () => new Error("the page looks different than expected; the site may have changed");
export const usable = (offers, found) => {
  const good = offers.filter((o) => o.price > 0 && o.url);
  if (found && !good.length) throw changed();
  return good;
};

/* ---------------- parts ---------------- */

/** Motointegrator: searches part numbers of makers and OE numbers. */
export const motointegrator = (number) => getPage(`https://www.motointegrator.nl/producten/?phrase=${encodeURIComponent(number)}`, ({ html }) => {
  const items = pieces(html, /<div class="gtm-item"/g);
  if (!items.length) {
    if (/geen resultaten gevonden/i.test(html)) return { total: 0, offers: [] };
    throw changed();
  }
  const offers = items.map(({ html: item }) => {
    const name = pick(item, /class="prod-info-label[^>]*>([^<]*)</);
    const path = /href="(\/producten\/\d+-[^"#]*)/.exec(item)?.[1];
    return {
      shop: "Motointegrator", name,
      brand: pick(item, /Fabrikant:[\s\S]*?<strong>([^<]*)</),
      part_number: pick(item, /Fabrikant nr\.:[\s\S]*?<strong>([^<]*)</),
      price: euros(/class="heading-xl[^>]*>\s*([\d.]*\d,\d\d)/.exec(item)?.[1]),
      pieces: Number(/(\d+) Stuks?\b/i.exec(name ?? "")?.[1]) || null,
      stock: pick(item, /class="availability-label"[^>]*>([^<]*)</),
      delivery: pick(item, /alt="Delivery icon"[^>]*>\s*<div\s*>\s*<span>([^<]*)</),
      url: path && `https://www.motointegrator.nl${path}`,
    };
  });
  return { total: Number(/\((\d+) producten\)/.exec(html)?.[1]) || items.length, offers: usable(offers, true) };
});

/**
 * MijnAutoOnderdelen: opens the product page of a brand and part number. The
 * shop's search page is closed to robots (robots.txt), product pages are not.
 * The address needs no exact ending: the shop redirects to the right one.
 */
export const mijnautoonderdelen = (brand, number) => getPage(
  `https://mijnautoonderdelen.nl/auto-onderdelen/${slug(brand)}-${norm(number).toLowerCase()}-x.htm`,
  ({ status, url, html }) => {
    // An unknown number lands on a category page.
    if (status === 404 || !/\/auto-onderdelen\/[^/]+\.htm$/.test(new URL(url).pathname)) return { total: 0, offers: [] };
    const product = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)]
      .flatMap((m) => { try { return [JSON.parse(m[1])].flat(); } catch { return []; } })
      .find((o) => o?.["@type"] === "Product");
    if (!product?.offers) throw changed();
    if (norm(product.sku) !== norm(number)) return { total: 0, offers: [] };
    const oem = html.indexOf('id="pdp_oems"');
    const offers = [{
      shop: "MijnAutoOnderdelen", name: text(product.name), brand: text(product.brand?.name),
      // The name ends in the number as the maker writes it.
      part_number: number,
      price: Math.round(Number(product.offers.price) * 100) / 100,
      pieces: null,
      stock: /InStock/.test(product.offers.availability) ? "Op voorraad" : "Niet op voorraad",
      ean: /itemprop="gtin13" content="(\d{8,14})"/.exec(html)?.[1] ?? null,
      oem_numbers: oem < 0 ? [] : [...new Set([...html.slice(oem).matchAll(/\/results\/\?search\[\]=[^>]*>([^<]{3,30})</g)].map((m) => text(m[1])))].slice(0, 30),
      url,
    }];
    return { total: 1, offers: usable(offers, true) };
  },
);
