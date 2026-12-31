// A small OAuth 2.1 server (dynamic registration, PKCE, rotating refresh
// tokens) for one person: whoever knows the app's access_token may approve a
// client. Clients such as Claude and the Cloudflare MCP portal need this.
//
// Every address (/picnic/read, /picnic/write, /nlgov/read, ...) is its own
// authorization server. A registration, a code and a token belong to exactly
// one address and are useless on every other one.
//
// Grown out of oauth.mjs in Emacee's Marktplaats, Picnic and Dutch Open Data
// MCP apps.
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import express from "express";
import { escapeHtml, safeEqual } from "./util.mjs";

const ACCESS_TTL = 60 * 60 * 1000;
const REFRESH_TTL = 90 * 24 * 60 * 60 * 1000; // sliding: renewed on use
const CODE_TTL = 5 * 60 * 1000;
const MAX_CLIENTS = 200;
const MAX_REDIRECT_URIS = 10;
const MAX_URI_LENGTH = 2000;
const FORBIDDEN_SCHEMES = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:"]);
const MAX_ATTEMPTS = 8;
const ATTEMPT_WINDOW = 15 * 60 * 1000;

// Only hashes are stored: /data ends up in every Home Assistant backup.
const hash = (text) => createHash("sha256").update(text).digest("hex");
const secret = () => randomBytes(32).toString("hex");
const LABEL = { read: "lezen", write: "schrijven", all: "alle tools" };

function acceptableRedirect(uri) {
  if (typeof uri !== "string" || uri.length > MAX_URI_LENGTH) return false;
  try {
    const url = new URL(uri);
    return !url.hash && !FORBIDDEN_SCHEMES.has(url.protocol);
  } catch {
    return false;
  }
}
const redirectHost = (uri) => {
  try { const url = new URL(uri); return url.host || url.protocol; } catch { return uri; }
};

