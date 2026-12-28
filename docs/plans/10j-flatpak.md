# 10J Flatpak and AppImage

**State:** built on 2026-12-28, in the same pull request as [10I](10i-zoom-and-scale.md). `flatpak-builder` was not needed. A real Fedora is still to try.

**Goal:** people can install Magenta on systems without a package of their own, such as Fedora.

- **Flatpak first.** It has one shared WebKitGTK that is kept up to date, and Fedora supports it out of the box. It comes as a file on the Releases page; the runtime it needs comes from Flathub.
  - It runs shut in, so Magenta only gets `~/Magenta`, and the chooser of the desktop for other files.
  - **The hard part is Claude Code:** `magenta-mcp` has to be started through `flatpak run`, and find the socket of the open app. That needs a shared folder for the socket when it runs as a Flatpak. Tried before anything else.
- **AppImage second, and only if it holds up.** It has to bring its own WebKitGTK. Others report blank windows on Fedora and crashes on Wayland with that. I would try one on Fedora and Arch first, and tell you before building it properly.
- Both are built by GitHub into the same draft of a release. Tried in clean containers, then by a person on a real Fedora.
- New tools for building only, not in Magenta itself: `flatpak-builder`, and one to make AppImages.

## Decided by the user on 2026-12-28
- AppImage is dropped if the try-out shows blank windows, because the Flatpak covers the same people.
- **Flathub,** the app store for Flatpaks, is for later. It needs an account of the user and a review by them.
