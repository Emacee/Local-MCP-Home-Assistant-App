// The counterpart of upstream.mjs for an MCP server written in Node: it runs
// inside its worker instead of as a second Node process. The source is not
// changed. It still uses StdioServerTransport, but hooks.mjs hands it one end
// of an in-memory channel, and the source shares this worker's copy of the MCP
// SDK. This saves the memory of a second Node runtime and of the SDK, and the
// start of that process. The worker already runs as the MCP's own user, so
// nothing changes for the separation of the MCPs.
import { register } from "node:module";
import { PassThrough } from "node:stream";
import { format } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

const REQUEST_TIMEOUT_MS = 120_000;
const SLOT = Symbol.for("local-mcp.server-transport");

export function createInProcess({ entry, redirect = {}, env, home, log, onConnect, redact = (text) => text }) {
  let connecting = null;
  let current = null;

  async function start() {
    // The source sees its own environment and folder, as a child process did.
    Object.assign(process.env, env, { HOME: home });
    process.chdir(home);
    // Sources stop when their stdin ends, as it does when a client goes away.
    // The worker read its own input from stdin before; the source gets a
    // stdin that stays open.
    Object.defineProperty(process, "stdin", { value: new PassThrough(), configurable: true });
    // What a source writes goes to the log at debug level, as it did from a
    // child process, and never unredacted.
    for (const name of ["log", "info", "warn", "error", "debug"]) {
      console[name] = (...args) => { for (const line of format(...args).split("\n")) if (line.trim()) log("debug", "upstream", { line }); };
    }
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = (chunk, ...rest) => write(redact(String(chunk)), ...rest);

    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    globalThis[SLOT] = serverSide;
    register("./hooks.mjs", import.meta.url, { data: { core: import.meta.url, redirect } });
    const client = new Client({ name: "local-mcp", version: "1.0.0" });
    // The other end closes when the source stops its server. It can't be
    // loaded a second time in this process, so the worker stops and main
    // starts it again.
    client.onclose = () => {
      log("warning", "The MCP server stopped; it starts again on the next request");
      setTimeout(() => process.exit(1), 100);
    };
    const imported = import(entry);
    imported.catch(() => undefined);
    await Promise.race([
      client.connect(clientSide, { timeout: 60_000 }),
      imported.then(() => new Promise(() => undefined)),
    ]);
    await onConnect?.(client);
    current = client;
    return client;
  }

  function connect() {
    if (current) return Promise.resolve(current);
    // Starting twice is impossible; a failed start ends the worker.
    connecting ??= start().catch((err) => {
      log("error", "The MCP server could not be started", { err: String(err) });
      setTimeout(() => process.exit(1), 100);
      throw err;
    });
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
      if (client) client.onclose = null;
      await client?.close().catch(() => undefined);
    },
  };
}
