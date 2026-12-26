// The tools, in the form core/local.mjs expects.
import fs from "node:fs";
import path from "node:path";
import { cached, nextAllowed } from "./http.mjs";
import { prices, search } from "./prices.mjs";
import {
  FAVOURITES, KINDS, SHOPS, SIZES, VDM_GAP_MS, luierNl, luieraanbieding, shopKey, voordeelmuis,
} from "./sites.mjs";

export const version = "1.1.0";
export const instructions = `Deals and prices of Dutch drugstores and supermarkets, read from Voordeelmuis, Luier.nl, Luieraanbieding.nl and Checkjebon.
- diaper_deals: diapers on offer, by price per diaper, with this week's folder deals.
- folder_deals: this week's folder deals by keyword (price only in the picture).
- compare_prices and cheapest_basket: regular shelf prices of supermarkets (not deals), to compare products or a whole list.
Without shops the five favourite shops are used: Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn.
Always give the link of a deal and name its source (the field source), as these sites ask. \`new\` marks a deal that no earlier call returned.`;

const KEYS = Object.keys(SHOPS);
const count = (value, standard, max = 30) => Math.min(max, Math.max(1, Math.trunc(Number(value)) || standard));
const shopsArg = (which) => ({ type: "array", items: { type: "string", enum: which }, description: "Leave out for Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn" });
const PRICE_SHOPS = KEYS.filter((k) => SHOPS[k][2]);
const onlyNew = { type: "boolean", default: false, description: "Only deals that no earlier call returned" };

export const tools = [
  {
    name: "diaper_deals",
    title: "Diapers on offer",
    description: "Diapers and diaper pants on offer. `offers` have a price per diaper, cheapest first: Luier.nl (Kruidvat, Trekpleister, Albert Heijn) and Luieraanbieding.nl (PLUS and, with include_webshops, Bol, Plein and other web shops). `folder_deals` are this week's folder deals with diapers from Voordeelmuis, of every shop, with the period; their price is only in the picture.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        shops: shopsArg(KEYS),
        size: { type: "string", enum: SIZES, description: "Diaper size; folder deals are not filtered on it" },
        kind: { type: "string", enum: Object.keys(KINDS), description: "diapers or pants" },
        include_webshops: { type: "boolean", default: false, description: "Also offers of web shops such as Bol and Plein" },
        max_offers: { type: "integer", minimum: 1, maximum: 40, default: 15 },
        only_new: onlyNew,
      },
    },
  },
  {
    name: "folder_deals",
    title: "Search the folders",
    description: "This week's folder deals with a keyword (for example pampers, wasmiddel, koffie) from Voordeelmuis: product, shop, period and a link; the price is only in the picture. Voordeelmuis asks for 10 minutes between requests: a keyword asked in the last 12 hours comes from memory, a new one may have to wait.",
    inputSchema: {
      type: "object", required: ["keyword"], additionalProperties: false,
      properties: {
        keyword: { type: "string", minLength: 2, maxLength: 40, description: "A product or brand; one or two words work best" },
        shops: shopsArg(KEYS),
        only_new: onlyNew,
      },
    },
  },
  {
    name: "compare_prices",
    title: "Compare shelf prices",
    description: "Regular shelf prices of a product at Dutch supermarkets (Checkjebon.nl, renewed daily), cheapest first per store. These are not deals. Every word must start a word of the product name, so start general (halfvolle melk, pindakaas). `best` is the cheapest of the closest names; `products` are all matches, cheapest first.",
    inputSchema: {
      type: "object", required: ["product"], additionalProperties: false,
      properties: {
        product: { type: "string", minLength: 2, maxLength: 60 },
        shops: { ...shopsArg(PRICE_SHOPS), description: "Leave out for Albert Heijn, PLUS, Lidl and Jumbo" },
        max_per_shop: { type: "integer", minimum: 1, maximum: 20, default: 5 },
      },
    },
  },
  {
    name: "cheapest_basket",
    title: "Cheapest shop for a list",
    description: "For a shopping list, per supermarket the cheapest of the closest matching products for each item and the total per supermarket (Checkjebon.nl shelf prices, not deals). A store that misses an item says which. Check the chosen products: the cheapest match can be a different size.",
    inputSchema: {
      type: "object", required: ["items"], additionalProperties: false,
      properties: {
        items: { type: "array", minItems: 1, maxItems: 40, items: { type: "string", minLength: 2, maxLength: 60 } },
        shops: { ...shopsArg(PRICE_SHOPS), description: "Leave out for Albert Heijn, PLUS, Lidl and Jumbo" },
      },
    },
  },
];

