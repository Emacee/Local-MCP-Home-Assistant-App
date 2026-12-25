// Cleans up a pasted Cookie header and explains what is wrong with it.
const SESSION_COOKIE = "MpSession";

/** @returns {{ value: string, problem: string }} problem is "" when usable */
export function readCookie(raw) {
  const value = String(raw ?? "")
    .replace(/\s*[\r\n]+\s*/g, " ")
    .trim()
    .replace(/^cookie\s*:\s*/i, "")
    .replace(/^(['"])(.*)\1$/, "$2")
    .trim();
  if (!value) return { value: "", problem: "" };
  if (/[^\x20-\x7e]/.test(value)) {
    // Firefox shortens long headers with "…" unless "Raw" is switched on.
    return { value: "", problem: "De cookie bevat vreemde tekens en is waarschijnlijk afgekapt bij het kopiëren. Kopieer de volledige waarde." };
  }
  if (!value.split(";").some((part) => part.trim().startsWith(`${SESSION_COOKIE}=`))) {
    return { value: "", problem: `Er staat geen ${SESSION_COOKIE} in de cookie. Log eerst in op de site en kopieer daarna de volledige Cookie-header.` };
  }
  return { value, problem: "" };
}
