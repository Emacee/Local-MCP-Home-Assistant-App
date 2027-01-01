// The tyre tool, in the form core/local.mjs expects.
import { norm } from "../autoparts/shops.mjs";
import { checkAll, found } from "../../core/progress.mjs";
import { autobandenmarkt, bandenconcurrent, euromaster, SEASONS } from "./shops.mjs";

export const version = "1.0.0";
export const instructions = `Tyre prices of Dutch web shops (search_tyres), read live from their public pages.
Prices include VAT; fitting and shipping are not included. Always give the link of an offer, and tell the user when a shop could not be read.`;

const TYRE_SHOPS = { autobandenmarkt, bandenconcurrent, euromaster };
const NAMES = { autobandenmarkt: "Autobandenmarkt", bandenconcurrent: "BandenConcurrent", euromaster: "Euromaster" };
let settings = { options: {} };
export function configure(given) { settings = given ?? settings; }
/** The shops switched on in the configuration (each is on unless false). */
const on = () => Object.keys(TYRE_SHOPS).filter((id) => settings.options?.[id] !== false);
const NONE = "No shop is switched on: switch on Autobandenmarkt, BandenConcurrent or Euromaster in the configuration of Local MCP (Autobanden).";
const string = (description) => ({ type: "string", description, maxLength: 60 });
const limit = (description, standard) => ({ type: "integer", minimum: 1, maximum: 30, default: standard, description });

export const tools = [
  {
    name: "search_tyres",
    title: "Search tyres by size",
    get description() {
      const shops = on().map((id) => NAMES[id]).join(", ") || "no shop (all are switched off in the configuration)";
      return `Compares tyre prices at ${shops}, cheapest first. Reads the first page of each shop sorted by price (7 to 28 tyres), so give a brand to find a particular tyre.`;
    },
    inputSchema: {
      type: "object", required: ["size", "season"], additionalProperties: false,
      properties: {
        size: string("Tyre size, for example 205/55 R16"),
        season: { type: "string", enum: SEASONS },
        brand: string("Tyre brand, for example Michelin"),
        model: string("Model, for example CrossClimate 2. Needs brand"),
        shops: { type: "array", items: { type: "string", enum: Object.keys(TYRE_SHOPS) }, description: "Only these shops. Default: every shop that is switched on." },
        max_per_shop: limit("How many tyres to return per shop", 10),
      },
    },
  },
];

const byPrice = (a, b) => a.price - b.price;
const count = (value, standard) => Math.min(30, Math.max(1, Math.trunc(Number(value)) || standard));
const clean = (value) => String(value ?? "").trim().slice(0, 60);
/** Never throws: { shop, offers, ... } or { shop, error }. */
const ask = async (shop, promise) => { try { return { shop, ...(await promise) }; } catch (err) { return { shop, error: err.message, offers: [] }; } };
const report = ({ shop, error, total, unsure }) => (error ? { shop, error } : { shop, found: total, ...(unsure && { note: "no tyre recognised on the page" }) });

export function parseSize(value) {
  const m = /^\s*(\d{3})\s*[/ -]?\s*(\d{2})\s*[/ -]?\s*(?:Z?R)?F?\s*(\d{2})(?!\d)/i.exec(String(value ?? ""));
  if (!m) throw new Error("size must look like 205/55 R16");
  return { width: m[1], ratio: m[2], rim: m[3] };
}

async function searchTyres(args) {
  const size = parseSize(args.size);
  if (!SEASONS.includes(args.season)) throw new Error(`season must be one of ${SEASONS.join(", ")}`);
  const brand = clean(args.brand);
  const model = clean(args.model);
  if (model && !brand) throw new Error("model needs a brand");
  if (!on().length) throw new Error(NONE);
  const asked = args.shops?.length ? [...new Set(args.shops)] : on();
  if (!asked.every((n) => Object.hasOwn(TYRE_SHOPS, n))) throw new Error(`shops must be from ${Object.keys(TYRE_SHOPS).join(", ")}`);
  const off = asked.filter((n) => !on().includes(n));
  if (off.length === asked.length) throw new Error(`${off.map((n) => NAMES[n]).join(", ")} ${off.length === 1 ? "is" : "are"} switched off in the configuration; switched on: ${on().map((n) => NAMES[n]).join(", ")}`);
  const names = asked.filter((n) => on().includes(n));
  const answers = await Promise.all(names.map((n) => ask(n, TYRE_SHOPS[n]({ size, season: args.season, brand, model }))));
  // Checked again here: a shop may fall back to other tyres when it has none.
  const dims = `${size.width}${size.ratio}R${size.rim}`;
  const fits = (o) => norm(o.size).replace("ZR", "R").startsWith(dims) && o.season === args.season
    && (!brand || norm(o.brand + o.model).startsWith(norm(brand))) && (!model || norm(o.model).includes(norm(model)));
  return {
    size: `${size.width}/${size.ratio} R${size.rim}`, season: args.season,
    offers: answers.flatMap((a) => a.offers.filter(fits).sort(byPrice).slice(0, count(args.max_per_shop, 10))).sort(byPrice),
    shops: [...answers.map(report), ...off.map((shop) => ({ shop, error: "switched off in the configuration" }))],
    note: "Per tyre, incl. VAT, excl. fitting and shipping. `found` is what the shop has in total; only its first page by price is read. The load and speed index behind the size (such as 91V) must be at least what the car's papers require. The same EAN is the same tyre.",
  };
}

export async function call(name, args) {
  if (name !== "search_tyres") throw new Error(`unknown tool ${name}`);
  const result = await searchTyres(args);
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
}

/** For the button on the status page: one real question to every shop. */
export async function testShops(progress) {
  const tyre = { size: parseSize("205/55 R16"), season: "winter" };
  if (!on().length) return "geen winkel aan: zet Autobandenmarkt, BandenConcurrent of Euromaster aan in de configuratie";
  return checkAll(progress, on().map((name) => ({ label: NAMES[name], run: async () => found(await ask(name, TYRE_SHOPS[name](tyre))) })));
}
