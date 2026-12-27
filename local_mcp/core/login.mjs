// Signing in on a website in the MCP's own Chromium (Local MCP Browser app),
// for an MCP that needs the session cookies of its user. The status page shows
// the page live (core/page.mjs); the person signs in there themselves. Then
// the cookies are kept in the MCP's own folder, and given to the source at
// every start (mcp.env). Nothing else in Local MCP sees them, and no other
// MCP can: it has a Chromium of its own.
//
// An MCP with logins exports login: { sites: [{ id, label, start, urls }],
// check(site, cookies) → problem or "" }.
import fs from "node:fs";
import path from "node:path";
import { connect } from "./cdp.mjs";

const IDLE_MS = 10 * 60_000; // a view nobody looks at closes
const REFRESH_AFTER_MS = 20 * 60 * 60_000;

const file = (home, site) => path.join(home, "sessions", `${site}.json`);

/** { cookies, savedAt, expired } or null. */
export function readSession(home, site) {
  try {
    return JSON.parse(fs.readFileSync(file(home, site), "utf8"));
  } catch {
    return null;
  }
}

function writeSession(home, site, session) {
  fs.mkdirSync(path.join(home, "sessions"), { recursive: true, mode: 0o700 });
  const tmp = `${file(home, site)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(session), { mode: 0o600 });
  fs.renameSync(tmp, file(home, site));
}

export function forgetSession(home, site) {
  fs.rmSync(file(home, site), { force: true });
}

/** A Cookie header for one host, from the kept cookies. */
export function cookieHeader(session, host) {
  if (!session || session.expired) return "";
  const now = Date.now() / 1000;
  return (session.cookies ?? [])
    .filter((c) => (c.expires ?? -1) < 0 || c.expires > now)
    .filter((c) => host === c.domain.replace(/^\./, "") || host.endsWith(c.domain.startsWith(".") ? c.domain : `.${c.domain}`))
    .map((c) => `${c.name}=${c.value}`).join("; ");
}

/** Values to keep out of the log. */
export const sessionSecrets = (home, sites) => sites.flatMap((s) => (readSession(home, s.id)?.cookies ?? []).map((c) => c.value).filter((v) => v.length >= 12));

const clean = (cookies) => cookies.map(({ name, value, domain, path: p, expires, httpOnly, secure, sameSite }) => ({ name, value, domain, path: p, expires, httpOnly, secure, ...(sameSite ? { sameSite } : {}) }));

export function createLogin({ mcp, options, home, log }) {
  let view = null; // { site, browser, page, frame, stop, lastLook, timer }

  const siteOf = (id) => mcp.login.sites.find((s) => s.id === id);

  async function close() {
    const current = view;
    view = null;
    if (!current) return;
    clearInterval(current.timer);
    await current.stop?.().catch(() => undefined);
    await current.page?.close().catch(() => undefined);
    current.browser?.close();
  }

  async function start(id) {
    const site = siteOf(id);
    if (!site) throw new Error("Onbekende site");
    if (view?.site === site) { view.lastLook = Date.now(); return; }
    await close();
    const browser = await connect(options.browser);
    // Start from the kept session, if any: then it is often still signed in.
    const page = await browser.newPage({ cookies: readSession(home, site.id)?.cookies ?? [], width: 1024, height: 720 });
    view = { site, browser, page, frame: null, lastLook: Date.now() };
    view.timer = setInterval(() => { if (Date.now() - view.lastLook > IDLE_MS) close(); }, 30_000);
    view.timer.unref();
    const current = view;
    view.stop = await page.screencast((data) => { current.frame = data; });
    await page.goto(site.start, { settleMs: 0 }).catch((err) => log("warning", "The sign-in page did not open", { site: site.id, err: String(err.message) }));
  }

  return {
    sites: () => mcp.login.sites.map((s) => ({ id: s.id, label: s.label })),
    start,
    async frame(id) {
      if (view?.site.id !== id) return { closed: true };
      view.lastLook = Date.now();
      return { frame: view.frame, url: await view.page.url().catch(() => ""), width: view.page.width, height: view.page.height };
    },
    async input(id, event) {
      if (view?.site.id !== id) throw new Error("Het venster is gesloten; begin opnieuw");
      view.lastLook = Date.now();
      await view.page.input(event ?? {});
    },
    /** Keeps the cookies when they hold a session; then the source must restart. */
    async finish(id) {
      if (view?.site.id !== id) throw new Error("Het venster is gesloten; begin opnieuw");
      const { site, page } = view;
      const cookies = clean(await page.cookies(site.urls));
      const problem = mcp.login.check(site.id, cookies);
      if (problem) throw new Error(problem);
      writeSession(home, site.id, { cookies, savedAt: Date.now() });
      await close();
      log("info", "Kept a session from the browser", { site: site.id, cookies: cookies.length });
      return `${site.label}: ingelogd, de sessie is bewaard`;
    },
    cancel: close,
    forget(id) {
      if (!siteOf(id)) throw new Error("Onbekende site");
      forgetSession(home, id);
      log("info", "Forgot a kept session", { site: id });
      return `${siteOf(id).label}: sessie vergeten`;
    },
    /**
     * Once a day, visits the site with the kept cookies and keeps what it
     * sends back, so that the session doesn't run out while it is used.
     */
    async refresh() {
      for (const site of mcp.login.sites) {
        const session = readSession(home, site.id);
        if (!session || session.expired || Date.now() - session.savedAt < REFRESH_AFTER_MS) continue;
        let browser;
        try {
          browser = await connect(options.browser);
          const page = await browser.newPage({ cookies: session.cookies });
          await page.goto(site.start, { settleMs: 3_000 });
          const cookies = clean(await page.cookies(site.urls));
          await page.close();
          if (mcp.login.check(site.id, cookies)) {
            writeSession(home, site.id, { ...session, expired: true });
            log("warning", "A kept session has run out; sign in again on the app's page", { site: site.id });
          } else {
            writeSession(home, site.id, { cookies, savedAt: Date.now() });
            log("info", "Renewed a kept session", { site: site.id });
          }
        } catch (err) {
          log("debug", "Could not renew a kept session", { site: site.id, err: String(err.message) });
        } finally {
          browser?.close();
        }
      }
    },
  };
}
