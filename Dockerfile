# Everything that Magenta needs to be built and checked, on the oldest Ubuntu that it runs on. The project itself is not
# in it: it stays in its folder, so that what you change there is what is built.
#
#   docker build -t magenta-dev - < Dockerfile
#   docker run --rm -it -u "$(id -u):$(id -g)" -v "$PWD:/magenta" -v magenta-cargo:/cargo-cache magenta-dev
#
# That runs all checks. Add "npm run package" at the end for a .deb and a Flatpak in target/packages, or "bash" to look around.
FROM node:24-bookworm-slim AS node
FROM rust:1.100-slim-bookworm AS rust

FROM ubuntu:22.04
# The loader is for WebP photos, which a test opens. Flatpak looks at the icon with librsvg.
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential ca-certificates dpkg-dev flatpak git librsvg2-common libwebkit2gtk-4.1-dev webp-pixbuf-loader \
  && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local /usr/local
COPY --from=rust /usr/local/rustup /usr/local/rustup
COPY --from=rust /usr/local/cargo/bin /usr/local/cargo/bin
# Cargo and npm write to these, whoever runs them. What is built here stays apart from what is built outside, which can
# need newer libraries.
ENV RUSTUP_HOME=/usr/local/rustup PATH=/usr/local/cargo/bin:$PATH \
  CARGO_HOME=/cargo-cache HOME=/tmp/home CARGO_TARGET_DIR=/magenta/target/ubuntu XDG_RUNTIME_DIR=/tmp/runtime \
  NPM_CONFIG_UPDATE_NOTIFIER=false
RUN rustup component add clippy rustfmt
# The last one is for the socket between an agent and the app, which has no login session here.
RUN mkdir -p /cargo-cache /tmp/home /tmp/runtime && chmod 777 /cargo-cache /tmp/home /tmp/runtime \
  && git config --system --add safe.directory /magenta
WORKDIR /magenta
CMD ["sh", "-c", "npm ci && npm run verify"]
