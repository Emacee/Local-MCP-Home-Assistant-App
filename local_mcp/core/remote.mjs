// The counterpart of upstream.mjs for an MCP server that already runs
// elsewhere and speaks Streamable HTTP, such as the Home Assistant MCP Server
// app. Nothing is started: every connection is one HTTP client.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const REQUEST_TIMEOUT_MS = 120_000;
const RETRY_AFTER_FAILURE_MS = 10_000;

export function createRemote({ url, describe = (u) => u, log, onConnect }) {
  let connecting = null;
  let current = null;
  let lastFailure = { at: 0, error: null };

  async function open() {
    if (!url) throw new Error("Geen adres ingesteld");
    let target;
    try { target = new URL(url); } catch { throw new Error("Het adres is geen geldige URL"); }
    const client = new Client({ name: "local-mcp", version: "1.0.0" });
    client.onclose = () => { if (current === client) current = null; };
    try {
      await client.connect(new StreamableHTTPClientTransport(target), { timeout: 30_000 });
      await onConnect?.(client);
    } catch (err) {
      await client.close().catch(() => undefined);
      throw new Error(`${describe(url)} antwoordt niet als MCP-server (${String(err?.message ?? err).split("\n")[0]})`, { cause: err });
    }
    current = client;
    return client;
  }

  function connect() {
    if (current) return Promise.resolve(current);
    if (connecting) return connecting;
    if (Date.now() - lastFailure.at < RETRY_AFTER_FAILURE_MS) return Promise.reject(lastFailure.error);
    connecting = open()
      .catch((err) => {
        lastFailure = { at: Date.now(), error: err };
        log("error", "The MCP server could not be reached", { err: String(err) });
        throw err;
      })
      .finally(() => { connecting = null; });
    return connecting;
  }

  return {
    connect,
    async request(request, schema, { signal } = {}) {
      try {
        return await (await connect()).request(request, schema, { signal, timeout: REQUEST_TIMEOUT_MS });
      } catch (err) {
        // A restart of the other app ends its sessions: start a new one next time.
        if (!signal?.aborted) await this.close();
        throw err;
      }
    },
    running: () => current !== null,
    async close() {
      const client = current;
      current = null;
      await client?.close().catch(() => undefined);
    },
  };
}
