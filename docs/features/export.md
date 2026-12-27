# Export

**Goal:** Take designs out of Magenta.

## Works now
- An **Export** part at the bottom of the side panel: the format, the size and a button.
- **One layer selected:** only that layer and what is in it, without what lies behind it. **Nothing selected:** everything on the canvas.
- **PNG** at 1x to 4x, see-through where there is nothing. **JPEG** at 1x to 4x, white where there is nothing.
- **SVG** with real shapes, lines, texts, gradients and photos, to edit in another program.
- The save window of the desktop asks where, and before it replaces a file. The next export starts in the same folder.
- What is still being typed in a field is saved first, so it is in the file.
- Messages when they matter: which fonts an SVG needs, that glass loses its blur in an SVG, and which size fits when a picture is too large.

## To do
- Tokens as CSS variables
- Several layers at once, PDF, text as outlines, and a tool for agents: not planned yet

## Limits
- Texts in an SVG stay texts, so they need their font on the other computer. The fonts that come with Magenta are not installed on this one either.
- Photos in an SVG are the small copies, at most 2,000 px. A photo that is missing becomes a gray box.
- In an SVG, a layer that blends mixes with its frame, but not through a frame that cuts off what is in it and has no fill.
- `librsvg` draws a blurred layer that is turned with two hard edges. Firefox draws the same file right.

## Notes
- `export.rs` has the command and the save window, `look.rs` draws in the hidden window, `svg.ts` writes the SVG from what `place.ts` measured.
- Tried on 2026-12-27: every kind of layer as SVG in Firefox and `librsvg`, compared with the PNG. Magenta's own icon differs by 0.7%, as much as the SVG that was made by hand.
- **Not tried:** a vector editor such as Inkscape, because there is none on this computer.