/* ---------------- what was seen before ---------------- */

const SEEN_DAYS = 45;
let seen = null;
const seenFile = () => (process.env.HOME && process.env.HOME !== "/nonexistent" ? path.join(process.env.HOME, "seen.json") : null);
function markNew(offers) {
  if (!seen) {
    try { seen = new Map(Object.entries(JSON.parse(fs.readFileSync(seenFile(), "utf8")))); } catch { seen = new Map(); }
  }
  const now = Date.now();
  for (const [key, at] of seen) if (now - at > SEEN_DAYS * 86_400_000) seen.delete(key);
  for (const offer of offers) {
    const key = `${offer.url} ${offer.price ?? offer.period ?? ""}`;
    offer.new = !seen.has(key);
    if (offer.new) seen.set(key, now);
  }
  const file = seenFile();
  if (file) try { fs.writeFileSync(file, JSON.stringify(Object.fromEntries(seen))); } catch { /* only a help */ }
  return offers;
}

/* ---------------- the tools ---------------- */

const ask = async (promise) => { try { return await promise; } catch (err) { return { error: err.message }; } };
const minutes = (ms) => Math.max(1, Math.ceil(ms / 60_000));
const report = (site, answer, extra = {}) => (answer.error ? { site, ...extra, error: answer.error } : { site, ...extra, read_at: new Date(answer.at).toISOString(), found: answer.result.length });

function chosen(list, allowed = KEYS, standard = FAVOURITES) {
  const shops = list?.length ? [...new Set(list)] : standard;
  if (!shops.every((s) => allowed.includes(s))) throw new Error(`shops must be from ${allowed.join(", ")}`);
  return shops;
}
const inShops = (shops) => (o) => shops.includes(shopKey(o.shop));
const byPerDiaper = (a, b) => (a.price_per_diaper ?? 99) - (b.price_per_diaper ?? 99);

/** Folder deals of Voordeelmuis with a keyword, for these shops. */
async function folders(keyword, shops) {
  const vdm = await ask(voordeelmuis(keyword, { waitMs: 0 }));
  return { offers: (vdm.result ?? []).filter(inShops(shops)), sites: [report("Voordeelmuis", vdm, { keyword })] };
}

async function diaperDeals(args) {
  const shops = chosen(args.shops);
  if (args.size !== undefined && !SIZES.includes(String(args.size))) throw new Error(`size must be one of ${SIZES.join(", ")}`);
  if (args.kind !== undefined && !Object.hasOwn(KINDS, args.kind)) throw new Error("kind must be diapers or pants");
  const size = args.size === undefined ? undefined : String(args.size);
  const luier = shops.filter((s) => SHOPS[s][1]);
  const [answers, la, folder] = await Promise.all([
    Promise.all(luier.map(async (shop) => ({ shop, ...(await ask(luierNl(shop, { size, kind: args.kind }))) }))),
    ask(luieraanbieding({ size, kind: args.kind })),
    folders("luiers", shops),
  ]);
  const webshops = args.include_webshops === true;
  const laOffers = (la.result ?? []).filter((o) => (webshops ? !shopKey(o.shop) || shops.includes(shopKey(o.shop)) : shops.includes(shopKey(o.shop))));
  let offers = [...answers.flatMap((a) => a.result ?? []), ...laOffers].sort(byPerDiaper).slice(0, count(args.max_offers, 15, 40));
  let folderDeals = folder.offers;
  markNew([...offers, ...folderDeals]);
  if (args.only_new === true) { offers = offers.filter((o) => o.new); folderDeals = folderDeals.filter((o) => o.new); }
  const uncovered = shops.filter((s) => !SHOPS[s][1] && s !== "plus").map((s) => SHOPS[s][0]);
  return {
    offers,
    folder_deals: folderDeals,
    sites: [...answers.map((a) => report("Luier.nl", a, { shop: a.shop })), report("Luieraanbieding.nl", la), ...folder.sites],
    note: `A price is for the whole offer (often more packs); compare by price_per_diaper.${uncovered.length ? ` No site gives a price per diaper for ${uncovered.join(" and ")}: see the folder deals.` : ""} Folder deals are not filtered on size. A Voordeelmuis deal has its price in its picture.`,
  };
}

