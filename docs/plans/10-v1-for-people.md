# Magenta V1 for people: drawing, pages, export and a real home page

Goal: someone who has never used an agent can open Magenta, draw a screen, find it again and export it.
The icons and look are Magenta's own: the project rule is not to copy Figma's interface.

Agreed with the user on 2026-12-27.

## Steps, in this order, each its own branch and pull request
0. **First:** ship and merge `install`, then `edge-checks`, so that everything below starts from the newest `main`.
1. **Home page.** A grid of cards, each with a small picture of the design, its name and when it changed.
   - A menu on each card: open, rename, duplicate, delete. Delete asks first and moves the file to the computer's trash.
   - Pictures are made only when the home page opens and a design has changed, one at a time. Nothing runs in the background.
2. **Toolbar** at the bottom of the canvas: Select, Frame, Shapes, Text, Image. Each has a key (V, F, R, O, L, T).
   - Frame: drag any size, or pick a ready one: phone, tablet, laptop, desktop, square post.
   - Shapes: rectangle, ellipse, line, arrow. Shift keeps a square, a circle or a straight line.
   - Text: click and type. Image: choose a file; dropping and pasting stay as they are.
   - What you draw lands in the frame under the pointer. Rows and columns keep their own order.
   - Shapes hold nothing (decided 2026-12-27): see the [plan](10b-toolbar.md).
3. **Select several and group them** (moved up on 2026-12-27, because a label on a rectangle has to move with it).
   - Ctrl+G groups, Ctrl+Shift+G takes a group apart, and a double-click reaches one layer in it.
4. **Export** the page, or only the selected layer: PNG and JPEG at 1x to 4x, and SVG. The user chooses where to save.
   - PNG and SVG icons get a transparent background.
   - Limits of SVG: text needs the same font on the other computer, and glass cannot be kept. Magenta says so when it matters.
5. **Pages** (built with step 4 on 2026-12-28, see the [plan](10f-pages.md)). A list above the layers: add, rename, reorder, delete. Older designs open as "Page 1".
   - Agents see the pages too and draw on the one that is open, with the same four tools as now.
6. **Drawing and handling** (two steps until 2026-12-28, see the [plan](10g-handling.md)). Copy, paste, duplicate, snap to edges, move with the arrow keys: people will try these in the first minute.
   - Pencil and brush. The pencil draws an even, smoothed line; the brush gets thicker and thinner with speed. Each line is a normal layer.
7. **Sharing Magenta** (two steps until 2026-12-28), so that anyone can install it without Node, Rust or this project folder.
   - A Dockerfile for contributors: Ubuntu 22.04 with Node, Rust and WebKitGTK ready, to build Magenta and run all checks. The window itself is easier to try outside Docker, so the README keeps the normal steps too.
   - The same image builds a `.deb` for Ubuntu 22.04 and Mint 21 or newer, so there is only one setup to maintain. There is a package for Arch and CachyOS too. Both bring in WebKitGTK by themselves.
   - GitHub builds them for each version and puts them on the Releases page. Tried on a real Ubuntu or Mint before the user presents it.

8. **Zoom and scale** (added on 2026-12-28, see the [plan](10i-zoom-and-scale.md)): keys and a menu for zooming, moving the canvas with Space, and a tool that makes everything in a layer larger or smaller.
9. **Flatpak and AppImage** (added on 2026-12-28, see the [plan](10j-flatpak.md)), for systems without a package of their own, such as Fedora.

V1 is ready to show after step 7.

## How it is built
- Everything drawn by hand is the same kind of operation agents use, so undo, autosave and agents work with all of it.
- The file format changes for lines and shapes, and for pages. Older designs keep opening.
- Each step has failing tests first, all checks, a try in the real app on a scratch folder, and a memory check against the 350 MB limit.

## Later
- **V2:** video (decided 2026-12-27).
- **Not in V1 either:** a pen tool for curves, comments, components (stage 11), and a tool for agents to export.
