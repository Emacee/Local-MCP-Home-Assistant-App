// The source imports Express for its HTTP mode (`--http`). Here it always
// runs over stdio inside its worker, so Express is never called; this stub
// stands in for it and saves 1 MB.
export default function express() {
  throw new Error("RDW runs over stdio in Local MCP; its HTTP mode is not available");
}
