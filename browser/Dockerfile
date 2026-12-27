# Debian, because Chromium is maintained there for amd64 and aarch64 alike,
# and passes more bot checks than Alpine's.
FROM debian:trixie-slim

# One layer, so that what is removed doesn't stay in the image:
# - the graphics drivers (Mesa, LLVM, Z3; ~195 MB) are for a GPU this browser
#   doesn't have: Chromium draws, WebGL included, with its own SwiftShader.
#   They are removed without their dependants; nothing is installed after this.
RUN for i in 1 2 3 4; do \
      apt-get update && apt-get install -y --no-install-recommends \
        chromium fonts-liberation nodejs xvfb tini ca-certificates && break; \
      [ "$i" = 4 ] && exit 1; echo "Attempt $i failed; retrying"; sleep 5; \
    done \
 && dpkg -r --force-depends mesa-libgallium libllvm19 libz3-4 libgl1-mesa-dri \
 && rm -rf /var/lib/apt/lists/* /var/cache/apt /usr/share/doc /usr/share/man /usr/share/icons/Adwaita \
 && useradd --uid 1000 --create-home --shell /usr/sbin/nologin browser

COPY gateway.mjs /app/gateway.mjs
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "/app/gateway.mjs"]
