// The two tools, in the form core/local.mjs expects.
import { autobandenmarkt, bandenconcurrent, euromaster, mijnautoonderdelen, motointegrator, norm, SEASONS } from "./shops.mjs";

export const version = "1.0.0";
export const instructions = `Prices of Dutch web shops for car parts (search_part) and tyres (search_tyres), read live from their public pages.
A part is searched by part number: the maker's number or the car maker's OE number. First find that number for the car; these tools don't know which part fits which car.
Prices include VAT. Shipping is not included. Always give the link of an offer, and tell the user when a shop could not be read.`;

const TYRE_SHOPS = { autobandenmarkt, bandenconcurrent, euromaster };
const string = (description) => ({ type: "string", description, maxLength: 60 });
const limit = (description, standard) => ({ type: "integer", minimum: 1, maximum: 30, default: standard, description });

export const tools = [
  {
    name: "search_part",
    title: "Search part by number",
    description: "Compares prices of a car part at Motointegrator and MijnAutoOnderdelen by part number. `exact` holds this very part, `alternatives` parts of other makers that Motointegrator lists for the same number.",
    inputSchema: {
      type: "object", required: ["part_number"], additionalProperties: false,
      properties: {
        part_number: string("Maker's number or OE number, for example 08.7165.11 or 1J0615601"),
        brand: string("Maker of the part, for example Brembo. Optional; needed for MijnAutoOnderdelen when Motointegrator doesn't have the part"),
        compare_alternatives: { type: "boolean", default: false, description: "Also look up the five cheapest alternatives at MijnAutoOnderdelen. Slower." },
        max_alternatives: limit("How many alternatives to return", 10),
      },
    },
  },
  {
    name: "search_tyres",
    title: "Search tyres by size",
    description: "Compares tyre prices at Autobandenmarkt, BandenConcurrent and Euromaster, cheapest first. Reads the first page of each shop sorted by price (7 to 28 tyres), so give a brand to find a particular tyre.",
    inputSchema: {
      type: "object", required: ["size", "season"], additionalProperties: false,
      properties: {
        size: string("Tyre size, for example 205/55 R16"),
        season: { type: "string", enum: SEASONS },
        brand: string("Tyre brand, for example Michelin"),
        model: string("Model, for example CrossClimate 2. Needs brand"),
        shops: { type: "array", items: { type: "string", enum: Object.keys(TYRE_SHOPS) }, description: "Leave out for all shops" },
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

async function searchPart(args) {
  const number = clean(args.part_number);
  const brand = clean(args.brand);
  if (norm(number).length < 3) throw new Error("part_number is too short");
  const moto = await ask("Motointegrator", motointegrator(number));
  const isExact = (o) => norm(o.part_number) === norm(number) && (!brand || norm(o.brand) === norm(brand));
  const exact = moto.offers.filter(isExact);
  const alternatives = moto.offers.filter((o) => !isExact(o)).sort(byPrice);

  // MijnAutoOnderdelen needs the brand too; take it from what was found.
  const wanted = new Map();
  const want = (b, n, kind) => b && norm(n) && wanted.set(`${norm(b)} ${norm(n)}`, { brand: b, number: n, kind });
  if (args.compare_alternatives === true) for (const o of alternatives.slice(0, 5)) want(o.brand, o.part_number, alternatives);
  for (const o of exact.slice(0, 3)) want(o.brand, o.part_number, exact);
  if (brand) want(brand, number, exact);
  const answers = await Promise.all([...wanted.values()].map(async (w) => ({ ...w, ...(await ask("MijnAutoOnderdelen", mijnautoonderdelen(w.brand, w.number))) })));
  for (const a of answers) a.kind.push(...a.offers);
  const failed = answers.find((a) => a.error);
  return {
    part_number: number,
    exact: exact.sort(byPrice),
    alternatives: alternatives.sort(byPrice).slice(0, count(args.max_alternatives, 10)),
    shops: [
      report(moto),
      !answers.length ? { shop: "MijnAutoOnderdelen", note: "not searched: give the brand of the part" }
        : failed ? { shop: "MijnAutoOnderdelen", error: failed.error }
          : { shop: "MijnAutoOnderdelen", found: answers.reduce((sum, a) => sum + a.total, 0) },
    ],
    note: "Per listed item, incl. VAT, excl. shipping. Check on the shop's page whether the part fits the car and how many pieces the price is for (brake discs are often sold in pairs).",
  };
}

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
  const names = args.shops?.length ? [...new Set(args.shops)] : Object.keys(TYRE_SHOPS);
  if (!names.every((n) => Object.hasOwn(TYRE_SHOPS, n))) throw new Error(`shops must be from ${Object.keys(TYRE_SHOPS).join(", ")}`);
  const answers = await Promise.all(names.map((n) => ask(n, TYRE_SHOPS[n]({ size, season: args.season, brand, model }))));
  // Checked again here: a shop may fall back to other tyres when it has none.
  const dims = `${size.width}${size.ratio}R${size.rim}`;
  const fits = (o) => norm(o.size).replace("ZR", "R").startsWith(dims) && o.season === args.season
    && (!brand || norm(o.brand + o.model).startsWith(norm(brand))) && (!model || norm(o.model).includes(norm(model)));
  return {
    size: `${size.width}/${size.ratio} R${size.rim}`, season: args.season,
    offers: answers.flatMap((a) => a.offers.filter(fits).sort(byPrice).slice(0, count(args.max_per_shop, 10))).sort(byPrice),
    shops: answers.map(report),
    note: "Per tyre, incl. VAT, excl. fitting and shipping. `found` is what the shop has in total; only its first page by price is read. The load and speed index behind the size (such as 91V) must be at least what the car's papers require. The same EAN is the same tyre.",
  };
}

const RUN = { search_part: searchPart, search_tyres: searchTyres };
export async function call(name, args) {
  const result = await RUN[name](args);
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
}

/** For the button on the status page: one real question to every shop. */
export async function testShops() {
  const tyre = { size: parseSize("205/55 R16"), season: "winter" };
  const answers = await Promise.all([
    ask("Motointegrator", motointegrator("08.7165.11")),
    ask("MijnAutoOnderdelen", mijnautoonderdelen("Brembo", "08.7165.11")),
    ...Object.entries(TYRE_SHOPS).map(([name, shop]) => ask(name, shop(tyre))),
  ]);
  return answers.map((a) => `${a.shop}: ${a.error ?? (a.offers.length ? `werkt (${a.offers.length})` : "niets gevonden")}`).join("; ");
}
