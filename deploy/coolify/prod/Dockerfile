FROM node:22-bookworm-slim AS node

FROM ubuntu:24.04
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates libssl3t64 libstdc++6 \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o 10001 -g 10001 /home/pos
COPY --from=node /usr/local/bin/node /usr/local/bin/node
WORKDIR /opt/pos/runtime
COPY --chown=10001:10001 runtime/ ./
ENV HOME=/home/pos NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
USER 10001:10001
