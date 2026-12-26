// Module hooks for inprocess.mjs, registered before a source is loaded.
// - The source's StdioServerTransport becomes the worker's in-memory channel.
// - Every import of the MCP SDK resolves to the copy of the worker, also from
//   a source that ships or bundled its own, so the SDK is loaded once.
// - An MCP can replace a module of its source (mcp.mjs: redirect), for
//   example to use the shared browser instead of starting its own.
// Everything else resolves as usual.
let core;
let redirect = {};

export async function initialize(data) {
  core = data.core;
  redirect = data.redirect ?? {};
}

export async function resolve(specifier, context, next) {
  if (/^@modelcontextprotocol\/sdk\/server\/stdio(\.js)?$/.test(specifier)) {
    return { url: new URL("./stdio-shim.mjs", core).href, shortCircuit: true };
  }
  if (Object.hasOwn(redirect, specifier) && !context.parentURL?.startsWith(redirect[specifier])) {
    return { url: redirect[specifier], shortCircuit: true };
  }
  if (specifier.startsWith("@modelcontextprotocol/sdk")) {
    return next(specifier, { ...context, parentURL: core });
  }
  return next(specifier, context);
}
