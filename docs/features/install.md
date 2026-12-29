# Install

**Goal:** Open Magenta from the app menu, like any other program.

## Works now
- `npm run install-app` builds Magenta and puts four files in the user's own folders: `magenta` and `magenta-mcp` in `~/.local/bin`, a menu entry and the icon in `~/.local/share` (or `XDG_DATA_HOME`). The same command updates it, also while it is open.
- `npm run uninstall-app` removes those four files. Designs stay.
- It never replaces or removes a file that it did not install, or that was changed since. `~/.local/share/magenta-installed.json` has the place and the hash of each, so it also finds them when the menu entry is gone or `XDG_DATA_HOME` has changed.

- **Packages:** a `.deb` for Ubuntu 22.04 and Mint 21 or newer, and one for Arch. Both have the two programs in `/usr/bin`, the menu entry, the icon, and the licenses of all that the programs contain.
- **A Flatpak** for all other systems, on the runtime of GNOME 51. It has no network and reaches only `~/Magenta`. The save window, choosing photos and the trash go through the desktop. An agent uses it through `flatpak run --command=magenta-mcp`.
- **An AppImage** with GTK and WebKit from Ubuntu 22.04 in it. `AppImage magenta-mcp` is the side of the agent.
- **GitHub** runs all checks on each pull request and makes all packages (`.github/workflows/build.yml`).

## A new version
1. Change the number in `package.json`, `Cargo.toml` and `packaging/arch/PKGBUILD`, and run `npm install` and `cargo check` for the lock files. A test fails until all are the same.
2. Once that is merged: `git tag v0.1.0 origin/main && git push origin v0.1.0`, with the new number.
3. GitHub puts all packages in the draft of a release. Try one, then publish the draft by hand.

## To do
- Try the README's steps for Ubuntu and Linux Mint on a real one. They come from the packages that Tauri and Ubuntu list, and have not been run.
- Try the `.deb` on a real Ubuntu or Mint, with its app menu. Until now it was only in clean containers with a hidden desktop.
- Try the Flatpak on a real Fedora, with its app menu and Claude Code.
- Flathub, which needs an account and a review by them. For the AUR, the PKGBUILD still needs the source from a release.
- Go to the next GNOME runtime about once a year: `GNOME` in `scripts/package.ts`. Flathub says when one is no longer looked after.

## Notes
- **Tried on 2026-12-28** in clean containers of Ubuntu 22.04 and 24.04: install, draw a frame, add a WebP photo, an agent's edit and picture, update, and remove. The designs stayed. The Arch package was built, installed and removed in a clean Arch, and used on CachyOS, unpacked in a scratch folder.
- `desktop-file-validate` of Ubuntu 22.04 does not know `SingleMainWindow` in the menu entry yet, which newer systems do. It is only a hint for the desktop.
- **The Flatpak was tried on 2026-12-28** on CachyOS in a hidden desktop with a home folder of its own: draw, choose a photo, export, delete, an agent's edit and picture. The one from GitHub runs the same programs as the `.deb`.
- **The AppImage was tried on 2026-12-28** in hidden desktops: on CachyOS with Wayland and with X11, in a clean Ubuntu 22.04 (draw, a WebP photo, an agent's edit and picture) and in a clean Fedora without a graphics card (a new design, an agent's edit). Exporting and deleting were not tried in it.
- **Three things differ in a Flatpak.** Programs share only `$XDG_RUNTIME_DIR/app/<id>`, so the socket is there. The save window allows only the name that was typed, so Magenta asks again when it adds an ending. And it answers with a path that only Magenta knows, so Magenta asks the desktop for the real one.
- **A folder that is not shared with the Flatpak** can still be made in the sandbox, and everything in it is gone after closing. So `Folder::open` refuses a folder on one of the sandbox's own disks and says how to share it. Flatpak refuses `..` in that path, so `designs_folder` takes it out, and it needs `\:` for a colon. Tried with Flatpak 1.18.6: the usual folder, a shared one, one in a shared home, one that is not shared, and `/tmp`.
- WebDriver closes the window for choosing files by itself, so that was tried with input from `org.gnome.Mutter.RemoteDesktop`.
- **WebKit in the AppImage** looks for its other programs in a fixed folder. That path in its library is changed into a relative one, as Tauri's own bundler does, so Magenta is started from `usr` in the AppImage.
- The AppImage asks for X11 first and Wayland second. Both worked here, but others saw crashes on Wayland. `GDK_BACKEND=wayland` before the command chooses it, which is sharper on some screens.
- The tools for it are in the `Dockerfile` with a version and a checksum. They are only for building.
- `scripts/package.ts` lays out the files and makes the `.deb`, the Flatpak and the AppImage, `scripts/licenses.ts` collects the licenses, and `packaging/arch/PKGBUILD` uses the first for Arch. Decisions 38 and 40.
- The `.deb` is made in the image of the `Dockerfile`, because a program needs the libraries of the system it was built on, or newer ones. What is built there goes to `target/ubuntu`.
- Someone can have Magenta twice, from this folder and from a package. `~/.local` goes first, so the README says to remove that one.
- Cargo says where it put the programs, because it can be set to build elsewhere. That is why its output goes to the script.
- `scripts/install.ts`, decision 31. To try it, give it another home: `HOME=/tmp/home XDG_DATA_HOME= npm run install-app`, with `CARGO_HOME` and `RUSTUP_HOME` set to the real folders.
- The menu entry is called `magenta.desktop` because the window calls itself `magenta` on Wayland. With another name, the desktop shows no icon for the window.
- **The icon** was drawn in Magenta: `assets/icon/Magenta icon.json`. `magenta.svg` next to it has the same paths, and `src-tauri/icons/icon.png` was made from that with `rsvg-convert -w 512`. After a change to the design, export it as SVG to `magenta.svg` and make the icon again.
