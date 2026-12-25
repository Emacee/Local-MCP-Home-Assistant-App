#!/bin/sh
# build.sh <source folder> <output folder>
set -eu
cd "$1"
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm prune --omit=dev --ignore-scripts --no-audit --no-fund
mkdir -p "$2/server"
cp -R dist config node_modules package.json LICENSE NOTICE "$2/server/"
