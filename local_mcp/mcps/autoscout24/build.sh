#!/bin/sh
# build.sh <source folder> <output folder>
# One static binary. The browser the source can fall back on is left out.
set -eu
cd "$1"
mkdir -p "$2/bin"
CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o "$2/bin/autoscout24-mcp" ./cmd/autoscout24-mcp
if [ -f LICENSE ]; then cp LICENSE "$2/bin/"; fi
