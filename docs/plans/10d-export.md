# Stage 10D: export

**Goal:** someone without an agent gets a design out of Magenta as a file that others can open.

**State:** built on 2026-12-27, and agreed with the user on the same day. Shipped together with the fixes from the second review of grouping.

## What you get
- An **Export** part at the bottom of the side panel, as in Figma: the format, the size, and an Export button.
- **One layer selected:** only that layer and what is in it, without what lies behind it. **Nothing selected:** everything on the canvas in one picture.
- **PNG** at 1x to 4x. What has no background is see-through.
- **JPEG** at 1x to 4x. What has no background is white.
- **SVG** with real shapes, lines, texts, gradients and photos, so it can be edited in another vector editor.
- The computer's own window asks where to save, with the name of the layer filled in. It asks before it replaces a file.
- Exporting changes nothing in the design, so there is nothing to undo.

## Limits, which Magenta says when they matter
- **SVG text** needs the same font on the other computer.
- **SVG cannot keep glass.** It is exported without the blur behind it.
- **Very large pictures:** 4x of a desktop page is 33 million pixels. I measure first what fits in memory. Above that, Magenta says which size does fit.

## Decided
- The save window uses the `gtk` library directly. It is a part of Tauri already, so nothing new is downloaded.

## Steps, each a commit with its failing tests first
1. **Plan files:** `docs/plans/10d-export.md` and `docs/status.md`.
2. **Test the risks:** a see-through picture, 4x of a large page with its memory, and the save window.
3. **PNG and JPEG:** `look.rs` already draws pictures in a hidden window. It learns to draw one layer alone, see-through, and larger.
4. **SVG:** written from the design and from what the window measured, so that lines of text break in the same places.
5. **The Export part** in the side panel, with its messages.
6. **Try it** in the real window on a scratch folder: each format opened in a browser and compared with the canvas, and an SVG logo opened in a second program.
7. **Finish:** all checks, memory, `docs/features/export.md`, status and a decision. Then the user types `/ship`.

## Not in this step
- Several layers at once as separate files, PDF, tokens as CSS, text turned into outlines, and an export tool for agents.
