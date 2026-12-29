# Export

**Goal:** Take designs out of Magenta.

## Works now
- An **Export** part at the bottom of the side panel: the format, the size and a button.
- **One layer selected:** only that layer and what is in it, without what lies behind it. **Nothing selected:** everything on the open page. With several pages its name is in the name of the file, such as `Shop - Checkout.png`.
- **PNG** at 1x to 4x, see-through where there is nothing. **JPEG** at 1x to 4x, white where there is nothing.
- **SVG** with real shapes, lines, texts, gradients and photos, to edit in another program.
- The save window of the desktop asks where, and before it replaces a file. The next export starts in the same folder.
- What is still being typed in a field is saved first, so it is in the file.
- Messages when they matter: which fonts an SVG needs, that glass loses its blur in an SVG, and which size fits when a picture is too large.

## To do
- Tokens as CSS variables
- All pages or several layers at once, PDF, text as outlines, and a tool for agents: not planned yet

## Limits
- Texts in an SVG stay texts, so they need their font on the other computer. The fonts that come with Magenta are not installed on this one either.
- Upright letters have a place each in an SVG, and turned ones are a line that is turned. Japanese and Chinese marks such as ー keep their shape for lines that run down in browsers, but not in `librsvg`.
- Brightness, contrast and gray of a photo are a filter in an SVG, and grain is a small picture that repeats. A program that knows no filters shows the photo as it was.
- The part of a photo in front is the same photo once more in an SVG, cut to the outline. The file has the photo once.
- Photos in an SVG are the small copies, at most 2,000 px. A photo that is missing becomes a gray box.
- In an SVG, a layer that blends mixes with its frame, but not through a frame that cuts off what is in it and has no fill.
- In a see-through PNG of a design that has both glass and a layer that blends, sharp shapes can still be seen through the glass. JPEG has it right.
- `librsvg` draws a blurred layer that is turned with two hard edges. Firefox draws the same file right.

## Notes
- `export.rs` has the command and the save window, `look.rs` draws in the hidden window, `svg.ts` writes the SVG from what `place.ts` measured.
- Tried on 2026-12-27: every kind of layer as SVG in Firefox and `librsvg`, compared with the PNG. Magenta's own icon differs by 0.7%, as much as the SVG that was made by hand.
- A file is always whole pixels, and holds all that is painted: shadows also when they are turned, strokes along the edge of an icon, and letters that reach outside their line. `place.ts` measures those, `beyond` in `tree.ts` adds them up, and `drawing.rs` decides the size.
- With glass, a see-through PNG is drawn twice, over white and over black, to know how far one can see through it. At 7560 x 3680 pixels that takes 1.6 s more, and up to 160 MB more while it is made.
- **Not tried:** a vector editor such as Inkscape, because there is none on this computer.
