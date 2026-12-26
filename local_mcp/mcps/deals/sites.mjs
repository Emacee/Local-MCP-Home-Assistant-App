// One reader per site. Each throws when the page isn't what it expects, so a
// changed site never looks like "no deals".
import { getPage } from "./http.mjs";

const ENTITIES = { nbsp: " ", amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", euro: "€" };
export const text = (html) => String(html ?? "")
  .replace(/<!--.*?-->/gs, "")
  .replace(/<[^>]*>/g, " ")
  .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => (
    dec || hex ? String.fromCodePoint(Math.min(parseInt(dec ?? hex, dec ? 10 : 16), 0x10ffff)) : ENTITIES[name.toLowerCase()] ?? all))
  .replace(/\s+/g, " ").replace(/ ([,.)])/g, "$1").trim();
const pick = (html, re) => { const m = re.exec(html); return m ? text(m[1]) : null; };
const euros = (value) => {
  const m = /(\d[\d.]*),(\d{2})/.exec(value ?? "");
  return m ? Number(`${m[1].replace(/\./g, "")}.${m[2]}`) : null;
};
const changed = (site) => new Error(`the page of ${site} looks different than expected; the site may have changed`);

/* ---------------- Luier.nl ---------------- */

// The shops of this MCP that Luier.nl follows, by its own names.
export const LUIER_SHOPS = { kruidvat: "kruidvat", trekpleister: "trekpleister", albert_heijn: "albert-heijn" };
export const SIZES = ["0", "1", "2", "3", "4", "4plus", "5", "5plus", "6", "7", "8"];
export const KINDS = { diapers: "babyluier", pants: "luierbroekje" };
const LUIER = "https://luier.nl";

/** Luier.nl: diapers on offer at one shop, cheapest per diaper first (24 at most). */
export function luierNl(shop, { size, kind } = {}) {
  const query = new URLSearchParams({ winkel: LUIER_SHOPS[shop] });
  if (size) query.set("maat", size);
  if (kind) query.set("soort", KINDS[kind]);
  query.set("sort", "prijs-per-asc");
  const url = `${LUIER}/luiers/aanbiedingen?${query}`;
  return getPage(url, ({ html }) => {
    if (!html.includes('id="complete-list"')) throw changed("Luier.nl");
    const rows = html.split('<div class="price-row relative"').slice(1).map((row) => row.slice(0, row.indexOf("<!--teleport")));
    return rows.map((row) => {
      const link = /class="winkel-logo-link"/.test(row) ? /<a href="([^"]+)"[^>]*class="winkel-logo-link"/.exec(row)?.[1] : null;
      const product = /<a href="(\/[^"]+)" class="variant-name/.exec(row)?.[1];
      // Links through /r/ are counted redirects that robots.txt closes: give the
      // product page of Luier.nl instead.
      const page = product ? LUIER + product : null;
      return {
        source: "Luier.nl",
        shop: pick(row, /data-winkel="([^"]+)"/),
        brand: pick(row, /class="merk-label[^"]*"[^>]*>([^<]*)</),
        product: pick(row, /class="variant-name[^"]*"[^>]*>([^<]*)</),
        package: pick(row, /class="verpakking-info"[^>]*>(.*?)<\/p>/s),
        price: euros(pick(row, /class="price-current"[^>]*>([^<]*)</)),
        price_before: euros(pick(row, /class="price-original"[^>]*>([^<]*)</)),
        price_per_diaper: euros(pick(row, /class="price-per-volume-badge"[^>]*>([^<]*)</)),
        discount: pick(row, /class="discount-amount"[^>]*>([^<]*)</),
        url: link && link.startsWith("https://") ? link : page,
        luier_nl: page,
      };
    }).filter((o) => o.price > 0 && o.url);
  }, { cacheMs: 60 * 60_000, gapMs: 2_000 });
}

/* ---------------- Voordeelmuis ---------------- */

// The folder shops this MCP watches, as Voordeelmuis writes them.
export const FOLDER_SHOPS = { kruidvat: "Kruidvat", trekpleister: "Trekpleister", plus: "PLUS", lidl: "Lidl", albert_heijn: "Albert Heijn" };
const VDM = "https://www.voordeelmuis.nl";
export const VDM_GAP_MS = 10 * 60_000; // its robots.txt: Crawl-delay 600
const MONTHS = ["jan", "feb", "mrt", "apr", "mei", "jun", "jul", "aug", "sep", "okt", "nov", "dec"];

/** "24-27 dec", "29 dec-4 jan", "t/m 3 jan" → the last day, as YYYY-MM-DD. */
export function lastDay(period, now = new Date()) {
  const all = [...String(period ?? "").toLowerCase().matchAll(/(\d{1,2})\s*([a-z]{3})/g)];
  const last = all.at(-1);
  if (!last || !MONTHS.includes(last[2])) return null;
  const month = MONTHS.indexOf(last[2]);
  let year = now.getFullYear();
  if (month < now.getMonth() - 6) year += 1; // a folder of december that runs into january
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(last[1]).padStart(2, "0")}`;
}

/** Voordeelmuis: folder deals with a keyword, all shops. The price is only in the picture. */
export function voordeelmuis(keyword, { waitMs } = {}) {
  const url = `${VDM}/cgi-bin/v.cgi?a=q&q=${encodeURIComponent(keyword)}`;
  return getPage(url, ({ html }) => {
    if (!/class="current_query"|class="ab inner"/.test(html)) throw changed("Voordeelmuis");
    const blocks = html.split('<div class="ab inner">').slice(1);
    return blocks.map((block) => {
      const id = /id="ab_head_(\d+)"/.exec(block)?.[1];
      const period = pick(block, /class="ab period"[^>]*>([^<]*)</);
      return {
        source: "Voordeelmuis",
        shop: pick(block, /class="ab wk_name"><a[^>]*>([^<]*)</),
        product: pick(block, /class="ab head"[^>]*>([^<]*)</)?.replace(/ aanbieding$/i, ""),
        period,
        until: lastDay(period),
        keywords: [...block.matchAll(/class="ab tw(?:_hit)?"\s+href="[^"]*"[^>]*>([^<]*)</g)].map((m) => text(m[1])).slice(0, 25).join(" "),
        picture: id ? `${VDM}/img/jpg240/${Math.floor(Number(id) / 1000)}/${id}.jpg` : null,
        url: id ? `${VDM}/cgi-bin/v.cgi?a=d&d=${id}` : null,
      };
    }).filter((o) => o.shop && o.url);
  }, { cacheMs: 12 * 60 * 60_000, gapMs: VDM_GAP_MS, waitMs });
}
