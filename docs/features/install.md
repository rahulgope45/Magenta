# Install

**Goal:** Open Magenta from the app menu, like any other program.

## Works now
- `npm run install-app` builds Magenta and puts four files in the user's own folders: `magenta` and `magenta-mcp` in `~/.local/bin`, a menu entry and the icon in `~/.local/share` (or `XDG_DATA_HOME`). The same command updates it, also while it is open.
- `npm run uninstall-app` removes those four files. Designs stay.
- It never replaces or removes a file that it did not install, or that was changed since. `~/.local/share/magenta-installed.json` has the place and the hash of each, so it also finds them when the menu entry is gone or `XDG_DATA_HOME` has changed.

## To do
- Try the README's steps for Ubuntu and Linux Mint on a real one. They come from the packages that Tauri and Ubuntu list, and have not been run.
- Packages for other people: a `.deb` for Ubuntu and Mint, and one for Arch (stage 12).

## Notes
- Cargo says where it put the programs, because it can be set to build elsewhere. That is why its output goes to the script.
- `scripts/install.ts`, decision 31. To try it, give it another home: `HOME=/tmp/home XDG_DATA_HOME= npm run install-app`, with `CARGO_HOME` and `RUSTUP_HOME` set to the real folders.
- The menu entry is called `magenta.desktop` because the window calls itself `magenta` on Wayland. With another name, the desktop shows no icon for the window.
- **The icon** was drawn in Magenta: `assets/icon/Magenta icon.json`. `magenta.svg` next to it has the same paths, and `src-tauri/icons/icon.png` was made from that with `rsvg-convert -w 512`. After a change to the design, export it as SVG to `magenta.svg` and make the icon again.
