// Lets MCPs sleep. Runs in the front, which sees every request: it asks main
// to start an MCP when a request comes in, and to stop it after a quiet time.
//
// A stopping MCP is never handed a new request; that request waits until the
// old process is gone and then wakes a new one.

export function createSleep({ mcps, idleMs, send, log }) {
  const states = new Map(mcps.filter((m) => m.onDemand).map((m) => [m.id, { state: "asleep", active: 0, until: 0, timer: null, gone: null, onGone: null }]));

  function sleep(id, s) {
    if (s.active || s.state !== "awake") return;
    s.state = "stopping";
    s.gone = new Promise((resolve) => { s.onGone = resolve; });
    log("debug", "Going to sleep", { mcp: id });
    send({ sleep: id });
  }

  async function wake(id, s) {
    while (s.state === "stopping") await s.gone;
    if (s.state === "awake") return;
    s.state = "awake";
    log("debug", "Waking up", { mcp: id });
    send({ wake: id });
  }

  return {
    /**
     * Keeps an MCP awake until release() is called, and `lingerMs` after that.
     * `ready` resolves once its process has been started.
     */
    hold(id, lingerMs = idleMs) {
      const s = states.get(id);
      if (!s) return { ready: Promise.resolve(), release() {} };
      s.active += 1;
      clearTimeout(s.timer);
      let released = false;
      return {
        ready: wake(id, s),
        release() {
          if (released) return;
          released = true;
          s.active -= 1;
          s.until = Math.max(s.until, Date.now() + lingerMs);
          if (s.active) return;
          clearTimeout(s.timer);
          s.timer = setTimeout(() => sleep(id, s), s.until - Date.now());
        },
      };
    },
    /** main says that every process of this MCP has ended. */
    ended(id) {
      const s = states.get(id);
      if (s?.state !== "stopping") return;
      s.state = "asleep";
      s.until = 0;
      s.onGone();
    },
  };
}
