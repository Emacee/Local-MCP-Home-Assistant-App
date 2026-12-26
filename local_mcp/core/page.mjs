// The status page inside Home Assistant (ingress only). Shows names, states
// and addresses; never a password, cookie, key or token.
import http from "node:http";
import express from "express";
import { escapeHtml as h } from "./util.mjs";

const TRUSTED = new Set(["172.30.32.2", "127.0.0.1", "::1"]); // Supervisor's ingress proxy
const LABEL = { read: "Lezen", write: "Schrijven" };

/** Asks one MCP something over its own socket. */
export function ask(mcp, method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({
      socketPath: mcp.socket, method, path, timeout: 45_000,
      headers: { host: "localhost", ...(data && { "content-type": "application/json", "content-length": Buffer.byteLength(data) }) },
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks))); } catch (err) { reject(err); } });
    });
    req.on("timeout", () => req.destroy(new Error("geen antwoord")));
    req.on("error", reject);
    req.end(data);
  });
}

const STYLE = `
  :root { color-scheme: light dark; --line: color-mix(in srgb, currentColor 18%, transparent); }
  body { font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 780px; margin: 1.5rem auto; padding: 0 1rem; }
  h1 { font-size: 1.4rem; } h2 { font-size: 1.15rem; margin: 0 0 .4rem; }
  section { border: 1px solid var(--line); border-radius: 10px; padding: 1rem; margin: 1rem 0; }
  code, .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .88rem; overflow-wrap: anywhere; }
  .ok { color: #1a7f37; } .bad { color: #c0392b; } .warn { color: #b7791f; } .off { color: #888; }
  .row { display: flex; gap: .5rem; align-items: center; margin: .35rem 0; flex-wrap: wrap; } .row b { width: 5.5rem; }
  .row input { flex: 1; min-width: 12rem; padding: .4rem .5rem; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: inherit; }
  button { padding: .4rem .7rem; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: inherit; cursor: pointer; }
  form { display: inline-flex; gap: .4rem; margin: .3rem .4rem .3rem 0; } form input { padding: .4rem .5rem; border-radius: 6px; border: 1px solid var(--line); background: transparent; color: inherit; }
  .small { font-size: .85rem; opacity: .8; } details { margin: .4rem 0; } a { color: inherit; }
  .banner { border: 1px solid; border-radius: 6px; padding: .6rem .8rem; }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: .3rem .4rem; border-bottom: 1px solid var(--line); font-size: .9rem; }`;

function card(mcp, status, base) {
  const addresses = mcp.modes.map((mode) => {
    const url = `${base}/${mcp.id}/${mode}/mcp`;
    return `<div class="row"><b>${LABEL[mode]}</b><input class="mono" readonly value="${h(url)}" onclick="this.select()"><span class="small">${status.tools?.[mode]?.length ?? 0} tools</span></div>`;
  }).join("");
  const account = (status.account ?? []).map((a) => `<p><span class="${h(a.state)}">●</span> ${h(a.text)}</p>`).join("");
  const actions = (status.actions ?? []).map((a) => `<form method="post" action="action/${h(mcp.id)}/${h(a.name)}">${a.input ? `<input name="value" placeholder="${h(a.input)}" autocomplete="one-time-code" required>` : ""}<button>${h(a.label)}</button></form>`).join("");
  const list = (names) => names.map((n) => `<code>${h(n)}</code>`).join(", ") || "geen";
  const s = status.source ?? {};
  const state = status.running ? ["ok", "draait"] : status.error || !mcp.onDemand ? ["bad", "draait niet"] : ["off", "slaapt, start bij gebruik"];
  return `<section><h2>${h(mcp.title)} <span class="small ${state[0]}">● ${state[1]}</span></h2>
  ${status.error ? `<p class="bad">${h(status.error)}</p>` : ""}${account}${addresses}${actions}
  <details><summary class="small">Tools</summary><p class="small">Lezen: ${list(status.tools?.read ?? [])}</p>
  ${mcp.modes.includes("write") ? `<p class="small">Schrijven: ${list(status.tools?.write ?? [])}</p>` : ""}
  <p class="small">Verborgen: ${(status.withheld ?? []).map((w) => `<code>${h(w.tool)}</code> (${h(w.reason)})`).join(", ") || "geen"}</p></details>
  ${s.repo ? `<p class="small">Bron: <a href="${h(s.repo)}" target="_blank" rel="noopener">${h(s.name)}</a> van ${h(s.author)}, ${h(s.license)}${s.commit ? `, versie ${h(s.version)}, commit <code>${h(s.commit.slice(0, 7))}</code>` : ""}</p>` : ""}</section>`;
}