export function createOAuth({ file, accessToken, origin, find, log }) {
  const empty = () => ({ master: hash(`master:${accessToken}`), clients: {}, access: {}, refresh: {} });
  let store = empty();
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    // A different access_token revokes everything approved with the old one.
    if (saved.master === store.master) store = { ...store, ...saved };
    else log("info", "access_token changed: all earlier sign-ins are revoked");
  } catch { /* first start */ }

  function save() {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(store), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }
  function prune() {
    for (const map of [store.access, store.refresh]) {
      for (const [key, rec] of Object.entries(map)) if (rec.expires < Date.now()) delete map[key];
    }
  }
  function issue(clientId, address) {
    prune();
    const access = secret();
    const refresh = secret();
    store.access[hash(access)] = { client: clientId, address, expires: Date.now() + ACCESS_TTL };
    store.refresh[hash(refresh)] = { client: clientId, address, expires: Date.now() + REFRESH_TTL };
    save();
    return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL / 1000, refresh_token: refresh, scope: "mcp" };
  }

  const codes = new Map();
  let attempts = { count: 0, since: 0 };
  const blocked = () => Date.now() - attempts.since < ATTEMPT_WINDOW && attempts.count >= MAX_ATTEMPTS;
  function failed() {
    if (Date.now() - attempts.since >= ATTEMPT_WINDOW) attempts = { count: 0, since: Date.now() };
    attempts.count += 1;
  }

  const base = (req, ep) => `${origin(req)}/${ep.address}`;
  const resource = (req, ep) => `${base(req, ep)}/mcp`;
  const clientOf = (ep, id) => {
    const client = typeof id === "string" && Object.hasOwn(store.clients, id) ? store.clients[id] : undefined;
    return client?.address === ep.address ? client : undefined;
  };

  function page({ ep, client, redirectUri, hidden, error }) {
    const fields = Object.entries(hidden).map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v ?? "")}">`).join("");
    return `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Toegang tot ${escapeHtml(ep.title)}</title>
<style>
  :root { color-scheme: light dark; }
  body { font: 15px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 440px; margin: 3rem auto; padding: 0 1rem; }
  h1 { font-size: 1.25rem; }
  input[type=password], button { width: 100%; box-sizing: border-box; padding: .6rem; border-radius: 6px; border: 1px solid color-mix(in srgb, currentColor 35%, transparent); background: transparent; color: inherit; font-size: 1rem; }
  input[type=password] { margin: .4rem 0 1rem; font-family: ui-monospace, monospace; }
  .error { color: #c0392b; } .small { font-size: .85rem; opacity: .8; } code { overflow-wrap: anywhere; }
</style></head><body>
<h1>${escapeHtml(ep.title)}: ${LABEL[ep.mode]}</h1>
<p><strong>${escapeHtml(client.name || "Een MCP-client")}</strong> wil de ${ep.mode === "read" ? "leestools" : ep.mode === "all" ? "<strong>alle tools</strong> (lezen en schrijven)" : "<strong>schrijftools</strong>"} van ${escapeHtml(ep.title)} gebruiken. Dit geldt alleen voor dit onderdeel.</p>
<p class="small">Na goedkeuring ga je naar <code>${escapeHtml(redirectHost(redirectUri))}</code>. Ga alleen door als dat klopt.</p>
${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
<form method="post" action="authorize">${fields}
<label for="token">Toegangstoken</label>
<input type="password" id="token" name="token" autocomplete="off" autofocus required>
<button type="submit">Toegang geven</button></form>
<p class="small">Het token staat in Home Assistant bij de app Local MCP, tabblad Configuratie (<code>access_token</code>).</p>
</body></html>`;
  }

  const router = express.Router();
  const at = (req, res, next) => {
    const ep = find(req.params.id, req.params.mode);
    if (!ep) return res.status(404).json({ error: "not_found" });
    req.ep = ep;
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Referrer-Policy", "no-referrer");
    next();
  };
  const open = (_req, res, next) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.set("Access-Control-Allow-Headers", "Content-Type, Authorization, MCP-Protocol-Version");
    next();
  };

  // RFC 9728 and RFC 8414 insert /.well-known/<name> before the path; some
  // clients append it instead, so both forms are served.
  const resourcePaths = [
    "/.well-known/oauth-protected-resource/:id/:mode/mcp",
    "/:id/:mode/mcp/.well-known/oauth-protected-resource",
  ];
  const serverPaths = ["oauth-authorization-server", "openid-configuration"].flatMap((name) => [
    `/.well-known/${name}/:id/:mode`, `/:id/:mode/.well-known/${name}`,
  ]);
  router.options([...resourcePaths, ...serverPaths, "/:id/:mode/register", "/:id/:mode/token"], at, open, (_req, res) => res.sendStatus(204));
  router.get(resourcePaths, at, open, (req, res) => res.json({
    resource: resource(req, req.ep),
    resource_name: `${req.ep.title} – ${LABEL[req.ep.mode]}`,
    authorization_servers: [base(req, req.ep)],
    scopes_supported: ["mcp"],
    bearer_methods_supported: ["header"],
  }));
  router.get(serverPaths, at, open, (req, res) => {
    const b = base(req, req.ep);
    res.json({
      issuer: b,
      authorization_endpoint: `${b}/authorize`,
      token_endpoint: `${b}/token`,
      registration_endpoint: `${b}/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["mcp"],
    });
  });

  router.post("/:id/:mode/register", at, open, express.json({ limit: "64kb" }), (req, res) => {
    const uris = req.body?.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > MAX_REDIRECT_URIS || !uris.every(acceptableRedirect)) {
      return res.status(400).json({ error: "invalid_redirect_uri", error_description: `1 to ${MAX_REDIRECT_URIS} absolute URIs without a fragment` });
    }
    const ids = Object.keys(store.clients);
    if (ids.length >= MAX_CLIENTS) {
      // Registering is open to anyone, so make room among clients that were
      // never approved first; a flood can't push out a client in use.
      const live = new Set(Object.values(store.refresh).map((rec) => rec.client));
      const idle = ids.filter((id) => !live.has(id));
      const oldest = (idle.length ? idle : ids).reduce((a, b) => (store.clients[a].created <= store.clients[b].created ? a : b));
      delete store.clients[oldest];
    }
    const id = randomBytes(16).toString("hex");
    const name = typeof req.body.client_name === "string" ? req.body.client_name.slice(0, 200) : "";
    store.clients[id] = { address: req.ep.address, name, uris, created: Date.now() };
    save();
    log("info", "A client registered", { client: name, address: req.ep.address });
    res.status(201).json({
      client_id: id, client_id_issued_at: Math.floor(Date.now() / 1000), client_name: name, redirect_uris: uris,
      grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none",
    });
  });

  router.use("/:id/:mode/authorize", (_req, res, next) => {
    res.set("X-Frame-Options", "DENY");
    res.set("Content-Security-Policy", "frame-ancestors 'none'");
    res.set("Cache-Control", "no-store");
    next();
  });
  const plain = (res, text) => res.status(400).type("text/plain").send(text);
  router.get("/:id/:mode/authorize", at, (req, res) => {
    const q = req.query;
    const client = clientOf(req.ep, q.client_id);
    if (!client) return plain(res, "Onbekende client. Verwijder de koppeling in je MCP-client en voeg hem opnieuw toe.");
    if (!client.uris.includes(q.redirect_uri)) return plain(res, "redirect_uri is niet door deze client aangemeld.");
    const fail = (error) => {
      const url = new URL(q.redirect_uri);
      url.searchParams.set("error", error);
      if (typeof q.state === "string") url.searchParams.set("state", q.state);
      res.redirect(302, url.toString());
    };
    if (q.response_type !== "code") return fail("unsupported_response_type");
    if (q.code_challenge_method !== "S256" || typeof q.code_challenge !== "string" || !q.code_challenge) return fail("invalid_request");
    // RFC 8707: a client that names a resource must mean this address.
    if (q.resource !== undefined && String(q.resource).replace(/\/+$/, "") !== resource(req, req.ep)) return fail("invalid_target");
    res.type("html").send(page({
      ep: req.ep, client, redirectUri: q.redirect_uri,
      hidden: { client_id: q.client_id, redirect_uri: q.redirect_uri, state: typeof q.state === "string" ? q.state : "", code_challenge: q.code_challenge },
    }));
  });
  router.post("/:id/:mode/authorize", at, express.urlencoded({ extended: false, limit: "16kb" }), (req, res) => {
    const { client_id, redirect_uri, state, code_challenge, token } = req.body ?? {};
    const client = clientOf(req.ep, client_id);
    if (!client || !client.uris.includes(redirect_uri) || typeof code_challenge !== "string" || !code_challenge) return plain(res, "Ongeldig verzoek.");
    const again = (status, error) => res.status(status).type("html").send(page({
      ep: req.ep, client, redirectUri: redirect_uri, error, hidden: { client_id, redirect_uri, state, code_challenge },
    }));
    // Behind the tunnel all requests come from one address, so this counts
    // for everyone together. That is the safe direction for a rare action.
    if (blocked()) return again(429, "Te veel pogingen. Probeer het over een kwartier opnieuw.");
    if (typeof token !== "string" || !safeEqual(token.trim(), accessToken)) {
      failed();
      log("warning", "Wrong access token on the sign-in page", { address: req.ep.address });
      return again(401, "Dit token klopt niet.");
    }
    const code = secret();
    codes.set(code, { client: client_id, address: req.ep.address, redirect_uri, code_challenge, expires: Date.now() + CODE_TTL });
    setTimeout(() => codes.delete(code), CODE_TTL + 1000).unref();
    log("info", "A client was approved", { client: client.name, address: req.ep.address });
    const url = new URL(redirect_uri);
    url.searchParams.set("code", code);
    if (typeof state === "string" && state) url.searchParams.set("state", state);
    res.redirect(302, url.toString());
  });

  router.post("/:id/:mode/token", at, open, express.urlencoded({ extended: false, limit: "16kb" }), express.json({ limit: "16kb" }), (req, res) => {
    res.set("Cache-Control", "no-store");
    const b = req.body ?? {};
    const invalid = () => res.status(400).json({ error: "invalid_grant" });
    if (b.grant_type === "authorization_code") {
      const rec = codes.get(b.code);
      if (!rec || rec.address !== req.ep.address || rec.expires < Date.now() || rec.client !== b.client_id || rec.redirect_uri !== b.redirect_uri) return invalid();
      codes.delete(b.code); // once, also when PKCE fails
      const challenge = createHash("sha256").update(String(b.code_verifier ?? "")).digest("base64url");
      if (!clientOf(req.ep, rec.client) || !safeEqual(challenge, rec.code_challenge)) return invalid();
      return res.json(issue(rec.client, rec.address));
    }
    if (b.grant_type === "refresh_token") {
      const key = hash(String(b.refresh_token ?? ""));
      const rec = store.refresh[key];
      if (!rec || rec.address !== req.ep.address || rec.expires < Date.now() || (b.client_id && b.client_id !== rec.client) || !clientOf(req.ep, rec.client)) return invalid();
      delete store.refresh[key];
      return res.json(issue(rec.client, rec.address));
    }
    res.status(400).json({ error: "unsupported_grant_type" });
  });

  return {
    router,
    valid(token, ep) {
      const rec = store.access[hash(token)];
      return Boolean(rec) && rec.address === ep.address && rec.expires >= Date.now();
    },
    metadataUrl: (req, ep) => `${origin(req)}/.well-known/oauth-protected-resource/${ep.address}/mcp`,
    clients() {
      const live = new Set(Object.values(store.refresh).filter((r) => r.expires > Date.now()).map((r) => r.client));
      return Object.entries(store.clients).filter(([id]) => live.has(id))
        .map(([, c]) => ({ name: c.name, address: c.address, host: redirectHost(c.uris[0]), created: c.created }))
        .sort((a, b) => b.created - a.created);
    },
    revokeAll() {
      store.access = {};
      store.refresh = {};
      save();
    },
  };
}
