ARG CORE_IMAGE=ghcr.io/theholecore/thehole:640d4ef1cddaad73920edfaf047219c28458c349
FROM ${CORE_IMAGE} AS core
FROM node:24-bookworm-slim AS frontend
WORKDIR /app/web
RUN npm install -g pnpm@10.34.10
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir=/pnpm/store
COPY web/ ./
RUN pnpm build

FROM rust:1.99.1-bookworm AS backend
RUN apt-get update && apt-get install -y --no-install-recommends cmake && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY Cargo.toml Cargo.lock ./
COPY crates/ crates/
COPY worker/ingress.mjs worker/ingress.mjs
COPY --from=frontend /app/web/dist ./web/dist
ENV CARGO_BUILD_JOBS=2 CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=8
RUN --mount=type=cache,target=/usr/local/cargo/registry --mount=type=cache,target=/usr/local/cargo/git --mount=type=cache,target=/app/target cargo build --release --locked -p didvan-server -p didvan-agent && cp target/release/didvan-server target/release/didvan-agent /

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/* && install -d -o 10001 -g 10001 -m 700 /data
COPY --from=backend /didvan-server /didvan-agent /usr/local/bin/
COPY --from=core /usr/local/bin/zurvan /usr/local/bin/zurvan
COPY --from=core /usr/local/bin/thehole-reality /usr/local/bin/thehole-reality
COPY --from=core /usr/share/doc/thehole/ /usr/share/doc/thehole/
COPY --chmod=755 deploy/controller.sh deploy/edge/edge.sh /usr/local/bin/
WORKDIR /data
USER 10001:10001
EXPOSE 8443
ENTRYPOINT ["/usr/local/bin/controller.sh"]
