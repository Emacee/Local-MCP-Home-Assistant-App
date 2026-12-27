#!/bin/sh
# build.sh <source folder> <output folder>
# The virtual environment has fixed paths inside, so the output folder must be
# the folder it runs from.
set -eu
cd "$1"
# The one change to the source: the MCP SDK's own FastMCP instead of the
# separate fastmcp package, which takes 20 MB more memory for the same tools,
# prompts and results (compared in the PR that made this change). If a new
# version no longer has this line, the build stops here, and the weekly
# update shows it.
server=fli/mcp/server.py
grep -qx 'from fastmcp import FastMCP' "$server" || { echo "fli: $server changed; check the FastMCP change in build.sh" >&2; exit 1; }
sed -i 's/^from fastmcp import FastMCP$/from mcp.server.fastmcp import FastMCP/' "$server"
! grep -nE '^(from|import) fastmcp' -r fli || { echo "fli: the source uses more of fastmcp; check build.sh" >&2; exit 1; }
UV_PROJECT_ENVIRONMENT="$2/venv" UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy \
  uv sync --frozen --no-dev --no-editable --no-cache --extra mcp
cp LICENSE.txt "$2/venv/"
