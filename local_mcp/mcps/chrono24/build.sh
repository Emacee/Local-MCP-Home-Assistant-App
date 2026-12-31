#!/bin/sh
# build.sh <source folder> <output folder>
# Compiles the unchanged source. It is not bundled: playwright-core reads its
# own files at run time. The MCP SDK is left out: the source uses the worker's
# copy (core/inprocess.mjs). No browser is installed: browser.mjs connects to
# the shared browser of the Local MCP Browser app.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
cd "$1"
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm prune --omit=dev --ignore-scripts --no-audit --no-fund
rm -rf node_modules/@modelcontextprotocol
mkdir -p "$2/server"
# build/index.js reads its version from ../package.json, so the same layout.
cp -R build node_modules package.json LICENSE "$2/server/"
cp "$here/browser.mjs" "$here/check.mjs" "$2/server/"
