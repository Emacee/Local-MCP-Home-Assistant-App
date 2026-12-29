// One reader per shop. Each returns { total, products } and throws when the
// page isn't what it expects, so a changed site never looks like "nothing
// found". The robots.txt of every one of these shops closes search to bots:
// each is asked only when its option is on.
import { getPage } from "../autoparts/http.mjs";
import { changed, text } from "../autoparts/shops.mjs";

const AVAILABILITY = {
  InStock: "op voorraad", OutOfStock: "niet op voorraad", PreOrder: "te bestellen", BackOrder: "nabesteld",
  LimitedAvailability: "beperkt op voorraad", Discontinued: "uit het assortiment", InStoreOnly: "alleen in de winkel", OnlineOnly: "alleen online",
};

/** The JSON-LD blocks of a page, parsed; broken ones are left out. */
function jsonLd(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try { out.push(JSON.parse(m[1])); } catch { /* not ours to fix */ }
  }
  return out;
}

/** Toolstation: its search page lists the results as schema.org data. */
export const toolstation = (query) => getPage(`https://www.toolstation.nl/search?q=${encodeURIComponent(query)}`, ({ html }) => {
  const graph = jsonLd(html).flatMap((d) => d["@graph"] ?? [d]);
  const list = graph.find((g) => [].concat(g["@type"]).includes("ItemList"));
  if (!list) {
    if (/Zoekresultaten voor/i.test(html) && /geen resultaten|0 resultaten|niets gevonden/i.test(text(html))) return { total: 0, products: [] };
    if (/Zoekresultaten voor/i.test(html)) return { total: 0, products: [] };
    throw changed();
  }
  const products = (list.itemListElement ?? []).map((e) => e.item ?? e).filter((p) => p?.name).map((p) => {
    const offer = [].concat(p.offers ?? [])[0] ?? {};
    const url = String(p.url ?? "").replace(/^http:/, "https:");
    return {
      shop: "Toolstation", name: p.name, brand: p.brand?.name ?? null,
      code: /\/p(\d+)(?:[/?#]|$)/.exec(url)?.[1] ?? null,
      price: Number(offer.price) || null,
      availability: AVAILABILITY[String(offer.availability ?? "").split("/").pop()] ?? null,
      availability_where: "online",
      delivery: offer.shippingDetails?.shippingRate?.value === 0 ? "gratis bezorgd" : null,
      rating: p.aggregateRating ? { score: p.aggregateRating.ratingValue, reviews: p.aggregateRating.reviewCount } : null,
      url,
    };
  });
  return { total: products.length, products };
});

/**
 * Elektramat: product cards of its search page. A query that names a
 * category leads to that category, which is said in `category`.
 */
export const elektramat = (query) => getPage(`https://www.elektramat.nl/catalogsearch/result/?q=${encodeURIComponent(query)}`, ({ url, html }) => {
  const cards = html.split('class="item product product-item').slice(1);
  const category = /\/catalogsearch\//.test(url) ? null : url;
  if (!cards.length) {
    if (/catalogsearch|zoekresultaten/i.test(url + html.slice(0, 5000))) return { total: 0, products: [], category };
    throw changed();
  }
  const products = cards.map((card) => {
    card = card.slice(0, 30_000);
    const name = text(/data-title="([^"]*)"/.exec(card)?.[1]);
    const incl = /data-price-amount="([\d.]+)"[^>]*data-price-type="finalPrice"/.exec(card)?.[1];
    const excl = /data-price-amount="([\d.]+)"[^>]*data-price-type="basePrice"/.exec(card)?.[1];
    const delivery = text(/Levertijd[\s\S]{0,120}?<strong[^>]*>([\s\S]*?)<\/strong>/.exec(card)?.[1]) || null;
    const out = /niet (meer )?leverbaar|uitverkocht|niet op voorraad/i.test(text(card));
    return {
      shop: "Elektramat", name: name || null, brand: null,
      code: /data-sku="([^"]+)"/.exec(card)?.[1] ?? null,
      price: incl ? Math.round(Number(incl) * 100) / 100 : null,
      price_excl_vat: excl ? Number(excl) : null,
      availability: out ? "niet leverbaar" : delivery ? "leverbaar" : null,
      availability_where: "online",
      delivery: delivery ? `levertijd ${delivery}` : null,
      rating: null,
      url: /href="(https:\/\/www\.elektramat\.nl\/[^"]+)"/.exec(card)?.[1] ?? null,
    };
  }).filter((p) => p.name && p.url);
  if (!products.length) throw changed();
  const total = Number(/(\d+)\s+(?:producten|resultaten|artikelen)/.exec(text(html.slice(0, 600_000)))?.[1]) || products.length;
  return { total: Math.max(total, products.length), products, category };
});

