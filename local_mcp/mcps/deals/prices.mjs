// Regular prices of Dutch supermarkets from Checkjebon.nl (open data, MIT):
// one file of about 10 MB with every product, renewed by them each day. It is
// read at most once a day, kept on disk as compact lines, and searched there.
import fs from "node:fs";
import path from "node:path";
import { SHOPS, norm } from "./sites.mjs";

const URL_DATA = "https://www.checkjebon.nl/data/supermarkets.json";
const MAX_BYTES = 40 * 1024 * 1024;
const FRESH_MS = 20 * 60 * 60_000;
const RETRY_MS = 30 * 60_000;
const UA = "Mozilla/5.0 (compatible; LocalMCP/1.0; +https://github.com/Emacee/Local-MCP-Home-Assistant-App)";

let data = null; // { at, stores: { code: { name, url } }, lines: string[] }
let failedAt = 0;
let loading = null;
const file = () => (process.env.HOME && process.env.HOME !== "/nonexistent" ? path.join(process.env.HOME, "prices.tsv") : null);

/** The file of Checkjebon → { stores, lines }: "code\tname\tprice\tsize\tlink". */
export function compact(json) {
  const parsed = JSON.parse(json);
  if (!Array.isArray(parsed) || !parsed.every((s) => s && typeof s.n === "string" && Array.isArray(s.d))) throw new Error("the price file of Checkjebon looks different than expected");
  const stores = {};
  const lines = [];
  const clean = (v) => String(v ?? "").replace(/[\t\n\r]/g, " ").trim();
  for (const store of parsed) {
    stores[store.n] = { name: clean(store.c || store.n), url: clean(store.u) };
    for (const p of store.d) if (p && p.n && Number(p.p) > 0) lines.push(`${store.n}\t${clean(p.n)}\t${Number(p.p)}\t${clean(p.s)}\t${clean(p.l)}`);
  }
  return { stores, lines };
}

async function download() {
  const res = await fetch(URL_DATA, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(90_000) });
  if (!res.ok) { await res.body?.cancel(); throw new Error(`Checkjebon answered HTTP ${res.status}`); }
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("the price file of Checkjebon is too large");
    text += decoder.decode(chunk, { stream: true });
  }
  return compact(text + decoder.decode());
}

function readDisk() {
  const f = file();
  if (!f) return null;
  try {
    const stat = fs.statSync(f);
    const [head, ...lines] = fs.readFileSync(f, "utf8").split("\n");
    return { at: stat.mtimeMs, stores: JSON.parse(head), lines };
  } catch { return null; }
}

/** The price list, renewed when it is older than 20 hours. */
export async function prices() {
  if (!data) data = readDisk();
  const old = !data || Date.now() - data.at > FRESH_MS;
  if (old && Date.now() - failedAt > RETRY_MS) {
    loading ??= download().then((fresh) => {
      data = { at: Date.now(), ...fresh };
      const f = file();
      if (f) try { fs.writeFileSync(`${f}.tmp`, `${JSON.stringify(fresh.stores)}\n${fresh.lines.join("\n")}`); fs.renameSync(`${f}.tmp`, f); } catch { /* memory still has it */ }
    }).catch((err) => { failedAt = Date.now(); if (!data) throw err; }).finally(() => { loading = null; });
    await loading;
  }
  if (!data) throw new Error("the prices of Checkjebon could not be read; try again in half an hour");
  return data;
}

const words = (value) => String(value ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);

/**
 * Products with every word of the query at the start of a word of their name
 * ("melk" finds "Halfvolle melk", not "koffiemelk"), per store. `products` is
 * cheapest first; `best` is the cheapest of the closest names (fewest words
 * that are not in the query), which is what a shopping list wants.
 */
export function search({ lines, stores }, query, codes, max) {
  const want = words(query);
  if (!want.length) throw new Error("product is too short");
  const found = new Map(codes.map((c) => [c, []]));
  for (const line of lines) {
    const list = found.get(line.slice(0, line.indexOf("\t")));
    if (!list) continue;
    const [, name, price, size, link] = line.split("\t");
    const have = words(name);
    if (Number(price) < 0.05 || !want.every((w) => have.some((h) => h.startsWith(w)))) continue;
    list.push({ name, price: Number(price), size, link, extra: have.filter((h) => !want.includes(h)).length });
  }
  const out = (code) => (p) => ({ name: p.name, price: p.price, size: p.size, url: p.link ? stores[code].url + p.link : null });
  return codes.map((code) => {
    const list = found.get(code).sort((a, b) => a.price - b.price);
    const fewest = Math.min(...list.map((p) => p.extra));
    const best = list.find((p) => p.extra === fewest);
    const shop = Object.keys(SHOPS).find((k) => SHOPS[k][2] === code);
    return { shop, store: stores[code]?.name ?? code, found: list.length, best: best ? out(code)(best) : null, products: list.slice(0, max).map(out(code)) };
  });
}
