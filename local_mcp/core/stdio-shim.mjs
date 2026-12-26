// Stands in for the SDK's StdioServerTransport when a source runs in its
// worker (inprocess.mjs): the source gets the server end of the in-memory
// channel, whatever stdin or stdout it passes.
export class StdioServerTransport {
  constructor() {
    const transport = globalThis[Symbol.for("local-mcp.server-transport")];
    if (!transport) throw new Error("No channel to the worker");
    globalThis[Symbol.for("local-mcp.server-transport")] = undefined;
    return transport;
  }
}
