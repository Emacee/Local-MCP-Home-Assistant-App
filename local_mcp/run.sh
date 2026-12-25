#!/usr/bin/with-contenv bashio
# main.mjs reads /data/options.json itself, so no setting passes a shell.
exec node /app/core/main.mjs
