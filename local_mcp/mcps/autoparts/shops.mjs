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
const pick = (html, re) => { const m = re.exec(html); return m ? text(m[1]) : null; };
const euros = (value) => (value ? Number(value.replace(/\./g, "").replace(",", ".")) : null);
/** "08.7165.11" and "08 7165-11" are the same number. */
export const norm = (value) => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const slug = (value) => String(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The pieces of a page that each start with a match of `re`. */
function pieces(html, re) {
  const found = [...html.matchAll(re)];
  return found.map((m, i) => ({ match: m, html: html.slice(m.index, found[i + 1]?.index ?? m.index + 20_000) }));
}
const changed = () => new Error("the page looks different than expected; the site may have changed");
const usable = (offers, found) => {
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

/* ---------------- tyres ---------------- */

export const SEASONS = ["summer", "winter", "all_season"];
const sizeText = (s) => `${s.width}/${s.ratio} R${s.rim}`;

/** Autobandenmarkt: the data the page itself keeps of every tyre in the list. */
export async function autobandenmarkt({ size, season, brand }) {
  const code = { summer: "So", winter: "Wi", all_season: "GAN" }[season];
  const search = (name) => getPage(
    `https://www.autobandenmarkt.nl/search?${new URLSearchParams({ season: code, width: size.width, profile: size.ratio, size: size.rim, sortCode: "price_asc", ...(name && { brand: name }) })}`,
    ({ html }) => {
      const total = /search_results:\s*"(\d+)"/.exec(html)?.[1];
      if (total === undefined) throw changed();
      // With no result the page shows other tyres instead. For a brand, the
      // shop's own spelling (it is case-sensitive) is in the filter.
      const select = /<select[^>]*name="brand"[\s\S]*?<\/select>/.exec(html)?.[0] ?? "";
      const spelling = name ? [...select.matchAll(/<option value="([^"]+)"/g)].map((m) => text(m[1])).find((b) => norm(b) === norm(name)) ?? null : null;
      if (total === "0") return { total: 0, offers: [], spelling };
      const data = /var impressions = (\[[\s\S]*?\]);/.exec(html)?.[1];
      if (!data) throw changed();
      const links = new Map([...html.matchAll(/href="(\/banden\/[^"]*\/([A-Z]-\d+))"/g)].map((m) => [m[2], m[1]]));
      const offers = JSON.parse(data).flatMap((i) => i.products ?? []).map((p) => ({
        shop: "Autobandenmarkt", brand: text(p.brand),
        model: text(norm(p.name).startsWith(norm(p.brand)) ? p.name.slice(p.brand.length) : p.name),
        size: text(p.variant), season,
        price: Number(p.price), stock: p.dimension62 === "In stock" ? "Op voorraad" : text(p.dimension62) || null,
        ean: p.ean || null, part_number: p.mpn || null,
        url: links.has(p.id) ? `https://www.autobandenmarkt.nl${links.get(p.id)}` : null,
      }));
      return { total: Number(total), offers: usable(offers, true), spelling };
    },
  );
  const result = await search(brand);
  return brand && !result.total && result.spelling && result.spelling !== brand ? search(result.spelling) : result;
}

/** Euromaster: the list its own page loads when you sort by price. */
export function euromaster({ size, season, brand }) {
  const type = { summer: "zomerband", winter: "winterband", all_season: "all-season-band" }[season];
  const criteria = [
    `MANUFACTURER__${brand ? slug(brand) : "all"}`, `TYPE_PNEU__${type}`,
    ...["runflat", "reinforced", "sealed", "silent", "threepmsf", "electric"].map((s) => `SPECIFIC__${s}__all`),
    "FUEL_ECONOMY__all", "WET_ADHESION__all", "NOISE__all",
  ].map((c) => `${c};`).join("");
  const dims = { width: size.width, ratio: size.ratio, diameter: size.rim, speed: "tous", load: "tous" };
  const query = new URLSearchParams({
    ...dims, allResults: "false", critere: criteria, sort: "PRICE_INCREASING", nbResult: "21", pagination: "true",
    moreResult: "false", filterUse: "true", encartSelection: "", tyreSelector: `&${new URLSearchParams(dims)}`, pageIndex: "0", sessionMode: "",
  });
  return getPage(`https://www.euromaster.nl/findTyresAjax?${query}`, ({ status, html }) => {
    if (status === 404) return { total: 0, offers: [] };
    const tiles = pieces(html, /<a href="(https:\/\/www\.euromaster\.nl\/banden\/[^"?]+)[^"]*"\s+class="gtm-product-click"/g);
    const total = /(\d+) banden gevonden/.exec(html)?.[1] ?? / van (\d+) banden/.exec(html)?.[1];
    if (!tiles.length) {
      if (total === "0" || (total === undefined && html.includes("resultListLoader"))) return { total: 0, offers: [] };
      throw changed();
    }
    const offers = tiles.map(({ match, html: tile }) => {
      const names = [...(/tyre-product-title[^>]*>([\s\S]*?)<\/div>/.exec(tile)?.[1] ?? "").matchAll(/<span>([^<]*)</g)].map((m) => text(m[1]));
      return {
        shop: "Euromaster", brand: names[0] ?? null, model: names[1] ?? null,
        size: pick(tile, /tyre-product-dim[^>]*>([\s\S]*?)<\/div>/)?.replace(/ (\d{2,3}(?:\/\d{2,3})?) ([A-Z])\b/, " $1$2") ?? null,
        season,
        // Not the price in the page's product data: that one leaves out the
        // disposal fee which the customer does pay.
        price: euros(/class="product-price [^>]*>\s*€\s*([\d.]*\d,\d\d)/.exec(tile)?.[1]),
        stock: /schema\.org\/InStock/.test(tile) ? "Op voorraad" : null,
        fitting_price: euros(/Montagetarief[^€]*€\s*([\d.]*\d,\d\d)/.exec(tile)?.[1]),
        ean: /"gtin":\s*"(\d+)"/.exec(tile)?.[1] ?? null,
        url: match[1],
      };
    });
    const seen = new Set();
    return { total: Number(total) || offers.length, offers: usable(offers, true).filter((o) => !seen.has(o.url) && seen.add(o.url)) };
  });
}

/** BandenConcurrent: the seven cheapest; with a brand through its search. */
export function bandenconcurrent({ size, season, brand, model }) {
  const icon = { sun: "summer", snowflake: "winter", "sun-cloud": "all_season" };
  const folder = { summer: "zomerbanden", winter: "winterbanden", all_season: "allseason-banden" }[season];
  const sort = "sort_ascending=true&sort=price";
  const address = brand || model
    ? `search/?q=${encodeURIComponent([brand, model, sizeText(size)].filter(Boolean).join(" "))}&${sort}`
    : `${folder}/${size.width}-${size.ratio}-R${size.rim}/?${sort}`;
  return getPage(`https://www.bandenconcurrent.nl/${address}`, ({ status, html }) => {
    if (status === 404) return { total: 0, offers: [] };
    const tiles = pieces(html, /<a [^>]*href="(https:\/\/www\.bandenconcurrent\.nl\/bandenmerken\/([a-z0-9-]+)\/[a-z0-9-]+\/\d+-\d+-\d+[^"/]*\/[a-z0-9]+\/)"[^>]*>([^<]+)<\/a>/g);
    const total = Number(/Weergave \d+ van (\d+)/.exec(html)?.[1] ?? 0);
    if (!tiles.length) {
      if (total) throw changed();
      return { total: 0, offers: [], unsure: true };
    }
    const offers = tiles.map(({ match, html: tile }) => {
      const name = text(match[3]);
      const words = match[2].split("-").length;
      return {
        shop: "BandenConcurrent", brand: name.split(/[ -]/).slice(0, words).join(" "), model: name.split(/[ -]/).slice(words).join(" "),
        size: pick(tile, />(\d{3}\/\d{2} Z?R\d{2}[^<]*)</),
        season: icon[/sprite[^"#]*#(sun-cloud|sun|snowflake)"/.exec(tile)?.[1]] ?? null,
        price: euros(/€\s*([\d.]*\d,\d\d)<\/span>/.exec(tile)?.[1]),
        stock: pick(tile, />(Op voorraad|Nog \d+ stuks?|Niet op voorraad)</),
        ean: null, url: match[1],
      };
    });
    return { total, offers: usable(offers, true) };
  });
}
