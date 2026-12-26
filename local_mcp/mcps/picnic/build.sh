#!/bin/sh
# build.sh <source folder> <output folder>
# Bundles the unchanged source with server.mjs from this folder.
set -eu
here="$(cd "$(dirname "$0")" && pwd)"
cd "$1"
npm ci --ignore-scripts --no-audit --no-fund
node node_modules/esbuild/install.js
mkdir -p local "$2/server"
cp "$here/server.mjs" local/server.mjs
# The MCP SDK stays out of the bundle: the source uses the worker's copy
# (core/inprocess.mjs).
npx esbuild local/server.mjs --bundle --platform=node --format=esm --target=node22 \
  --external:@modelcontextprotocol/sdk --external:"@modelcontextprotocol/sdk/*" \
  --outfile="$2/server/server.mjs" \
  --banner:js="import { createRequire } from 'module'; const require = createRequire(import.meta.url);"
cp LICENSE "$2/server/"