// Looking at the page should not keep everything awake for long.
const LOOK_MS = 30_000;

export function statusApp({ mcps, ask, oauth, origin, port, version, log }) {
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    const from = (req.socket.remoteAddress ?? "").replace(/^::ffff:/, "");
    if (!TRUSTED.has(from)) {
      log("warning", "Refused a connection to the status page", { from });
      return res.status(403).type("text/plain").send("Alleen bereikbaar via Home Assistant.");
    }
    // Another website can't press these buttons through a logged-in browser.
    if (req.method === "POST" && req.get("sec-fetch-site") === "cross-site") return res.status(403).type("text/plain").send("Geweigerd.");
    next();
  });
  app.use(express.urlencoded({ extended: false, limit: "16kb" }));

  // The result of the last button press, shown once.
  let banner = null;
  app.get("/", async (_req, res) => {
    const statuses = await Promise.all(mcps.map((mcp) => ask(mcp, "GET", "/internal/status", undefined, LOOK_MS).catch((err) => ({ running: false, error: err.message }))));
    const base = origin || `http://<adres-van-home-assistant>:${port}`;
    const rows = oauth.clients().map((c) => `<tr><td>${h(c.name || "(naamloos)")}</td><td><code>${h(c.address)}</code></td><td>${h(c.host)}</td></tr>`).join("");
    const note = banner;
    banner = null;
    res.set("Cache-Control", "no-store").type("html").send(`<!doctype html><html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Local MCP</title><style>${STYLE}</style></head><body>
<h1>Local MCP <span class="small">${h(version)}</span></h1>
${note ? `<p class="banner ${note.ok ? "ok" : "bad"}">${h(note.title)}: ${h(note.text)}</p>` : ""}
${mcps.map((mcp, i) => card(mcp, statuses[i], base)).join("") || "<p>Er staat nog geen MCP aan. Zet er een aan op het tabblad Configuratie.</p>"}
<section><h2>Gekoppelde clients</h2>${rows ? `<table><tr><th>Client</th><th>Onderdeel</th><th>Terug naar</th></tr>${rows}</table>
<form method="post" action="revoke" onsubmit="return confirm('Alle koppelingen intrekken? Je moet ze daarna opnieuw goedkeuren.')"><button>Trek alles in</button></form>` : "<p>Nog geen.</p>"}
<p class="small">Bij het koppelen vraagt de client om het <code>access_token</code> van het tabblad Configuratie. Elke koppeling geldt voor één onderdeel.</p></section>
</body></html>`);
  });
  // Relative redirects: under ingress the page has a path of its own.
  app.post("/action/:id/:name", async (req, res) => {
    const mcp = mcps.find((m) => m.id === req.params.id);
    if (!mcp) return res.sendStatus(404);
    const result = await ask(mcp, "POST", `/internal/action/${encodeURIComponent(req.params.name)}`, { value: req.body?.value })
      .catch((err) => ({ ok: false, text: err.message }));
    banner = { ...result, title: mcp.title };
    res.redirect(303, "../../");
  });
  app.post("/revoke", (_req, res) => {
    oauth.revokeAll();
    log("info", "All sign-ins were revoked from the status page");
    banner = { ok: true, title: "Koppelingen", text: "alles is ingetrokken" };
    res.redirect(303, "./");
  });
  return app;
}
