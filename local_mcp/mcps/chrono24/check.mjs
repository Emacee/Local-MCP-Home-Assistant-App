// See browser.mjs: Cloudflare first answers 403 (or 503) with its check, and
// once it passes, the page reloads with the real one. goto here waits for
// that and returns the answer of the last navigation, so the source doesn't
// throw the good page away as "HTTP 403". Apart from browser.mjs so it can be
// tested without a browser.
const CHECK_MS = Number(process.env.CHECK_MS ?? 30_000);
const CHECK_TITLE = /just a moment|een moment geduld|attention required|checking your browser|verifying you are human/i;

/** Whether the page still shows Cloudflare's check (runs in the page). */
const checking = () => {
  const title = document.title.toLowerCase();
  return /just a moment|een moment geduld|attention required|checking your browser|verifying you are human/.test(title)
    || Boolean(document.querySelector("#challenge-form, #challenge-container, #cf-challenge-container, iframe[src*='challenges.cloudflare.com']"));
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Makes goto give the status of the page as it ends up, not of Cloudflare's check. */
export function patchPage(page) {
  if (page.__checked) return page;
  page.__checked = true;
  let last = null; // the last answer to a navigation of the main frame
  page.on("response", (res) => {
    try { if (res.request().isNavigationRequest() && res.frame() === page.mainFrame()) last = res; } catch { /* a closed page */ }
  });
  const goto = page.goto.bind(page);
  page.goto = async (url, options) => {
    last = null;
    const first = await goto(url, options);
    if (!first || ![403, 503].includes(first.status())) return first;
    const until = Date.now() + CHECK_MS;
    while (Date.now() < until) {
      await sleep(1_000);
      let still;
      try { still = await page.evaluate(checking); } catch { continue; } // it navigated meanwhile
      if (!still && last && last !== first && last.status() < 400) return last;
      if (!still && !CHECK_TITLE.test(await page.title().catch(() => ""))) break;
    }
    return last && last.status() < 400 ? last : first;
  };
  return page;
}
