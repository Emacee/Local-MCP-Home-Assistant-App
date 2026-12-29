// The tool, in the form core/local.mjs expects.
import { BROWSER_SHOPS, searchBrowserShops } from "./browser-shops.mjs";
import { carpardoo, mijnautoonderdelen, motointegrator, norm } from "./shops.mjs";
import { checkAll, found } from "../../core/progress.mjs";

export const version = "1.1.0";

// Which shops are on, and the browser for some of them; from the worker.
let settings = { options: {} };
export function configure(given) { settings = given ?? settings; }
const optional = () => [
  ...(settings.options?.carpardoo === true ? ["Carpardoo"] : []),
  ...BROWSER_SHOPS.filter((s) => settings.options?.[s.option] === true).map((s) => s.shop),
];
const shopList = () => ["Motointegrator", "MijnAutoOnderdelen", ...optional()].join(", ");
export const instructions = `Prices of Dutch web shops for car parts (search_part), read live from their public pages. Tyres are in the separate Banden MCP.
A part is searched by part number: the maker's number or the car maker's OE number. First find that number for the car; these tools don't know which part fits which car.
Prices include VAT. Shipping is not included. Always give the link of an offer, and tell the user when a shop could not be read.`;

const string = (description) => ({ type: "string", description, maxLength: 60 });
const limit = (description, standard) => ({ type: "integer", minimum: 1, maximum: 30, default: standard, description });

export const tools = [
  {
    name: "search_part",
    title: "Search part by number",
    get description() {
      return `Compares prices of a car part by part number at ${shopList()}. \`exact\` holds this very part, \`alternatives\` parts of other makers that the shops list for the same number.${optional().some((s) => s !== "Carpardoo") ? " Shops read through a browser take up to a minute." : ""}`;
    },
    inputSchema: {
      type: "object", required: ["part_number"], additionalProperties: false,
      properties: {
        part_number: string("Maker's number or OE number, for example 08.7165.11 or 1J0615601"),
        brand: string("Maker of the part, for example Brembo. Optional; needed for MijnAutoOnderdelen when Motointegrator doesn't have the part"),
        compare_alternatives: { type: "boolean", default: false, description: "Also look up the five cheapest alternatives at MijnAutoOnderdelen. Slower." },
        max_alternatives: limit("How many alternatives to return", 10),
      },
    },
  }
];

const byPrice = (a, b) => a.price - b.price;
const count = (value, standard) => Math.min(30, Math.max(1, Math.trunc(Number(value)) || standard));
const clean = (value) => String(value ?? "").trim().slice(0, 60);
/** Never throws: { shop, offers, ... } or { shop, error }. */
const ask = async (shop, promise) => { try { return { shop, ...(await promise) }; } catch (err) { return { shop, error: err.message, offers: [] }; } };
const report = ({ shop, error, total }) => (error ? { shop, error } : { shop, found: total });

async function searchPart(args) {
  const number = clean(args.part_number);
  const brand = clean(args.brand);
  if (norm(number).length < 3) throw new Error("part_number is too short");
  // The shops read through a browser start at once and take longest.
  const viaBrowser = searchBrowserShops(settings, number);
  const [moto, carp] = await Promise.all([
    ask("Motointegrator", motointegrator(number)),
    settings.options?.carpardoo === true ? ask("Carpardoo", carpardoo(number)) : null,
  ]);
  const isExact = (o) => (o.part_number ? norm(o.part_number) === norm(number) : o.exact === true) && (!brand || !o.brand || norm(o.brand) === norm(brand));
  const found = [...moto.offers, ...(carp?.offers ?? [])];
  const exact = found.filter(isExact);
  const alternatives = found.filter((o) => !isExact(o)).sort(byPrice);

  // MijnAutoOnderdelen needs the brand too; take it from what was found.
  const wanted = new Map();
  const want = (b, n, kind) => b && norm(n) && wanted.set(`${norm(b)} ${norm(n)}`, { brand: b, number: n, kind });
  if (args.compare_alternatives === true) for (const o of alternatives.slice(0, 5)) want(o.brand, o.part_number, alternatives);
  for (const o of exact.slice(0, 3)) want(o.brand, o.part_number, exact);
  if (brand) want(brand, number, exact);
  const answers = await Promise.all([...wanted.values()].map(async (w) => ({ ...w, ...(await ask("MijnAutoOnderdelen", mijnautoonderdelen(w.brand, w.number))) })));
  for (const a of answers) a.kind.push(...a.offers);
  const failed = answers.find((a) => a.error);
  const browserAnswers = await viaBrowser;
  for (const a of browserAnswers) {
    for (const o of a.offers) (isExact(o) ? exact : alternatives).push(o);
  }
  for (const list of [exact, alternatives]) for (const o of list) delete o.exact;
  return {
    part_number: number,
    exact: exact.sort(byPrice),
    alternatives: alternatives.sort(byPrice).slice(0, count(args.max_alternatives, 10)),
    shops: [
      report(moto),
      !answers.length ? { shop: "MijnAutoOnderdelen", note: "not searched: give the brand of the part" }
        : failed ? { shop: "MijnAutoOnderdelen", error: failed.error }
          : { shop: "MijnAutoOnderdelen", found: answers.reduce((sum, a) => sum + a.total, 0) },
      ...(carp ? [report(carp)] : []),
      ...browserAnswers.map(report),
    ],
    note: "Per listed item, incl. VAT, excl. shipping. Check on the shop's page whether the part fits the car and how many pieces the price is for (brake discs are often sold in pairs).",
  };
}

export async function call(name, args) {
  if (name !== "search_part") throw new Error(`unknown tool ${name}`);
  const result = await searchPart(args);
  return { content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result };
}

/** For the button on the status page: one real question to every shop. */
/** For the button on the status page: one question to every shop that is on, with progress. */
export async function testShops(progress) {
  const N = "08.7165.11";
  return checkAll(progress, [
    { label: "Motointegrator", run: async () => found(await ask("Motointegrator", motointegrator(N))) },
    { label: "MijnAutoOnderdelen", run: async () => found(await ask("MijnAutoOnderdelen", mijnautoonderdelen("Brembo", N))) },
    ...(settings.options?.carpardoo === true ? [{ label: "Carpardoo", run: async () => found(await ask("Carpardoo", carpardoo(N))) }] : []),
    ...BROWSER_SHOPS.filter((s) => settings.options?.[s.option] === true).map((s) => ({
      label: s.shop, note: "via de browser, tot een minuut",
      run: async () => found((await searchBrowserShops(settings, N, (id) => id === s.id))[0]),
    })),
  ]);
}
