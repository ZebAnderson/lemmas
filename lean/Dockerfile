# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim AS release
RUN apt-get update && apt-get install -y --no-install-recommends zstd ca-certificates \
  && mkdir -p /opt/lean
WORKDIR /build
COPY lean/install.mjs lean/lean-toolchain ./
RUN node install.mjs && tar --zstd -xf /tmp/lean.tar.zst --strip-components=1 -C /opt/lean \
    --wildcards --exclude='*.a' --exclude='*.ilean' '*/LICENSE*' '*/bin/lean' \
    '*/lib/lean/libInit_shared.so' '*/lib/lean/libleanshared*.so' '*/lib/lean/Init*' '*/lib/lean/Std*' \
  && rm /tmp/lean.tar.zst && /opt/lean/bin/lean --version

FROM node:24-bookworm-slim
COPY --from=release /opt/lean /opt/lean
WORKDIR /app
COPY lib/lean.mjs lib/proofs.mjs lib/pcourse.mjs lib/pmath.mjs ./lib/
COPY lean/runner.mjs lean/worker.mjs lean/lean-toolchain ./lean/
# Prime a new Docker-managed socket volume with an unprivileged owner.
RUN install -d -o 1000 -g 1000 -m 0700 /run/lemmas-lean
USER 1000:1000
RUN --network=none node lean/worker.mjs --audit
CMD ["node", "lean/worker.mjs"]
