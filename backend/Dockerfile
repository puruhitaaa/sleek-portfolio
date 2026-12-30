FROM rust:1.101.0-bookworm AS builder
WORKDIR /api
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY src src
ARG BUILD_ID=local
RUN BUILD_ID=$BUILD_ID cargo build --locked --release

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY --from=builder /api/target/release/portfolio-api /usr/local/bin/
ENV NODE_ENV=production RUST_BIND=0.0.0.0:3001
EXPOSE 3001
USER 65532:65532
ENTRYPOINT ["portfolio-api"]
