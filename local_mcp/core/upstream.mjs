// Runs one MCP server from its source as a child process and talks to it over
// stdio, so it opens no port of its own. The child runs as the same user as
// its worker and gets only the environment listed here.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { NODE_OPTIONS } from "./util.mjs";

const REQUEST_TIMEOUT_MS = 120_000;
const RETRY_AFTER_FAILURE_MS = 10_000;

export function createUpstream({ command, args = [], env, home, log, onConnect }) {
  let connecting = null;
  let current = null;
  let lastFailure = { at: 0, error: null };

  async function startProcess() {
    const transport = new StdioClientTransport({
      command,
      args,
      env: {
        PATH: process.env.PATH ?? "", HOME: home, TMPDIR: process.env.TMPDIR ?? home, NODE_ENV: "production", NODE_OPTIONS,
        ...(process.env.NODE_EXTRA_CA_CERTS ? { NODE_EXTRA_CA_CERTS: process.env.NODE_EXTRA_CA_CERTS } : {}),
        ...env,
      },
      cwd: home,
      stderr: "pipe",
    });
    transport.stderr?.on("data", (chunk) => {
      for (const line of String(chunk).split("\n")) if (line.trim()) log("debug", "upstream", { line });
    });
    const client = new Client({ name: "local-mcp", version: "1.0.0" });
    client.onclose = () => {
      if (current !== client) return;
      current = null;
      log("warning", "The MCP server stopped; it starts again on the next request");
    };
    try {
      await client.connect(transport, { timeout: 60_000 });
      await onConnect?.(client);
    } catch (err) {
      await client.close().catch(() => undefined);
      throw err;
    }
    current = client;
    return client;
  }

  function connect() {
    if (current) return Promise.resolve(current);
    if (connecting) return connecting;
    if (Date.now() - lastFailure.at < RETRY_AFTER_FAILURE_MS) return Promise.reject(lastFailure.error);
    connecting = startProcess()
      .catch((err) => {
        lastFailure = { at: Date.now(), error: err };
        log("error", "The MCP server could not be started", { err: String(err) });
        throw err;
      })
      .finally(() => { connecting = null; });
    return connecting;
  }

  return {
    connect,
    async request(request, schema, { signal } = {}) {
      return (await connect()).request(request, schema, { signal, timeout: REQUEST_TIMEOUT_MS });
    },
    running: () => current !== null,
    async close() {
      const client = current;
      current = null;
      await client?.close().catch(() => undefined);
    },
  };
}
