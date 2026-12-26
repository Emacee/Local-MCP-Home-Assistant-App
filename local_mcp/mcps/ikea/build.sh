#!/bin/sh
# build.sh <source folder> <output folder>
# Compiles the unchanged source and bundles it into one file, so that no
# node_modules folder (25 MB) has to be shipped.
set -eu
cd "$1"
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm install --no-save --ignore-scripts --no-audit --no-fund esbuild@0.25.12
node node_modules/esbuild/install.js
# server.js reads its version from ../package.json, so the same layout.
mkdir -p "$2/server/dist"
# The MCP SDK stays out of the bundle: the source uses the worker's copy
# (core/inprocess.mjs).
npx esbuild dist/index.js --bundle --platform=node --format=esm --target=node22 \
  --external:@modelcontextprotocol/sdk --external:"@modelcontextprotocol/sdk/*" \
  --outfile="$2/server/dist/index.mjs" \
  --banner:js="import { createRequire as __hubRequire } from 'module'; const require = __hubRequire(import.meta.url);"
cp LICENSE package.json "$2/server/"
