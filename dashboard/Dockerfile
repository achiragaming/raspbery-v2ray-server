FROM node:24-alpine AS ui
WORKDIR /ui
COPY ui/package.json ui/package-lock.json ./
RUN npm ci
COPY ui ./
RUN npm run build && find dist -type f -exec gzip -9 {} \; -exec mv {}.gz {} \; && touch dist/gzipped

FROM rust:1-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN mkdir -p src ui/dist && echo 'fn main() {}' > src/main.rs && cargo build --release --locked && rm -rf src
COPY src ./src
COPY --from=ui /ui/dist ./ui/dist
RUN touch src/main.rs && cargo build --release --locked

# Site and country lists for Clash, so rules with them work before the VPN is up.
FROM alpine:3 AS geo
ADD https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geosite.dat /geo/GeoSite.dat
ADD https://github.com/MetaCubeX/meta-rules-dat/releases/download/latest/geoip.metadb /geo/geoip.metadb
RUN chmod -R a+rX /geo

FROM scratch
COPY --from=geo /geo /geo
COPY --from=build /src/target/release/gateway-dashboard /gateway-dashboard
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["/gateway-dashboard", "health"]
ENTRYPOINT ["/gateway-dashboard"]
