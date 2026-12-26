// Small helpers shared by the three kinds of process (main, front, worker).
import { timingSafeEqual } from "node:crypto";

// For every Node process here, also of an MCP. The default keeps up to 48 MB of short-lived
// data around for speed that these small servers don't need.
export const NODE_OPTIONS = "--max-semi-space-size=1";

const LEVELS = { debug: 0, info: 1, warning: 2, error: 3 };

/** JSON lines on stderr. `redact` removes secrets from everything written. */
export function createLog(source, level = "info", redact = (text) => text) {
  return (severity, msg, extra) => {
    if ((LEVELS[severity] ?? 1) < (LEVELS[level] ?? 1)) return;
    const line = JSON.stringify({ time: new Date().toISOString(), level: severity, source, msg, ...extra });
    process.stderr.write(`${redact(line)}\n`);
  };
}

/** Replaces every given secret (and its JSON-escaped form) in a text. */
export function createRedact(secrets) {
  const needles = [...new Set(secrets.flatMap((s) => [String(s), JSON.stringify(String(s)).slice(1, -1)]))]
    .filter((s) => s.length >= 6)
    .sort((a, b) => b.length - a.length);
  return (text) => needles.reduce((out, needle) => out.split(needle).join("••••"), String(text));
}

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Reads the JSON this process was started with. Never through argv or env. */
export async function readStdinJson() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/** source.yaml is flat "key: value"; no YAML library needed. */
export function parseSource(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const m = /^([a-z_]+):\s*(.*?)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^"(.*)"$/, "$1");
  }
  return out;
}

const UPPER = new Set("bag brk bro brp bwb cbs cvdr dnb dso duo ecli eu eurlex iv3 knmi lido ndw ned ngr nl ns nza ori pdok rce rdw rio rivm rvo scp wodc".split(" "));
/**
 * "Fli (vluchten) · Search Flights". Clients show a tool's title instead of its
 * name, and many sources give none or leave out the service, so every title
 * starts with the MCP it belongs to.
 */
export function toolTitle(mcp, tool) {
  const own = tool.title || tool.annotations?.title;
  const words = tool.name.replace(new RegExp(`^${mcp.id}_`), "").split("_").map((w) => (UPPER.has(w) ? w.toUpperCase() : w)).join(" ");
  return `${mcp.label ?? mcp.title} · ${own || words.charAt(0).toUpperCase() + words.slice(1)}`;
}
