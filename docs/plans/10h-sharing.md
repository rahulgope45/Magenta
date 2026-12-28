# 10H Sharing Magenta: a Dockerfile and packages

**State:** built on 2026-12-28. Still to do: a real Ubuntu or Mint, and the first run on GitHub.

**Goal:** anyone can install Magenta from the Releases page, without Node, Rust or this folder. AppImage and Flatpak come right after it, as 10I.

## What people get
- **Ubuntu 22.04+, Linux Mint 21+:** a `.deb`, opened with a double-click or `sudo apt install ./magenta.deb`.
- **Arch, CachyOS:** a package for `sudo pacman -U`.
- Both bring in WebKitGTK, and put `magenta`, `magenta-mcp`, the menu entry, the icon and the license under `/usr`.
- **Contributors:** a Dockerfile that builds Magenta and runs every check.

## Steps, each tested and committed, on a new branch `packages` from the merged `main`
1. **One version number.** Everything says `0.0.0` now. A test fails if `package.json`, the Cargo files and `tauri.conf.json` differ.
2. **Dockerfile:** Ubuntu 22.04, Node 24, Rust 1.100, WebKitGTK. All checks from `CLAUDE.md` have to pass in it. This also tries the README's Ubuntu packages for the first time.
3. **`.deb`:** `scripts/package.ts` lays out the files and calls `dpkg-deb` in that image. It reuses the menu entry from `install.ts`.
4. **Arch package:** a `PKGBUILD`, built with `makepkg` in an Arch container, so that nothing changes on this laptop.
5. **Try them:** install, start, draw, connect `magenta-mcp`, update and remove, in clean Ubuntu 22.04, 24.04 and Arch containers with a hidden desktop. Designs have to stay after removal.
6. **GitHub builds them:** a workflow runs the checks on each pull request, which nothing does today. A version tag builds both packages into a draft release, which the user publishes.
7. **Docs:** README with downloads first, `install.md`, `status.md`, and a decision.

## Watch out for
- Someone who used `npm run install-app` has a second copy in `~/.local`, which can hide the packaged one. The README says to run `npm run uninstall-app` first.
- The path for Claude Code becomes `/usr/bin/magenta-mcp`.
- Containers cannot show a real desktop. **Someone tries the `.deb` on a real Ubuntu or Mint** before the user presents it.

## Decided by the user on 2026-12-28
- **First version:** `0.1.0`, and `1.0.0` once it ran on a real Ubuntu.
- **Packaging tool:** our own small script. Tauri's bundler would be a new dependency, and does not make Arch packages.
- **AUR:** later. It needs an account of the user, and the file on the Releases page is enough to start.
- **Who can download:** everyone, because the repository is public.

## The step after this: 10I AppImage and Flatpak
- For systems without a package of their own, such as Fedora. It gets its own plan and branch, and uses the image and the workflow from this step.
- **AppImage:** one file that runs anywhere, but it has to bring its own WebKitGTK, so it is much larger.
- **Flatpak:** first to find out is how Claude Code starts `magenta-mcp` and reaches the open app from outside the sandbox, and how Magenta gets to `~/Magenta`.
- Step 7 here also adds 10I to `status.md` and to the plan for version 1.

## Not planned yet
ARM computers, and updating by itself.
