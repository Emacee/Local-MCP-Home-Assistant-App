#!/usr/bin/with-contenv bashio
# main.mjs reads /data/options.json itself, so no setting passes a shell.
exec node --max-semi-space-size=1 /app/core/main.mjs
