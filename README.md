<img src="assets/icon/magenta.svg" width="160" alt="A crooked magenta witch hat, drawn by hand">

# Magenta

A desktop design app for Linux, shared by you and your coding agent. The agent draws in the design you have open and checks its own work. You watch, change things by hand, and undo what you do not like.

Everything stays on your computer: no account, no hosting, no network port. Designs are plain JSON files.

**Early days.** You can make and restyle whole screens with an agent today. What is still missing:

| Works | Not yet |
|---|---|
| Frames, text, shapes, lines, arrows, icons, photos, gradients, glass, shadows, row and column layout | Components, such as one button used in many places |
| Drawing frames, shapes, lines and text, by hand with a pencil or brush, and adding photos, from a toolbar | An eraser |
| Selecting several layers, grouping them, moving, resizing, turning, reordering, renaming, deleting and editing by hand, dropping and cropping photos, copying, and snapping | Aligning with buttons |
| Color and number tokens, text styles, and words in a text that look different | Light and dark values |
| Several pages in one design, and dragging layers between frames and pages | Copying a page |
| Export as PNG, JPEG and SVG | Export as PDF |
| Reading, drawing and checking by an agent | Export to code |

The plan and its state are in [docs/status.md](docs/status.md).

## Install it

Get the package for your system from the [Releases page](https://github.com/rahulgope45/Magenta/releases). In the folder where you saved it:

```sh
sudo apt install ./magenta_*_amd64.deb            # Ubuntu, Linux Mint
sudo pacman -U magenta-*-x86_64.pkg.tar.zst       # Arch, CachyOS
flatpak install --user ./magenta_*.flatpak        # Fedora and others with Flatpak
```

Magenta is then in your app menu. The package brings in all it needs. The same command with a newer package updates it, and `sudo apt remove magenta`, `sudo pacman -R magenta` or `flatpak uninstall --user io.github.rahulgope45.Magenta` removes it. Your designs stay.

**The Flatpak** gets a part of GNOME from [Flathub](https://flathub.org), about 1.1 GB that all such apps share. It runs shut in: it reaches only `~/Magenta` and the files that you choose. So a photo dropped on it from another folder does not work. Use Image in the bar, or paste it.

**The AppImage** is for when none of these work. It is one file that needs no installing: allow it to run with `chmod +x magenta_*.AppImage`, and start it. It is larger, is not in your app menu, and only gets fixes for the parts of the system in it with a new version of Magenta.

If you installed Magenta from this folder before, run `npm run uninstall-app` first. Otherwise you have two, and the old one can hide the new one. If Claude Code was connected to it, also run `claude mcp remove --scope user magenta`, and [connect it again](#let-claude-code-draw) after installing the package.

| System | Does it work? |
|---|---|
| Arch, CachyOS and similar | Yes, tested on CachyOS |
| Ubuntu 22.04 and 24.04 | Yes in tests without a screen. Nobody has tried it on a real desktop yet |
| Linux Mint 21 and 22, newer Ubuntu | It should, because they are close to those two. Not tried |
| Fedora and others with Flatpak | The Flatpak works in tests on CachyOS. Nobody has tried it on a real Fedora yet |
| Older systems, such as Ubuntu 20.04 | No, their libraries are too old |
| Computers with an ARM processor | Not tried, and there is no package yet |

Only one Magenta can use a designs folder at a time, so that two copies never overwrite each other's work.

## Install it from this folder

For the newest version, or to change Magenta. That needs Node 24, Rust 1.100 and WebKitGTK 4.1.

**1. Get what it needs**

On Arch and similar:

```sh
sudo pacman -S --needed nodejs npm rustup webkit2gtk-4.1 base-devel
rustup default stable
```

On Ubuntu and Linux Mint:

```sh
sudo apt update
sudo apt install libwebkit2gtk-4.1-dev build-essential curl
```

Then install Node 24 from [nodejs.org](https://nodejs.org), because the one in Ubuntu 22.04, 24.04 and 26.04 is too old, and Rust from [rustup.rs](https://rustup.rs).

**2. Install Magenta**

In this folder:

```sh
npm install
npm run install-app
```

Magenta is now in your app menu. If you do not see it, log out and back in. Building it takes a few minutes the first time, and up to 2.3 GB of memory. The finished app is about 12 MB, and uses about 350 MB of memory with a design of 500 layers.

- **Update:** get the new version of this folder, run `npm install` and `npm run install-app` again, and restart Magenta.
- **Remove:** `npm run uninstall-app`. Your designs stay.

Everything goes into your own `~/.local` folder, so it needs no administrator password. To run Magenta without installing it, use `npm start`.

## Let Claude Code draw

Connect it once, with the command for the way you installed Magenta.

**The package for Ubuntu, Mint or Arch:**

```sh
claude mcp add --transport stdio --scope user magenta -- /usr/bin/magenta-mcp
```

**From this folder, with `npm run install-app`:**

```sh
claude mcp add --transport stdio --scope user magenta -- "$HOME/.local/bin/magenta-mcp"
```

**The Flatpak:**

```sh
claude mcp add --transport stdio --scope user magenta -- flatpak run --command=magenta-mcp io.github.rahulgope45.Magenta
```

**The AppImage,** with the folder where you keep it:

```sh
claude mcp add --transport stdio --scope user magenta -- "$HOME/Downloads/magenta_0.1.0_x86_64.AppImage" magenta-mcp
```

Then start Claude Code again. `claude mcp add` also accepts a program that is not there, so check that this says "Connected":

```sh
claude mcp get magenta
```

If it does not, run `claude mcp remove --scope user magenta`, and add it again with the command for your way.

Start Magenta, then ask Claude Code for something, for example:

- "Make a new design in Magenta called Portfolio, and draw a home page for a photographer."
- "Draw a pricing section with three plans in the design that is open in Magenta."
- "Make this card wider and the title bolder." *This* is the layer you have selected.
- "Look at the design and fix what is wrong."

Its changes appear at once. Ctrl+Z undoes them, one call at a time.

| Tool | What it does |
|---|---|
| `read_design` | Reads the layers, tokens, text styles and what you have selected, or the list of designs when none is open |
| `open_design` | Opens a design or makes a new one, when none is open. It never takes an open one away from you |
| `edit_design` | Makes up to 500 changes together. All of them work, or none |
| `look` | Takes a picture and lists likely mistakes: text that is cut off, overlaps, low contrast, a last line of one word, and values that a token or text style already holds |
| `undo` | Undoes the latest change, whoever made it |

To disconnect it: `claude mcp remove --scope user magenta`.

## Change things by hand

**The bar at the bottom of the canvas** draws new layers: drag to draw a frame or a shape, or click and type for a text. The arrow next to Frame has ready sizes, such as a phone. What you draw goes into the frame where you start.

**On the canvas**
- Click a layer to select it. Hold Shift to select more, or drag a box around them from an empty spot.
- Press Ctrl+G to group what is selected, so that it moves and resizes as one. Double-click a group to reach a layer in it, and press Ctrl+Shift+G to take it apart.
- Drag it to move it. In a row or column, dragging changes the order.
- Drag its handles to resize it. With the Scale tool (K) everything in it grows along: letters, corners, strokes and spacing.
- Double-click a text to edit it. Ctrl+Enter or a click elsewhere saves.
- Select a word or a letter in it to give only that another font, weight, slant or color, in the panel on the right.

**In the list on the left**
- Open a frame with its arrow to see what is in it. Layers in front are at the top.
- Point at a name to see where that layer is on the canvas. Click it to select the layer.
- Double-click a name to change it.

**In the panel on the right**, a selected layer shows its properties. Enter or leaving a field saves it. If a value is not allowed, it stays in the field and a message says what is.

| Keys | |
|---|---|
| Scroll, Space+drag, middle button | Move the canvas |
| Ctrl+scroll, Ctrl + and Ctrl − | Zoom |
| Ctrl+0, Shift+1, Shift+2 | 100%, show everything, show the selection |
| Shift+R | Show or hide the rulers |
| V, K, F, T, I | Select, scale, frame, text, image |
| R, O, L, A | Rectangle, ellipse, line, arrow. Hold Shift for a square, a circle or a straight line |
| Ctrl+Z, Ctrl+Shift+Z | Undo, redo: the last 200 changes, until you close the design |
| Ctrl+G, Ctrl+Shift+G | Group, take a group apart |
| Delete | Deletes the selected layers and everything in them |
| F2 | Renames the layer, in the list |
| Escape | Cancels a drag or what you are typing. Otherwise clears the selection |
| Ctrl+Enter | Saves a text of more than one line |

## Change it once, everywhere

With nothing selected, the panel shows what the whole design shares:

- **Tokens** are named colors and numbers, such as `brand` or `space`. Write `$brand` in a field, or pick it from the list next to the field.
- **Text styles** hold a font, size, weight, line height, letter spacing and italics, such as `heading` or `body`. Choose one under *Style* when a text is selected. The color and alignment stay the text's own.

Change one, and everything that uses it follows. A text that has a style takes its letters from there; choose *No style* to change that text alone, and it keeps its look until you do. A token or style that is still used cannot be deleted.

## Your designs

Each design is one readable JSON file in `~/Magenta`, saved after every change, so there is no save button. The files work well with git. If a file was changed outside Magenta while it is open, Magenta refuses to save over it.

Designs from older versions of Magenta open as they are. They get the new format at the next change, and older versions cannot open them after that.

To use another folder:

```sh
MAGENTA_DIR=~/work/designs magenta
```

From the app menu, Magenta opens `~/Magenta`.

Claude Code needs the same folder: add `--env MAGENTA_DIR="$HOME/work/designs"` before `--transport`.

The Flatpak only reaches another folder once you share it. This does that, and sets it for the app menu and Claude Code too:

```sh
flatpak override --user --filesystem="$HOME/work/designs:create" --env=MAGENTA_DIR="$HOME/work/designs" io.github.rahulgope45.Magenta
```

These fonts come with Magenta, all under the free OFL license: Inter, Fraunces, Instrument Serif, Bricolage Grotesque, Space Grotesk and JetBrains Mono. Other fonts work if they are installed on your computer.

## Work on Magenta itself

Rust holds the document and its rules, and the window is React inside [Tauri 2](https://tauri.app).

| Folder | What is in it |
|---|---|
| `crates/core` | The document, every kind of change, undo, and the checks |
| `crates/store` | The designs folder and saving |
| `crates/agent` | `magenta-mcp`, which Claude Code starts |
| `src-tauri` | The window and its commands |
| `src/web` | The interface |
| `scripts` | Live reload, installing into the app menu, and making packages |
| `assets/icon` | The icon, and the Magenta design it was made from |
| `docs` | [Status](docs/status.md), [decisions](docs/decisions.md), and a page for each feature |

```sh
MAGENTA_DIR=/tmp/magenta-try npm run dev   # live reload, on a scratch folder
npm run verify                             # all checks
```

Without Node, Rust and WebKitGTK on your computer, Docker can run the checks and make the `.deb`. It needs about 8 GB of disk and 3 GB of memory:

```sh
docker build -t magenta-dev - < Dockerfile
alias in-magenta='docker run --rm -it -u "$(id -u):$(id -g)" -v "$PWD:/magenta" -v magenta-cargo:/cargo-cache magenta-dev'
in-magenta                                 # all checks
in-magenta npm run package                 # target/packages/magenta_0.1.0_amd64.deb
```

The window itself is easier to try outside Docker. For Arch, `makepkg -s` in `packaging/arch` makes the package. GitHub does all of this for each pull request.

[CLAUDE.md](CLAUDE.md) has the rules for changes, for people and agents alike.

## License

MIT
