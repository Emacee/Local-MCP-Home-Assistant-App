// The status page inside Home Assistant (ingress only). Shows names, states
// and addresses; never a password, cookie, key or token.
import http from "node:http";
import express from "express";
import { escapeHtml as h } from "./util.mjs";

const TRUSTED = new Set(["172.30.32.2", "127.0.0.1", "::1"]); // Supervisor's ingress proxy
const LABEL = { read: "Lezen", write: "Schrijven", all: "Alles" };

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

// Buttons start a job and the card follows it, without leaving the page.
// Without scripts, the form posts and the page shows the job after a reload.
const JOB_SCRIPT = `
const box = (form) => form.parentElement.querySelector('.job[data-job="' + form.getAttribute("action") + '"]');
async function follow(el) {
  const url = el.dataset.job;
  const button = document.querySelector('form.action[action="' + url + '"] button');
  if (button) button.disabled = true;
  for (;;) {
    try {
      const r = await (await fetch(url, { headers: { accept: "application/json" }, cache: "no-store" })).json();
      el.innerHTML = r.html ?? "";
      if (!r.running) break;
    } catch { el.innerHTML = '<p class="bad">De voortgang is niet te lezen; laad de pagina opnieuw.</p>'; break; }
    await new Promise((ok) => setTimeout(ok, 1000));
  }
  if (button) button.disabled = false;
}
for (const form of document.querySelectorAll("form.action")) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const el = box(form);
    el.innerHTML = '<progress></progress> <span class="small">gestart…</span>';
    try {
      const r = await (await fetch(form.getAttribute("action"), { method: "POST", headers: { accept: "application/json" }, body: new URLSearchParams(new FormData(form)) })).json();
      el.innerHTML = r.html ?? "";
      const field = form.querySelector("input[name=value]");
      if (field) field.value = "";
      if (r.running) follow(el);
    } catch { el.innerHTML = '<p class="bad">Kon de actie niet starten.</p>'; }
  });
}
for (const el of document.querySelectorAll(".job[data-running]")) follow(el);
`;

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
  progress { width: min(18rem, 60%); vertical-align: middle; } .steps { list-style: none; padding: 0; margin: .3rem 0; } .steps li { margin: .15rem 0; }
  .job p { margin: .3rem 0; } .spin { display: inline-block; animation: spin 1s linear infinite; } @keyframes spin { to { transform: rotate(360deg); } }
  table { border-collapse: collapse; width: 100%; } td, th { text-align: left; padding: .3rem .4rem; border-bottom: 1px solid var(--line); font-size: .9rem; }`;

const ICON = { pending: ["off", "○"], running: ["warn spin", "◌"], ok: ["ok", "✓"], bad: ["bad", "✗"] };
const clock = (ms) => new Date(ms).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", timeZone: process.env.TZ || "Europe/Amsterdam" });

/** The progress of an action's last job: a bar, a line per step, the result. */
export function jobHtml(job) {
  if (!job) return "";
  const steps = job.steps ?? [];
  const settled = steps.filter((st) => st.state === "ok" || st.state === "bad").length;
  const bar = job.running
    ? (steps.length ? `<progress max="${steps.length}" value="${settled}"></progress> <span class="small">${settled} van ${steps.length}</span>` : `<progress></progress> <span class="small">bezig…</span>`)
    : "";
  const lines = steps.map((st) => `<li><span class="${ICON[st.state][0]}">${ICON[st.state][1]}</span> <b>${h(st.label)}</b>${st.text ? ` <span class="small">${h(st.text)}</span>` : ""}</li>`).join("");
  // Some steps failed: the job ran, but not everything works.
  const failed = steps.filter((st) => st.state === "bad").length;
  const tone = !job.ok || (steps.length && failed === steps.length) ? ["bad", "✗"] : failed ? ["warn", "!"] : ["ok", "✓"];
  const result = job.running ? "" : `<p class="${tone[0]}">${tone[1]} ${h(job.text || (job.ok ? "klaar" : "mislukt"))} <span class="small">(${h(clock(job.finished))})</span></p>`;
  return `${bar}${lines ? `<ul class="steps">${lines}</ul>` : ""}${result}`;
}

function card(mcp, status, base) {
  const addresses = mcp.modes.map((mode) => {
    const url = `${base}/${mcp.id}/${mode}/mcp`;
    return `<div class="row"><b>${LABEL[mode]}</b><input class="mono" readonly value="${h(url)}" onclick="this.select()"><span class="small">${status.tools?.[mode]?.length ?? 0} tools</span></div>`;
  }).join("");
  const account = (status.account ?? []).map((a) => `<p><span class="${h(a.state)}">●</span> ${h(a.text)}</p>`).join("");
  const actions = (status.actions ?? []).map((a) => `<form class="action" method="post" action="action/${h(mcp.id)}/${h(a.name)}">${a.input ? `<input name="value" placeholder="${h(a.input)}" autocomplete="one-time-code" required>` : ""}<button${a.job?.running ? " disabled" : ""}>${h(a.label)}</button></form>`).join("");
  const jobs = (status.actions ?? []).map((a) => `<div class="job" data-job="action/${h(mcp.id)}/${h(a.name)}"${a.job?.running ? ' data-running="1"' : ""}>${jobHtml(a.job)}</div>`).join("");
  const logins = (status.logins ?? []).map((l) => `<a href="login/${h(mcp.id)}/${h(l.id)}/"><button type="button">Inloggen bij ${h(l.label)}</button></a>
  <form method="post" action="login/${h(mcp.id)}/${h(l.id)}/forget" onsubmit="return confirm('De bewaarde sessie van ${h(l.label)} vergeten?')"><button class="small">Vergeet sessie</button></form>`).join("");
  const list = (names) => names.map((n) => `<code>${h(n)}</code>`).join(", ") || "geen";
  const s = status.source ?? {};
  const state = status.running ? ["ok", "draait"] : status.error || !mcp.onDemand ? ["bad", "draait niet"] : ["off", "slaapt, start bij gebruik"];
  return `<section><h2>${h(mcp.title)} <span class="small ${state[0]}">● ${state[1]}</span></h2>
  ${status.error ? `<p class="bad">${h(status.error)}</p>` : ""}${account}${addresses}${actions}${jobs}${logins}
  <details><summary class="small">Tools</summary>${mcp.modes.includes("all") ? `<p class="small">Alles: ${list(status.tools?.all ?? [])}</p>` : ""}
  ${mcp.modes.includes("read") ? `<p class="small">Lezen: ${list(status.tools?.read ?? [])}</p>` : ""}
  ${mcp.modes.includes("write") ? `<p class="small">Schrijven: ${list(status.tools?.write ?? [])}</p>` : ""}
  <p class="small">Verborgen: ${(status.withheld ?? []).map((w) => `<code>${h(w.tool)}</code> (${h(w.reason)})`).join(", ") || "geen"}</p></details>
  ${s.repo ? `<p class="small">Bron: <a href="${h(s.repo)}" target="_blank" rel="noopener">${h(s.name)}</a> van ${h(s.author)}, ${h(s.license)}${s.commit ? `, versie ${h(s.version)}, commit <code>${h(s.commit.slice(0, 7))}</code>` : ""}</p>` : ""}</section>`;
}

/** The page with the live picture of the browser. */
function loginPage(title) {
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Inloggen</title><style>${STYLE}
  body { max-width: 1060px; } #screen { width: 100%; max-width: 1024px; border: 1px solid var(--line); border-radius: 6px; cursor: pointer; display: block; outline: none; }
  #screen:focus { border-color: #1a7f37; } .bar { display: flex; gap: .4rem; flex-wrap: wrap; margin: .5rem 0; align-items: center; } .bar input { flex: 1; min-width: 14rem; }
</style></head><body>
<h1>${h(title)}: inloggen</h1>
<p class="small">Dit is de browser van ${h(title)} in de app Local MCP Browser. Klik in het beeld en typ, of typ in het vak eronder. Log in zoals je gewend bent en druk daarna op <b>Klaar</b>: de sessie wordt dan bewaard in de map van ${h(title)} en niemand anders krijgt hem te zien.</p>
<img id="screen" tabindex="0" alt="De browser laadt…">
<div class="bar"><input id="text" placeholder="Tekst om te typen, bijvoorbeeld je e-mailadres" autocomplete="off"><button data-send>Typ</button>
<button data-key="Tab">Tab</button><button data-key="Backspace">⌫</button><button data-key="Enter">Enter</button>
<button data-do="back">Terug</button><button data-do="reload">Vernieuw</button></div>
<div class="bar"><button id="finish"><b>Klaar, bewaar de sessie</b></button><button id="cancel">Annuleren</button><span id="note" class="small"></span></div>
<p class="small mono" id="url"></p>
<script>
const screen = document.getElementById("screen"), note = document.getElementById("note");
let size = { width: 1024, height: 720 }, busy = false;
const post = (verb, body) => fetch(verb, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const send = (event) => post("input", { event }).then((r) => { if (!r.ok) note.textContent = r.text; });
async function tick() {
  if (busy) return; busy = true;
  try {
    const r = await post("frame");
    if (r.closed) { note.textContent = "Het venster is gesloten."; clearInterval(timer); return; }
    if (r.frame) screen.src = "data:image/jpeg;base64," + r.frame;
    if (r.width) size = { width: r.width, height: r.height };
    document.getElementById("url").textContent = r.url ?? "";
  } catch { note.textContent = "Geen verbinding"; } finally { busy = false; }
}
const timer = setInterval(tick, 500); tick();
screen.addEventListener("click", (e) => {
  const box = screen.getBoundingClientRect();
  send({ type: "click", x: (e.clientX - box.left) * size.width / box.width, y: (e.clientY - box.top) * size.height / box.height });
  screen.focus();
});
screen.addEventListener("wheel", (e) => { e.preventDefault(); const box = screen.getBoundingClientRect(); send({ type: "scroll", x: (e.clientX - box.left) * size.width / box.width, y: (e.clientY - box.top) * size.height / box.height, dy: e.deltaY }); }, { passive: false });
const special = ["Enter", "Tab", "Backspace", "Escape", "ArrowDown", "ArrowUp"];
screen.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (special.includes(e.key)) { e.preventDefault(); send({ type: "key", key: e.key }); }
  else if (e.key.length === 1) { e.preventDefault(); send({ type: "text", text: e.key }); }
});
screen.addEventListener("paste", (e) => { const t = e.clipboardData.getData("text"); if (t) send({ type: "text", text: t }); e.preventDefault(); });
document.querySelector("[data-send]").onclick = () => { const f = document.getElementById("text"); if (f.value) send({ type: "text", text: f.value }); f.value = ""; screen.focus(); };
document.getElementById("text").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); document.querySelector("[data-send]").click(); } });
for (const b of document.querySelectorAll("[data-key]")) b.onclick = () => send({ type: "key", key: b.dataset.key });
for (const b of document.querySelectorAll("[data-do]")) b.onclick = () => send({ type: b.dataset.do });
document.getElementById("finish").onclick = async () => {
  note.textContent = "Bewaren…";
  const r = await post("finish");
  if (r.ok) location.href = r.next ?? "../../../"; else note.textContent = r.text;
};
document.getElementById("cancel").onclick = async () => { const r = await post("cancel"); location.href = r.next ?? "../../../"; };
</script></body></html>`;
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
<script>${JOB_SCRIPT}</script>
</body></html>`);
  });
  // Signing in in the MCP's own browser (core/login.mjs). The page shows a
  // live picture of it; clicks and typing go to the browser.
  const loginMcp = (req, res) => {
    const mcp = mcps.find((m) => m.id === req.params.id);
    if (!mcp || !/^[a-z0-9_-]{1,32}$/.test(req.params.site)) { res.sendStatus(404); return null; }
    return mcp;
  };
  const relay = (mcp, req, verb, body) => ask(mcp, "POST", `/internal/login/${req.params.site}/${verb}`, body ?? {}, LOOK_MS)
    .catch((err) => ({ ok: false, text: err.message }));
  app.get("/login/:id/:site/", async (req, res) => {
    const mcp = loginMcp(req, res);
    if (!mcp) return;
    const started = await relay(mcp, req, "start");
    if (!started.ok) {
      banner = { ok: false, title: mcp.title, text: started.text };
      return res.redirect(303, "../../../");
    }
    res.set("Cache-Control", "no-store").type("html").send(loginPage(mcp.title));
  });
  app.post("/login/:id/:site/frame", async (req, res) => {
    const mcp = loginMcp(req, res);
    if (mcp) res.set("Cache-Control", "no-store").json(await relay(mcp, req, "frame"));
  });
  app.post("/login/:id/:site/input", express.json({ limit: "4kb" }), async (req, res) => {
    const mcp = loginMcp(req, res);
    if (mcp) res.json(await relay(mcp, req, "input", { event: req.body?.event }));
  });
  for (const verb of ["finish", "cancel", "forget"]) {
    app.post(`/login/:id/:site/${verb}`, async (req, res) => {
      const mcp = loginMcp(req, res);
      if (!mcp) return;
      const result = await relay(mcp, req, verb);
      if (verb === "finish" && !result.ok) return res.json(result); // stays on the page
      banner = verb === "cancel" ? null : { ok: result.ok, text: result.text ?? "", title: mcp.title };
      // Back to the status page, three levels up from login/<id>/<site>/<verb>.
      if (req.get("accept")?.includes("application/json")) return res.json({ ...result, next: "../../../" });
      res.redirect(303, "../../../");
    });
  }
  // Relative redirects: under ingress the page has a path of its own.
  // A button starts a job in the MCP; its card shows the progress.
  const job = (mcp, result) => (result.job ? { running: result.job.running, html: jobHtml(result.job) }
    : { running: false, html: jobHtml({ running: false, ok: false, text: result.text ?? "geen antwoord", finished: Date.now() }) });
  app.post("/action/:id/:name", async (req, res) => {
    const mcp = mcps.find((m) => m.id === req.params.id);
    if (!mcp) return res.sendStatus(404);
    const result = await ask(mcp, "POST", `/internal/action/${encodeURIComponent(req.params.name)}`, { value: req.body?.value })
      .catch((err) => ({ ok: false, text: err.message }));
    if (req.get("accept")?.includes("application/json")) return res.set("Cache-Control", "no-store").json(job(mcp, result));
    if (!result.job) banner = { ...result, title: mcp.title };
    res.redirect(303, "../../");
  });
  app.get("/action/:id/:name", async (req, res) => {
    const mcp = mcps.find((m) => m.id === req.params.id);
    if (!mcp) return res.sendStatus(404);
    const result = await ask(mcp, "GET", `/internal/action/${encodeURIComponent(req.params.name)}`)
      .catch((err) => ({ ok: false, text: err.message }));
    res.set("Cache-Control", "no-store").json(result.job === null ? { running: false, html: "" } : job(mcp, result));
  });
  app.post("/revoke", (_req, res) => {
    oauth.revokeAll();
    log("info", "All sign-ins were revoked from the status page");
    banner = { ok: true, title: "Koppelingen", text: "alles is ingetrokken" };
    res.redirect(303, "./");
  });
  return app;
}
