// The tools, in the form core/local.mjs expects.
import fs from "node:fs";
import path from "node:path";
import { nextAllowed, cached } from "./http.mjs";
import { FOLDER_SHOPS, KINDS, LUIER_SHOPS, SIZES, VDM_GAP_MS, luierNl, voordeelmuis } from "./sites.mjs";

export const version = "1.0.0";
export const instructions = `Deals of Dutch drugstores and supermarkets (Kruidvat, Trekpleister, PLUS, Lidl, Albert Heijn), read from Luier.nl and Voordeelmuis.
diaper_deals gives diapers on offer: prices per diaper from Luier.nl (Kruidvat, Trekpleister, Albert Heijn) and this week's folder deals from Voordeelmuis (all five shops; there the price is only in the picture, so open the link or picture for it).
folder_deals searches the folders by keyword. Voordeelmuis asks for 10 minutes between requests, so search with one good word and use what was found before.
\`new\` marks a deal that no earlier call returned. Always give the link of a deal.`;

const SHOPS = Object.keys(FOLDER_SHOPS);
const norm = (value) => String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const shopOf = (name) => SHOPS.find((key) => norm(FOLDER_SHOPS[key]) === norm(name));
const count = (value, standard) => Math.min(30, Math.max(1, Math.trunc(Number(value)) || standard));
const shopsArg = { type: "array", items: { type: "string", enum: SHOPS }, description: "Leave out for all five" };

export const tools = [
  {
    name: "diaper_deals",
    title: "Diapers on offer",
    description: "Diapers and diaper pants on offer at Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn. `offers` are from Luier.nl with the price per diaper, cheapest per diaper first (Kruidvat, Trekpleister and Albert Heijn). `folder_deals` are this week's folder deals from Voordeelmuis, of every shop, with the period; their price is only in the picture.",
    inputSchema: {
      type: "object", additionalProperties: false,
      properties: {
        shops: shopsArg,
        size: { type: "string", enum: SIZES, description: "Diaper size. Only Luier.nl can filter on it" },
        kind: { type: "string", enum: Object.keys(KINDS), description: "diapers or pants. Only Luier.nl can filter on it" },
        max_per_shop: { type: "integer", minimum: 1, maximum: 24, default: 10, description: "How many offers of Luier.nl per shop" },
        only_new: { type: "boolean", default: false, description: "Only deals that no earlier call returned" },
      },
    },
  },
  {
    name: "folder_deals",
    title: "Search the folders",
    description: "Searches this week's folders of Kruidvat, Trekpleister, PLUS, Lidl and Albert Heijn on Voordeelmuis by one keyword (for example pampers, wasmiddel, koffie). Gives product, shop, period and a link; the price is only in the picture. Voordeelmuis asks for 10 minutes between requests: a keyword asked in the last 12 hours comes from memory, a new one may have to wait.",
    inputSchema: {
      type: "object", required: ["keyword"], additionalProperties: false,
      properties: {
        keyword: { type: "string", minLength: 2, maxLength: 40, description: "One word works best" },
        shops: shopsArg,
        only_new: { type: "boolean", default: false, description: "Only deals that no earlier call returned" },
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

async function folder(keyword, shops) {
  const answer = await ask(voordeelmuis(keyword, { waitMs: 0 }));
  if (answer.error) return { offers: [], report: { site: "Voordeelmuis", error: answer.error } };
  const offers = answer.result.filter((o) => shops.includes(shopOf(o.shop)));
  return { offers, report: { site: "Voordeelmuis", keyword, read_at: new Date(answer.at).toISOString(), found: answer.result.length, at_these_shops: offers.length } };
}

function chosen(list) {
  const shops = list?.length ? [...new Set(list)] : SHOPS;
  if (!shops.every((s) => SHOPS.includes(s))) throw new Error(`shops must be from ${SHOPS.join(", ")}`);
  return shops;
}

async function diaperDeals(args) {
  const shops = chosen(args.shops);
  if (args.size !== undefined && !SIZES.includes(String(args.size))) throw new Error(`size must be one of ${SIZES.join(", ")}`);
  if (args.kind !== undefined && !Object.hasOwn(KINDS, args.kind)) throw new Error("kind must be diapers or pants");
  const luier = shops.filter((s) => Object.hasOwn(LUIER_SHOPS, s));
  const [answers, folderPart] = await Promise.all([
    Promise.all(luier.map(async (shop) => ({ shop, ...(await ask(luierNl(shop, { size: args.size && String(args.size), kind: args.kind }))) }))),
    folder("luiers", shops),
  ]);
  const max = count(args.max_per_shop, 10);
  let offers = answers.flatMap((a) => (a.result ?? []).slice(0, max)).sort((a, b) => (a.price_per_diaper ?? 99) - (b.price_per_diaper ?? 99));
  let folderDeals = folderPart.offers;
  markNew([...offers, ...folderDeals]);
  if (args.only_new === true) { offers = offers.filter((o) => o.new); folderDeals = folderDeals.filter((o) => o.new); }
  const missing = shops.filter((s) => !luier.includes(s));
  return {
    offers,
    folder_deals: folderDeals,
    sites: [
      ...answers.map((a) => (a.error ? { site: "Luier.nl", shop: a.shop, error: a.error } : { site: "Luier.nl", shop: a.shop, read_at: new Date(a.at).toISOString(), found: a.result.length })),
      folderPart.report,
    ],
    note: `Prices of Luier.nl are for the whole offer (often more packs); compare by price_per_diaper.${missing.length ? ` Luier.nl doesn't follow ${missing.map((s) => FOLDER_SHOPS[s]).join(" and ")}: for those only the folder deals count.` : ""} A folder deal's price is in its picture or on its page.`,
  };
}

async function folderDeals(args) {
  const keyword = String(args.keyword ?? "").trim().toLowerCase().slice(0, 40);
  if (keyword.length < 2) throw new Error("keyword is too short");
  const { offers, report } = await folder(keyword, chosen(args.shops));
  markNew(offers);
  return { offers: args.only_new === true ? offers.filter((o) => o.new) : offers, sites: [report], note: "The price is in the picture of a deal or on its page." };
}

const RUN = { diaper_deals: diaperDeals, folder_deals: folderDeals };
export async function call(name, args) {
  if (!Object.hasOwn(RUN, name)) throw new Error(`Unknown tool: ${name}`);
  const result = await RUN[name](args);
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
}

/** For the button on the status page: one real question to each site. */
export async function testSites() {
  const luier = await ask(luierNl("kruidvat"));
  const parts = [`Luier.nl: ${luier.error ?? `werkt (${luier.result.length} bij Kruidvat)`}`];
  const url = "https://www.voordeelmuis.nl/cgi-bin/v.cgi?a=q&q=luiers";
  const wait = nextAllowed(url, VDM_GAP_MS) - Date.now();
  if (wait > 0 && !cached(url, 12 * 60 * 60_000)) parts.push(`Voordeelmuis: wacht nog ${minutes(wait)} min (vraagt 10 minuten tussen verzoeken)`);
  else {
    const vdm = await ask(voordeelmuis("luiers", { waitMs: 0 }));
    parts.push(`Voordeelmuis: ${vdm.error ?? `werkt (${vdm.result.length} folderaanbiedingen met luiers${Date.now() - vdm.at > 60_000 ? ", uit het geheugen" : ""})`}`);
  }
  return parts.join("; ");
}
