// The counterpart of upstream.mjs for an MCP that is written for this app. It
// runs inside its worker instead of as a second process, which saves the
// memory of that process. The module exports version, instructions, tools and
// call(name, args), and may export configure({ options, home, log }).
export async function createLocal({ load, onConnect, settings }) {
  const server = await load();
  await server.configure?.(settings);
  const client = {
    getServerVersion: () => ({ version: server.version }),
    getServerCapabilities: () => ({ tools: {} }),
    getInstructions: () => server.instructions,
    async request({ method, params }) {
      if (method === "tools/list") return { tools: server.tools };
      if (method !== "tools/call") throw new Error(`Unknown method: ${method}`);
      try {
        return await server.call(params.name, params.arguments ?? {});
      } catch (err) {
        return { content: [{ type: "text", text: String(err?.message ?? err) }], isError: true };
      }
    },
  };
  await onConnect?.(client);
  return { connect: async () => client, request: client.request, running: () => true, close: async () => undefined };
}
