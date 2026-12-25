// The one way from an MCP to Home Assistant. Holds the Supervisor token, runs
// as its own user, and can only POST to the one path it was started with. Its
// socket can be opened by that MCP alone, which therefore needs no token.
import fs from "node:fs";
import http from "node:http";
import { createLog, createRedact, readStdinJson } from "./util.mjs";

const { socket, url, token, logLevel } = await readStdinJson();
const log = createLog("bridge", logLevel, createRedact([token]));
const MAX_BODY = 4 * 1024 * 1024;

const server = http.createServer((req, res) => {
  if (req.method !== "POST") return res.writeHead(405).end();
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY) return req.destroy();
    chunks.push(chunk);
  });
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    // node:http instead of fetch: the Supervisor matches the headers it
    // forwards case-sensitively, and fetch lower-cases them.
    const headers = { Authorization: `Bearer ${token}`, Accept: "application/json, text/event-stream", "Content-Type": "application/json", "Content-Length": body.length };
    const version = req.headers["mcp-protocol-version"];
    if (version) headers["MCP-Protocol-Version"] = version;
    const upstream = http.request(url, { method: "POST", headers }, (answer) => {
      res.writeHead(answer.statusCode, { "content-type": answer.headers["content-type"] ?? "application/json" });
      answer.pipe(res);
    });
    upstream.on("error", (err) => {
      log("warning", "Home Assistant does not answer", { err: String(err) });
      if (res.headersSent) res.destroy();
      else res.writeHead(502).end();
    });
    res.on("close", () => upstream.destroy());
    upstream.end(body);
  });
});
fs.rmSync(socket, { force: true });
server.listen(socket, () => fs.chmodSync(socket, 0o660)); // group = the MCP, from the folder's setgid bit
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => process.exit(0));
