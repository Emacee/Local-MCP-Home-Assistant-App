// A small client for the Chrome DevTools Protocol, for MCPs that use a
// Chromium of the Local MCP Browser app. No package: Node's own WebSocket.
// Each MCP has a Chromium of its own there (browser/gateway.mjs), and each
// page here gets a context of its own, with only the cookies given to it.

const CALL_TIMEOUT_MS = 30_000;

/** The browser settings that main passes to an MCP with `browser: true`. */
export function browserEndpoint(browser) {
  const url = String(browser?.url ?? "").replace(/\/+$/, "");
  const token = String(browser?.token ?? "");
  if (!url || !token) throw new Error("Geen browser: installeer en start de app Local MCP Browser");
  return `${url}/${encodeURIComponent(token)}`;
}

/** Connects to the MCP's own Chromium. */
export async function connect(browser) {
  const base = browserEndpoint(browser);
  let version;
  try {
    const res = await fetch(`${base}/json/version`, { signal: AbortSignal.timeout(30_000) });
    if (res.status === 401) throw new Error("de browser-app weigert de sleutel; maak browser_token leeg en start Local MCP opnieuw");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    version = await res.json();
  } catch (err) {
    if (/browser_token/.test(err.message)) throw err;
    throw new Error(`De browser-app antwoordt niet (${err.cause?.code ?? err.message}); staat Local MCP Browser aan?`);
  }
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error("De browser-app weigert de verbinding"));
  });
  return new Browser(ws, version);
}

class Browser {
  constructor(ws, version) {
    this.ws = ws;
    this.version = version;
    this.next = 1;
    this.pending = new Map();
    this.listeners = new Map(); // "sessionId method" → Set(fn)
    this.closed = false;
    ws.onmessage = (event) => this.receive(JSON.parse(event.data));
    ws.onclose = () => {
      this.closed = true;
      for (const { reject } of this.pending.values()) reject(new Error("De verbinding met de browser is verbroken"));
      this.pending.clear();
    };
  }

  receive(msg) {
    if (msg.id) {
      const call = this.pending.get(msg.id);
      if (!call) return;
      this.pending.delete(msg.id);
      clearTimeout(call.timer);
      if (msg.error) call.reject(new Error(`${call.method}: ${msg.error.message}`));
      else call.resolve(msg.result);
      return;
    }
    for (const fn of this.listeners.get(`${msg.sessionId ?? ""} ${msg.method}`) ?? []) fn(msg.params);
  }

  send(method, params = {}, sessionId, timeoutMs = CALL_TIMEOUT_MS) {
    if (this.closed) return Promise.reject(new Error("De verbinding met de browser is verbroken"));
    const id = this.next++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method}: geen antwoord van de browser`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  on(sessionId, method, fn) {
    const key = `${sessionId ?? ""} ${method}`;
    if (!this.listeners.has(key)) this.listeners.set(key, new Set());
    this.listeners.get(key).add(fn);
    return () => this.listeners.get(key)?.delete(fn);
  }

  /** A page in a fresh context: no cookies but `cookies`. */
  async newPage({ cookies = [], width = 1280, height = 800 } = {}) {
    const { browserContextId } = await this.send("Target.createBrowserContext", { disposeOnDetach: true });
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true });
    const page = new Page(this, { browserContextId, targetId, sessionId, width, height });
    await page.setup(cookies);
    return page;
  }

  close() {
    this.closed = true;
    try { this.ws.close(); } catch { /* gone */ }
  }
}

class Page {
  constructor(browser, ids) {
    Object.assign(this, ids);
    this.browser = browser;
  }

  send(method, params, timeoutMs) {
    return this.browser.send(method, params, this.sessionId, timeoutMs);
  }

  async setup(cookies) {
    await Promise.all([this.send("Page.enable"), this.send("Network.enable"), this.send("Runtime.enable")]);
    // Headless Chromium says so in its user agent; a real browser doesn't.
    const ua = String(this.browser.version["User-Agent"] ?? "").replace("HeadlessChrome", "Chrome");
    if (ua) await this.send("Emulation.setUserAgentOverride", { userAgent: ua, acceptLanguage: "nl-NL,nl;q=0.9,en;q=0.8" });
    await this.send("Emulation.setDeviceMetricsOverride", { width: this.width, height: this.height, deviceScaleFactor: 1, mobile: false });
    if (cookies.length) await this.send("Network.setCookies", { cookies });
  }

  /** Opens `url` and waits for the page to load, plus `settleMs` for its scripts. */
  async goto(url, { timeoutMs = 45_000, settleMs = 1_500 } = {}) {
    const loaded = this.waitFor("Page.loadEventFired", timeoutMs);
    const result = await this.send("Page.navigate", { url }, timeoutMs);
    if (result.errorText) {
      loaded.catch(() => undefined);
      throw new Error(`de pagina opent niet (${result.errorText})`);
    }
    await loaded;
    if (settleMs) await new Promise((r) => setTimeout(r, settleMs));
  }

  waitFor(method, timeoutMs) {
    return new Promise((resolve, reject) => {
      const off = this.browser.on(this.sessionId, method, (params) => { clearTimeout(timer); off(); resolve(params); });
      const timer = setTimeout(() => { off(); reject(new Error("de pagina laadt niet op tijd")); }, timeoutMs);
    });
  }

  /** The value of a JavaScript expression in the page. */
  async evaluate(expression, timeoutMs) {
    const { result, exceptionDetails } = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, timeoutMs);
    if (exceptionDetails) throw new Error(`script: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    return result.value;
  }

  url() { return this.evaluate("location.href"); }

  /** The cookies of this page's context for these addresses. */
  async cookies(urls) {
    return (await this.send("Network.getCookies", urls ? { urls } : {})).cookies;
  }

  /** Live pictures of the page: onFrame(base64 jpeg). Returns a stop function. */
  async screencast(onFrame) {
    const off = this.browser.on(this.sessionId, "Page.screencastFrame", ({ data, sessionId }) => {
      onFrame(data);
      this.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
    });
    await this.send("Page.startScreencast", { format: "jpeg", quality: 60, maxWidth: this.width, maxHeight: this.height });
    return async () => { off(); await this.send("Page.stopScreencast").catch(() => undefined); };
  }

  /** One event from the person looking at the screencast. */
  async input(event) {
    const x = Math.max(0, Math.min(this.width, Number(event.x) || 0));
    const y = Math.max(0, Math.min(this.height, Number(event.y) || 0));
    if (event.type === "click") {
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
        await this.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
      }
    } else if (event.type === "scroll") {
      await this.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: Math.max(-2000, Math.min(2000, Number(event.dy) || 0)) });
    } else if (event.type === "text") {
      await this.send("Input.insertText", { text: String(event.text ?? "").slice(0, 500) });
    } else if (event.type === "key" && Object.hasOwn(KEYS, event.key)) {
      const key = KEYS[event.key];
      await this.send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
      await this.send("Input.dispatchKeyEvent", { type: "keyUp", ...key, text: undefined });
    } else if (event.type === "back") {
      await this.evaluate("history.back()").catch(() => undefined);
    } else if (event.type === "reload") {
      await this.send("Page.reload");
    }
  }

  async close() {
    await this.browser.send("Target.disposeBrowserContext", { browserContextId: this.browserContextId }).catch(() => undefined);
  }
}

const KEYS = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
};
