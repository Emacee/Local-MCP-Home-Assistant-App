#!/bin/sh
# build.sh <source folder> <output folder>
# The virtual environment has fixed paths inside, so the output folder must be
# the folder it runs from.
set -eu
cd "$1"
UV_PROJECT_ENVIRONMENT="$2/venv" UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy \
  uv sync --frozen --no-dev --no-editable --no-cache
cp LICENSE THIRD_PARTY_NOTICES.md "$2/venv/"
