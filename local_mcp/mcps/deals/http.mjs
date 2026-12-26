// Fetches a page of one of the sites: one request at a time per site, with the
// pause that site asks for, a size limit, a cache, and a rest after a refusal.
// The cache and the time of the last request are also kept on disk (in the
// MCP's own folder), so a wake-up after sleeping doesn't ask a site again.
import fs from "node:fs";
import path from "node:path";

const TIMEOUT_MS = 20_000;
const MAX_BYTES = 4 * 1024 * 1024;
const REST_MS = 30 * 60_000;
const CACHE_SIZE = 60;
const HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; LocalMCP/1.0; +https://github.com/Emacee/Local-MCP-Home-Assistant-App)",
  accept: "text/html", "accept-language": "nl-NL,nl;q=0.9",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sites = new Map(); // host → { queue, last, restUntil }
let cache = new Map(); // url → { at, json }
let file = null;
let loaded = false;

function load() {
  if (loaded) return;
  loaded = true;
  if (!process.env.HOME || process.env.HOME === "/nonexistent") return;
  file = path.join(process.env.HOME, "cache.json");
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    cache = new Map(saved.cache ?? []);
    for (const [host, last] of saved.last ?? []) sites.set(host, { queue: Promise.resolve(), last, restUntil: 0 });
  } catch { /* nothing saved yet */ }
}
function save() {
  if (!file) return;
  const data = { cache: [...cache], last: [...sites].map(([host, s]) => [host, s.last]) };
  try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file); } catch { /* the cache is only a help */ }
}

async function readText(res) {
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error("the page is too large");
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

async function fetchPage(url, site) {
  let res;
  try {
    res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new Error(err.name === "TimeoutError" ? "the site did not answer in time" : `the site is not reachable (${err.cause?.code ?? err.message})`);
  }
  if (new URL(res.url || url).protocol !== "https:") throw new Error("the site sent an unexpected redirect");
  if ([401, 403, 429, 503].includes(res.status)) {
    await res.body?.cancel();
    site.restUntil = Date.now() + REST_MS;
    throw new Error(`the site refuses automatic requests (HTTP ${res.status})`);
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`the site answered HTTP ${res.status}`);
  }
  return { url: res.url || url, html: await readText(res) };
}

/** A cached answer of at most maxAgeMs, or undefined. */
export function cached(url, maxAgeMs) {
  load();
  const hit = cache.get(url);
  return hit && Date.now() - hit.at < maxAgeMs ? { at: hit.at, result: JSON.parse(hit.json) } : undefined;
}

/** When the next request to this host may go out (0 = now). */
export function nextAllowed(url, gapMs) {
  load();
  const site = sites.get(new URL(url).host);
  return site ? Math.max(site.last + gapMs, site.restUntil) : 0;
}

/**
 * parse({ url, html }) → result; only the result is kept, as JSON text.
 * gapMs: the pause the site asks for between two requests. waitMs: how long
 * this call may wait for its turn; longer and it throws instead.
 */
export async function getPage(url, parse, { cacheMs, gapMs, waitMs = 30_000 }) {
  const hit = cached(url, cacheMs);
  if (hit) return hit;
  const { host } = new URL(url);
  if (!sites.has(host)) sites.set(host, { queue: Promise.resolve(), last: 0, restUntil: 0 });
  const site = sites.get(host);
  const task = site.queue.then(async () => {
    const again = cached(url, cacheMs); // asked twice at once
    if (again) return again;
    if (Date.now() < site.restUntil) throw new Error("the site refused an earlier request; try again in half an hour");
    const wait = site.last + gapMs - Date.now();
    if (wait > waitMs) throw new Error(`this site asks for ${Math.round(gapMs / 60_000)} minutes between requests; the next one can go out in ${Math.ceil(wait / 60_000)} minutes`);
    if (wait > 0) await sleep(wait);
    site.last = Date.now();
    try {
      const json = JSON.stringify(parse(await fetchPage(url, site)));
      cache.delete(url);
      cache.set(url, { at: Date.now(), json });
      if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
      return { at: Date.now(), result: JSON.parse(json) };
    } finally {
      save();
    }
  });
  site.queue = task.catch(() => undefined);
  return task;
}
