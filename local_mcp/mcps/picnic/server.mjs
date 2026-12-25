// Starts mcp-picnic over stdio with its login under control. Bundled together
// with the source during the build (see build.sh); the source is not changed.
//
// Why not its own entry point: that one exits when a login fails and makes
// every tool call try to log in again, so one wrong password would become a
// series of failed logins at Picnic. Here a login happens once at the start
// and after that only from the status page in Home Assistant.
import { createHash } from "node:crypto";
import fs from "node:fs";
import { toolRegistry } from "../src/tools/index.ts";
import { StdioServer } from "../src/transports/stdio.ts";
import {
  getPicnicClient, initializePicnicClient, resetPicnicClient, saveSession, verifyPicnic2FACode,
} from "../src/utils/picnic-client.ts";
import { installFetchProxy } from "../src/utils/proxy.ts";

const EMAIL = process.env.PICNIC_USERNAME ?? "";
const PASSWORD = process.env.PICNIC_PASSWORD ?? "";
const COUNTRY = process.env.PICNIC_COUNTRY_CODE ?? "NL";
const SESSION_FILE = process.env.PICNIC_SESSION_FILE;
const OWNER_FILE = `${SESSION_FILE}.owner`;

const LABEL = {
  starting: "bezig met starten",
  not_configured: "vul e-mail en wachtwoord in op het tabblad Configuratie",
  logging_in: "bezig met inloggen",
  ready: "ingelogd",
  needs_2fa: "wacht op een 2FA-code",
  failed: "inloggen mislukt",
};
let state = "starting";
let detail = "";
let loggingIn = null;
let lastCodeAt = 0;

const setState = (next, text = "") => { state = next; detail = text; console.error(`Picnic: ${LABEL[next]} ${text}`); };
const errorText = (err) => {
  const text = err?.message ?? String(err);
  return PASSWORD ? text.split(PASSWORD).join("••••") : text;
};
const is2fa = (err) => /2fa|mfa|second[_ ]factor|otp|verif/i.test(`${err?.message ?? ""} ${err?.code ?? ""} ${err?.type ?? ""}`);

// A saved session belongs to one account; drop it when the owner switches.
const owner = createHash("sha256").update(`${EMAIL.toLowerCase()}|${COUNTRY}`).digest("hex");
function dropForeignSession() {
  let saved = "";
  try { saved = fs.readFileSync(OWNER_FILE, "utf8").trim(); } catch { /* none yet */ }
  if (saved !== owner) fs.rmSync(SESSION_FILE, { force: true });
}

async function confirm() {
  try {
    await getPicnicClient().cart.getCart();
  } catch (err) {
    if (is2fa(err) || [401, 403].includes(err?.status ?? err?.statusCode)) setState("needs_2fa");
    else setState("failed", errorText(err));
    return false;
  }
  await saveSession().catch(() => undefined);
  fs.writeFileSync(OWNER_FILE, owner, { mode: 0o600 });
  setState("ready");
  return true;
}

function login(fresh = false) {
  loggingIn ??= (async () => {
    if (!EMAIL || !PASSWORD) return setState("not_configured");
    setState("logging_in");
    try {
      if (fresh) await resetPicnicClient();
      dropForeignSession();
      await initializePicnicClient();
    } catch (err) {
      return setState(is2fa(err) ? "needs_2fa" : "failed", errorText(err));
    }
    await confirm();
  })().finally(() => { loggingIn = null; });
  return loggingIn;
}

const describe = () => `${LABEL[state]}${detail ? `: ${detail}` : ""}`;
const HUB = {
  hub_status: () => JSON.stringify({
    state: state === "ready" ? "ok" : state === "failed" ? "bad" : state === "not_configured" ? "off" : "warn",
    text: describe(),
  }),
  async hub_relogin() {
    await login(true);
    return describe();
  },
  async hub_send_2fa() {
    if (Date.now() - lastCodeAt < 60_000) throw new Error("Er is net al een code verstuurd; wacht een minuut.");
    if (state !== "needs_2fa") await login(true);
    if (state !== "needs_2fa") return describe();
    lastCodeAt = Date.now();
    await getPicnicClient().auth.generate2FACode("SMS").catch((err) => {
      // Picnic answers with an empty body, which the library reports as a
      // JSON error although the code was sent.
      if (!(err instanceof SyntaxError)) throw err;
    });
    return "Code aangevraagd; kijk in je sms.";
  },
  async hub_verify_2fa({ code }) {
    const digits = String(code ?? "").replace(/\s+/g, "");
    if (!/^\d{4,8}$/.test(digits)) throw new Error("Dat lijkt geen geldige code.");
    await verifyPicnic2FACode(digits);
    await confirm();
    return describe();
  },
};

const answer = (text, isError = false) => ({ content: [{ type: "text", text }], isError });
const original = toolRegistry.executeTool.bind(toolRegistry);
toolRegistry.executeTool = async (name, args) => {
  if (Object.hasOwn(HUB, name)) {
    try { return answer(await HUB[name](args ?? {})); } catch (err) { return answer(errorText(err), true); }
  }
  if (loggingIn) await loggingIn;
  if (state !== "ready") {
    return answer(`Picnic is not available right now (${describe()}). The owner can fix this on the Local MCP page in Home Assistant.`, true);
  }
  return original(name, args);
};

await installFetchProxy();
await new StdioServer().start();
process.stdin.on("end", () => process.exit(0));
login();
