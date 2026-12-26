# Stage 9: striking designs with Magenta's own tools

**Goal:** you ask for "a calm wellness page". The agent picks a direction, draws the artwork itself, places words where they read well, looks, and improves it. You can change every part by hand.

**Why now, before components:** we compared Magenta with about 25 popular product pages (decision 24). Components would not bring it closer to them. Light, artwork, pictures and type would.

**What can be drawn:** glass, light, waves and abstract shapes. Glass petals drawn from gradients, blur, blending, opacity, rotation and clipping looked convincing in a first try outside the app. A real jar, a face or a drone cannot be drawn. Those come from the user's own pictures. Magenta downloads nothing.

## Parts, each its own pull request

### A. Layer list
Artwork has many layers, so it needs a list that folds. Icons, folding, the front layer first, lighting up on the canvas, renaming, and the Delete key. Agents give layers plain names. Done.

### B. Light and shape
- Gradients on fills, lines and text, straight or round, with 2 to 8 colors that can be tokens.
- Glass, which frosts what is behind it. Glow, blending, rotation of any layer, and clipping to any shape.
- By hand: drag the ends of a gradient on the canvas, turn a layer at its corner, one slider for blur.
- Measure blending first. WebKit leaves glass out of the picture that `look` takes; a blurred copy of what is behind it works, but 12 cards took 4 seconds, and the limit is 1. Measured since: see decision 25 and the [plan for this part](09b-light-and-shape.md).

### C. Pictures
- Drop or paste JPEG, PNG or WebP, and crop by dragging and zooming inside the frame. Agents name a file on this computer.
- Each is stored once in `pictures` in the designs folder. The original stays untouched. The canvas shows a copy of at most 2,000 px, made with `gdk-pixbuf`, which Tauri already uses.
- `look` measures the real colors behind each text, also over a gradient or glass.

### D. Type ([plan](09d-type.md))
Letter spacing, italics, two styles in one headline, and a few free fonts that come with the app. Show the user the list of fonts before adding any.

### E. The agent as a designer ([plan](09e-designer.md))
Instructions to pick a direction and the one main thing on the page, to finish and look at the artwork before placing text, and to judge the picture for focus and space. Following reference pictures. Two or three versions side by side.

## Limits
- At most 350 MB with a simple design of 500 nodes, and 450 MB with a rich one: four full pages with a photo, glass and glow. A throwaway version took 366 to 397 MB.
- 60 frames a second while the canvas moves, as before.
- No new agent tool.

## Done when
- After B, Claude redraws the petals with only Magenta's tools, and the user compares them.
- After E, Claude makes three original pages, and the user judges them: a calm page with glass cards, a product page with a photo, and a dark dashboard.
