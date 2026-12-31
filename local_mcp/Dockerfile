# Each MCP is built in a stage of its own from the commit in its source.yaml;
# no source code is copied into this repo.
#
# The base is Home Assistant's multi-arch image (amd64 and aarch64), named here
# because the Supervisor no longer reads it from a build.yaml.
# Alpine 3.22: Node 22 and Python 3.12.
FROM ghcr.io/home-assistant/base:3.22 AS base

FROM base AS tools
RUN for i in 1 2 3 4; do \
      timeout 180 apk add --no-cache git nodejs npm python3 uv && exit 0; \
      echo "Attempt $i failed; retrying"; sleep 3; \
    done; exit 1
ENV UV_PYTHON=/usr/bin/python3 UV_PYTHON_DOWNLOADS=0
COPY core/fetch-source.sh /build/fetch-source.sh

FROM tools AS nlgov
COPY mcps/nlgov/source.yaml mcps/nlgov/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/nlgov

FROM tools AS marktplaats
COPY mcps/marktplaats/source.yaml mcps/marktplaats/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/marktplaats

FROM tools AS picnic
COPY mcps/picnic/source.yaml mcps/picnic/build.sh mcps/picnic/server.mjs /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/picnic

FROM tools AS airbnb
COPY mcps/airbnb/source.yaml mcps/airbnb/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/airbnb

FROM tools AS chrono24
COPY mcps/chrono24/source.yaml mcps/chrono24/build.sh mcps/chrono24/browser.mjs mcps/chrono24/check.mjs /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/chrono24

FROM tools AS rdw
COPY mcps/rdw/source.yaml mcps/rdw/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/rdw

FROM tools AS ikea
COPY mcps/ikea/source.yaml mcps/ikea/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/ikea

FROM tools AS fli
COPY mcps/fli/source.yaml mcps/fli/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/fli

FROM tools AS pricewatch
COPY mcps/pricewatch/source.yaml mcps/pricewatch/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/pricewatch

FROM tools AS aanbod
COPY mcps/aanbod/source.yaml mcps/aanbod/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/aanbod

# Alpine 3.22 has an older Go than this source needs. Only the binary is kept.
FROM golang:1.26-alpine AS autoscout24
RUN for i in 1 2 3 4; do \
      timeout 180 apk add --no-cache git && exit 0; \
      echo "Attempt $i failed; retrying"; sleep 3; \
    done; exit 1
COPY core/fetch-source.sh /build/fetch-source.sh
COPY mcps/autoscout24/source.yaml mcps/autoscout24/build.sh /build/mcp/
RUN /build/fetch-source.sh /build/mcp/source.yaml /build/src && /build/mcp/build.sh /build/src /app/mcps/autoscout24

FROM tools AS core
WORKDIR /app
COPY core/package.json core/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM base
ENV NODE_ENV=production
RUN for i in 1 2 3 4; do \
      timeout 180 sh -c "apk upgrade --no-cache && apk add --no-cache nodejs python3" && exit 0; \
      echo "Attempt $i failed; retrying"; sleep 3; \
    done; exit 1
# One user per process; the numbers are also in core/main.mjs and mcp.mjs.
RUN for u in front:2000 nlgov:2001 marktplaats:2002 picnic:2003 fli:2004 pricewatch:2005 aanbod:2006 esphome:2007 autoscout24:2008 autoparts:2009 deals:2010 tyres:2011 ikea:2012 airbnb:2013 chrono24:2014 genius:2015 rdw:2016 diy:2017 solar:2018 fashion:2019 homeassistant:2020 bridge:2100; do \
      addgroup -S -g "${u#*:}" "mcp-${u%:*}" && adduser -S -D -H -h /nonexistent -s /sbin/nologin -u "${u#*:}" -G "mcp-${u%:*}" "mcp-${u%:*}"; \
    done
COPY --from=core /app/node_modules /app/node_modules
COPY --from=nlgov /app/mcps/nlgov /app/mcps/nlgov
COPY --from=marktplaats /app/mcps/marktplaats /app/mcps/marktplaats
COPY --from=picnic /app/mcps/picnic/server /app/mcps/picnic/server
COPY --from=ikea /app/mcps/ikea/server /app/mcps/ikea/server
COPY --from=rdw /app/mcps/rdw/server /app/mcps/rdw/server
COPY --from=airbnb /app/mcps/airbnb/server /app/mcps/airbnb/server
COPY --from=chrono24 /app/mcps/chrono24/server /app/mcps/chrono24/server
COPY --from=fli /app/mcps/fli /app/mcps/fli
COPY --from=pricewatch /app/mcps/pricewatch /app/mcps/pricewatch
COPY --from=aanbod /app/mcps/aanbod /app/mcps/aanbod
COPY --from=autoscout24 /app/mcps/autoscout24 /app/mcps/autoscout24
COPY core /app/core
COPY mcps /app/mcps
COPY icon.png /app/icon.png
COPY run.sh /run.sh
RUN chmod a+x /run.sh && chmod -R a+rX /app
ARG BUILD_VERSION=dev
ENV APP_VERSION=${BUILD_VERSION}
EXPOSE 8110 8111
CMD [ "/run.sh" ]
