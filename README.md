# Magenta

A desktop design app for Linux, shared by you and your coding agent. Early days: your agent draws in the design you have open and checks its own work, while you watch, make changes by hand and undo. See [docs/status.md](docs/status.md).

## Run it

Needs Node 24, Rust 1.100 and WebKitGTK. On Arch: `sudo pacman -S --needed nodejs npm rustup webkit2gtk-4.1 base-devel`, then `rustup default stable`.

```sh
npm install
npm start
```

The first start builds the app and takes a few minutes. `npm run dev` starts it with live reload, for working on Magenta itself.

## Let Claude Code draw

Connect it once, from this folder, after `npm start` has built the app:

```sh
claude mcp add --transport stdio --scope user magenta -- "$PWD/target/release/magenta-mcp"
```

Then open a design in Magenta and ask Claude Code to draw in it, or to look at it and fix what is wrong. Ctrl+Z undoes what it did, one call at a time. To disconnect it: `claude mcp remove --scope user magenta`.

## Change things by hand

Drag a layer to move it, or to change the order in a row or column. Drag its handles to resize it. Double-click a text to edit it: Ctrl+Enter or a click elsewhere saves, Escape cancels. Everything else is in the panel on the right.

## Your designs

Each design is one readable JSON file in `~/Magenta`, saved after every change. To use another folder:

```sh
MAGENTA_DIR=~/work/designs npm start
```

Claude Code needs the same folder: add `--env MAGENTA_DIR="$HOME/work/designs"` before `--transport`.

## License

MIT
