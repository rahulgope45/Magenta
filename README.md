# Magenta

A desktop design app for Linux, shared by you and your coding agent. Early days: you can create and open designs, look around and undo. The tools that let an agent draw come back in stage 5. See [docs/status.md](docs/status.md).

## Run it

Needs Node 24, Rust 1.100 and WebKitGTK. On Arch: `sudo pacman -S --needed nodejs npm rustup webkit2gtk-4.1 base-devel`, then `rustup default stable`.

```sh
npm install
npm start
```

The first start builds the app and takes a few minutes. `npm run dev` starts it with live reload, for working on Magenta itself.

## Your designs

Each design is one readable JSON file in `~/Magenta`, saved after every change. To use another folder:

```sh
MAGENTA_DIR=~/work/designs npm start
```

## License

MIT
