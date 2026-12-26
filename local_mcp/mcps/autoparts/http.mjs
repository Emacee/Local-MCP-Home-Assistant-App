// Fetches a page of one of the shops: one request at a time per shop with a
// pause in between, a size limit, a short cache, and a rest after a refusal.
const TIMEOUT_MS = 20_000;
const MAX_BYTES = 4 * 1024 * 1024;
const PAUSE_MS = 700;
const REST_MS = 10 * 60_000;
const CACHE_MS = 10 * 60_000;
const CACHE_SIZE = 40;
// Says what it is. A shop that doesn't want this can refuse it.
const HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; LocalMCP/1.0; +https://github.com/Emacee/Local-MCP-Home-Assistant-App)",
  accept: "text/html", "accept-language": "nl-NL,nl;q=0.9",
};

const shops = new Map(); // host → { queue, restUntil }
const cache = new Map(); // url → { at, json }
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function load(url, shop) {
  if (Date.now() < shop.restUntil) throw new Error("the shop refused an earlier request; try again in 10 minutes");
  let res;
  try {
    res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new Error(err.name === "TimeoutError" ? "the shop did not answer in time" : `the shop is not reachable (${err.cause?.code ?? err.message})`);
  }
  if (new URL(res.url || url).protocol !== "https:") throw new Error("the shop sent an unexpected redirect");
  if ([401, 403, 429, 503].includes(res.status)) {
    await res.body?.cancel();
    shop.restUntil = Date.now() + REST_MS;
    throw new Error(`the shop refuses automatic requests (HTTP ${res.status})`);
  }
  if (res.status === 404) {
    await res.body?.cancel();
    return { status: 404, url: res.url || url, html: "" };
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`the shop answered HTTP ${res.status}`);
  }
  return { status: res.status, url: res.url || url, html: await readText(res) };
}

/**
 * parse({ status, url, html }) → result. Only the result is kept, as JSON
 * text, so no part of the page stays in memory.
 */
export async function getPage(url, parse) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return JSON.parse(hit.json);
  const { host } = new URL(url);
  if (!shops.has(host)) shops.set(host, { queue: Promise.resolve(), restUntil: 0 });
  const shop = shops.get(host);
  const task = shop.queue.then(async () => JSON.stringify(parse(await load(url, shop))));
  shop.queue = task.catch(() => undefined).then(() => sleep(PAUSE_MS));
  const json = await task;
  cache.delete(url);
  cache.set(url, { at: Date.now(), json });
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
  return JSON.parse(json);
}
