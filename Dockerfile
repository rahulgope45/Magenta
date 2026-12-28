# Everything that Magenta needs to be built and checked, on the oldest Ubuntu that it runs on. The project itself is not
# in it: it stays in its folder, so that what you change there is what is built.
#
#   docker build -t magenta-dev - < Dockerfile
#   docker run --rm -it -u "$(id -u):$(id -g)" -v "$PWD:/magenta" -v magenta-cargo:/cargo-cache magenta-dev
#
# That runs all checks. Add "npm run package" at the end for a .deb, a Flatpak and an AppImage in target/packages, or
# "bash" to look around.
FROM node:24-bookworm-slim AS node
FROM rust:1.100-slim-bookworm AS rust

FROM ubuntu:22.04
# The loader is for WebP photos, which a test opens. Flatpak and AppImage need librsvg for the icon.
RUN apt-get update \
  && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential ca-certificates dpkg-dev file flatpak git librsvg2-dev libwebkit2gtk-4.1-dev webp-pixbuf-loader \
  && rm -rf /var/lib/apt/lists/*
# These make the AppImage. Always the same versions, whatever is at that address later.
ADD --chmod=755 --checksum=sha256:c20cd71e3a4e3b80c3483cef793cda3f4e990aca14014d23c544ca3ce1270b4d https://github.com/linuxdeploy/linuxdeploy/releases/download/1-alpha-20251107-1/linuxdeploy-x86_64.AppImage /opt/appimage/linuxdeploy
ADD --chmod=755 --checksum=sha256:2e5ca25dd35816e963f37f4e98479c928eea841dc75aed1314cb6cccee136207 https://raw.githubusercontent.com/linuxdeploy/linuxdeploy-plugin-gtk/87d45fbe85bfcb31d885c4c66baba34b26443997/linuxdeploy-plugin-gtk.sh /opt/appimage/linuxdeploy-plugin-gtk.sh
ADD --chmod=755 --checksum=sha256:ed4ce84f0d9caff66f50bcca6ff6f35aae54ce8135408b3fa33abfc3cb384eb0 https://github.com/AppImage/appimagetool/releases/download/1.9.1/appimagetool-x86_64.AppImage /opt/appimage/appimagetool
ADD --chmod=755 --checksum=sha256:2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64 /opt/appimage/runtime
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