async function folderDeals(args) {
  const keyword = String(args.keyword ?? "").trim().toLowerCase().slice(0, 40);
  if (keyword.replace(/[^a-z0-9]/g, "").length < 2) throw new Error("keyword is too short");
  const { offers, sites } = await folders(keyword, chosen(args.shops));
  markNew(offers);
  return { offers: args.only_new === true ? offers.filter((o) => o.new) : offers, sites, note: "A Voordeelmuis deal has its price in its picture or on its page." };
}

const priceShops = (list) => chosen(list, PRICE_SHOPS, ["albert_heijn", "plus", "lidl", "jumbo"]).map((s) => SHOPS[s][2]);
const checkjebon = (data) => ({ site: "Checkjebon.nl", prices_of: new Date(data.at).toISOString() });

async function comparePrices(args) {
  const product = String(args.product ?? "").trim().slice(0, 60);
  const codes = priceShops(args.shops);
  const data = await prices();
  const stores = search(data, product, codes, count(args.max_per_shop, 5, 20));
  return { product, stores, sites: [checkjebon(data)], note: "Shelf prices without deals. size says how much the price is for." };
}

async function cheapestBasket(args) {
  const items = [...new Set((args.items ?? []).map((i) => String(i).trim().slice(0, 60)).filter(Boolean))].slice(0, 40);
  if (!items.length) throw new Error("items is empty");
  const codes = priceShops(args.shops);
  const data = await prices();
  const perItem = items.map((item) => ({ item, stores: search(data, item, codes, 1) }));
  const stores = codes.map((code, i) => {
    const picked = perItem.map(({ item, stores: found }) => ({ item, product: found[i].best }));
    const total = picked.reduce((sum, p) => sum + (p.product?.price ?? 0), 0);
    return { shop: perItem[0].stores[i].shop, store: perItem[0].stores[i].store, total: Math.round(total * 100) / 100, missing: picked.filter((p) => !p.product).map((p) => p.item), items: picked };
  }).sort((a, b) => a.missing.length - b.missing.length || a.total - b.total);
  return { stores, sites: [checkjebon(data)], note: "Sorted by fewest missing items, then total. Totals are shelf prices without deals; check that each product is the one you want." };
}

const RUN = { diaper_deals: diaperDeals, folder_deals: folderDeals, compare_prices: comparePrices, cheapest_basket: cheapestBasket };
export async function call(name, args) {
  if (!Object.hasOwn(RUN, name)) throw new Error(`Unknown tool: ${name}`);
  const result = await RUN[name](args);
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
}

/** For the button on the status page: one real question to each site. */
export async function testSites() {
  const [luier, la, cjb] = await Promise.all([ask(luierNl("kruidvat")), ask(luieraanbieding({ size: "4" })), ask(prices())]);
  const works = (a, what) => a.error ?? `werkt (${a.result.length} ${what})`;
  const parts = [`Luier.nl: ${works(luier, "bij Kruidvat")}`, `Luieraanbieding.nl: ${works(la, "in maat 4")}`,
    `Checkjebon: ${cjb.error ?? `werkt (${cjb.lines.length} producten)`}`];
  const url = "https://www.voordeelmuis.nl/cgi-bin/v.cgi?a=q&q=luiers";
  const wait = nextAllowed(url, VDM_GAP_MS) - Date.now();
  if (wait > 0 && !cached(url, 12 * 60 * 60_000)) parts.push(`Voordeelmuis: wacht nog ${minutes(wait)} min (vraagt 10 minuten tussen verzoeken)`);
  else parts.push(`Voordeelmuis: ${works(await ask(voordeelmuis("luiers", { waitMs: 0 })), "folderaanbiedingen met luiers")}`);
  return parts.join("; ");
}
