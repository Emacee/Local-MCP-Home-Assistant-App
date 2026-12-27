// Stands in for playwright-core in the Chrono24 source (see mcp.mjs: redirect),
// so that it uses the shared browser of the Local MCP Browser app instead of
// starting a browser of its own. The source is not changed.
//
// The source calls two things:
// - chromium.launchPersistentContext(profileDir, options): here a new context
//   in the shared browser. Its cookies (Cloudflare's clearance among them) are
//   kept in the MCP's own profile folder, as the source expects of a
//   persistent profile.
// - chromium.launch(): only to read the browser's version.
// After BROWSER_IDLE_MINUTES without a request the context closes, so the
// browser app can stop Chromium; the source opens a new one at its next call.
import fs from "node:fs";
import path from "node:path";
import { chromium as playwright } from "playwright-core";

const IDLE_MS = Math.max(1, Number(process.env.BROWSER_IDLE_MINUTES ?? 3)) * 60_000;
const SAVE_EVERY_MS = 60_000;

function endpoint() {
  const url = String(process.env.BROWSER_URL ?? "").replace(/\/+$/, "");
  const token = String(process.env.BROWSER_TOKEN ?? "");
  if (!url || !token) throw new Error("Geen browser ingesteld: installeer de app Local MCP Browser en vul browser_url en browser_token in bij Local MCP");
  return `${url}/${encodeURIComponent(token)}`;
}

async function connect() {
  try {
    return await playwright.connectOverCDP(endpoint(), { timeout: 30_000 });
  } catch (err) {
    if (/Geen browser/.test(err.message)) throw err;
    throw new Error(`De browser-app antwoordt niet (${String(err.message).split("\n")[0]}); staat Local MCP Browser aan, en kloppen browser_url en browser_token?`, { cause: err });
  }
}

async function launchPersistentContext(profileDir, options = {}) {
  const browser = await connect();
  const stateFile = path.join(profileDir, "storage-state.json");
  const context = await browser.newContext({
    ...(fs.existsSync(stateFile) ? { storageState: stateFile } : {}),
    ...(options.userAgent ? { userAgent: options.userAgent } : {}),
    ...(options.locale ? { locale: options.locale } : {}),
    ...(options.viewport ? { viewport: options.viewport } : {}),
  });
  const save = () => context.storageState({ path: stateFile }).catch(() => undefined);
  const saver = setInterval(save, SAVE_EVERY_MS);
  saver.unref();
  let idle = null;
  const close = context.close.bind(context);
  let closing = null;
  context.close = (...args) => (closing ??= (async () => {
    clearInterval(saver);
    clearTimeout(idle);
    await save();
    await close(...args).catch(() => undefined);
    await browser.close().catch(() => undefined);
  })());
  const touch = () => {
    clearTimeout(idle);
    idle = setTimeout(() => { context.close(); }, IDLE_MS);
    idle.unref();
  };
  context.on("request", touch);
  browser.on("disconnected", () => { clearInterval(saver); clearTimeout(idle); });
  touch();
  return context;
}

async function launch() {
  return connect();
}

export const chromium = { launchPersistentContext, launch };
export default { chromium };
