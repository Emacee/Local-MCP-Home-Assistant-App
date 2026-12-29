// For the test buttons on the status page: runs checks side by side and
// reports each one's state as it changes, so the page can show progress.
// progress(steps) gets [{ label, state, text }], state: pending, running,
// ok or bad. Returns one line for the banner, e.g. "2 van 3 werken".

/** checks: [{ label, note?, run: async () => text }]; a check that throws is bad. */
export async function checkAll(progress = () => {}, checks) {
  const steps = checks.map((c) => ({ label: c.label, state: "pending", text: c.note ?? "" }));
  const show = () => progress(steps.map((s) => ({ ...s })));
  show();
  await Promise.all(checks.map(async (check, i) => {
    steps[i] = { ...steps[i], state: "running" };
    show();
    try {
      steps[i] = { ...steps[i], state: "ok", text: String(await check.run()) };
    } catch (err) {
      steps[i] = { ...steps[i], state: "bad", text: String(err?.message ?? err) };
    }
    show();
  }));
  const good = steps.filter((s) => s.state === "ok").length;
  return `${good} van ${steps.length} ${good === 1 ? "werkt" : "werken"}`;
}

/** An answer of ask() in the shops' style → text, or a throw for an error. */
export function found(answer, what = "gevonden") {
  if (answer?.error) throw new Error(answer.error);
  const n = answer?.offers?.length ?? answer?.products?.length ?? answer?.total ?? 0;
  return n ? `werkt (${n} ${what})` : "werkt, maar vond niets";
}
