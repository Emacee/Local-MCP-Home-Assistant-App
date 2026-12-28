#!/bin/sh
# build.sh <source folder> <output folder>
# Compiles the unchanged source and bundles it into one file, so that no
# node_modules folder has to be shipped.
set -eu
cd "$1"
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm install --no-save --ignore-scripts --no-audit --no-fund esbuild@0.25.12
node node_modules/esbuild/install.js
# The same layout as the source: build/index.js next to package.json.
mkdir -p "$2/server/build"
# The MCP SDK stays out of the bundle: the source uses the worker's copy
# (core/inprocess.mjs). Express too: it serves only the source's HTTP mode,
# and mcp.mjs points it at a stub (express-stub.mjs).
npx esbuild build/index.js --bundle --platform=node --format=esm --target=node22 \
  --external:@modelcontextprotocol/sdk --external:"@modelcontextprotocol/sdk/*" --external:express \
  --outfile="$2/server/build/index.mjs" \
  --banner:js="import { createRequire as __hubRequire } from 'module'; const require = __hubRequire(import.meta.url);"
cp LICENSE package.json "$2/server/"
