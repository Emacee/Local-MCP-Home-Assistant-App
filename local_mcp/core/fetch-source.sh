#!/bin/sh
# fetch-source.sh <source.yaml> <folder>: gets the pinned commit, nothing else.
set -eu
field() { sed -n "s/^$1: *//p" "$SRC" | tr -d '"'; }
SRC="$1"
commit="$(field commit)"
echo "$commit" | grep -Eq '^[0-9a-f]{40}$' || { echo "No commit pin in $SRC" >&2; exit 1; }
mkdir -p "$2"
cd "$2"
git init -q
git remote add origin "$(field repo)"
for i in 1 2 3; do git fetch -q --depth 1 origin "$commit" && break; [ "$i" = 3 ] && exit 1; sleep 3; done
git checkout -q FETCH_HEAD
