FROM node:24-alpine AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui ./
RUN npm run build && find dist/client -type f ! -name "*.html" -exec gzip -9 {} \; -exec mv {}.gz {} \; && touch dist/client/gzipped

FROM rust:1-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src/server
COPY server/Cargo.toml server/Cargo.lock ./
COPY server/crates ./crates
RUN mkdir -p src ../ui/dist/client && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY server/src ./src
COPY --from=ui /ui/dist/client ../ui/dist/client
RUN touch src/main.rs && cargo build --release --locked

# Site and country lists for Clash, so rules with them work before the VPN is up.
FROM alpine:3 AS geo
ADD https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat /geo/GeoSite.dat
ADD https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip.metadb /geo/geoip.metadb
RUN chmod -R a+rX /geo

FROM scratch
COPY --from=geo /geo /geo
COPY --from=build /src/server/target/release/gateway-dashboard /gateway-dashboard
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["/gateway-dashboard", "health"]
ENTRYPOINT ["/gateway-dashboard"]
