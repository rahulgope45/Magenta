# Stage 9, part B: light and shape, implementation plan

**Goal:** a person or an agent can draw glass petals like those of the first try, with gradients, glass, glow, blending, rotation and clipping, and change every part by hand.

**Spec:** [stage 9](09-striking-designs.md), part B. Measurements: [decision 25](../decisions.md).

## Constraints
- No new dependency or agent tool, and no new operation: all of this is properties of layers.
- The format becomes version 3 with gradients and version 4 with the rest. Older files open unchanged, and are saved as the newest version at the next change.
- Every task ends with all checks in `CLAUDE.md` passing and one commit. Try it with `MAGENTA_DIR` set to a scratch folder.

## Limits, measured in the finished app
- At most 350 MB with 500 simple nodes, and 450 MB with four rich pages.
- 60 frames a second while the canvas moves: median 17 ms, 95% under 34 ms, with four pages of 24 blended shapes, 8 of them blurred, and 12 glass cards.
- A picture for an agent with 12 glass cards: at most 1 s.

## The format
| Property | On | Value |
|---|---|---|
| `fill`, `stroke`, and a text's `color` | as today | A color as before, or a gradient |
| `blur` | every layer | 0 to 200 px. A soft copy of a shape behind it is its glow |
| `blend` | every layer | `normal`, `multiply`, `screen`, `overlay`, `plus-lighter` |
| `rotation` | every layer | Degrees, around the middle. Does not change the layout |
| `glass` | frames | 0 to 100 px: how much it frosts what is behind it |
| `clip` | frames | `true` or `false` as before, or a shape: `{ "path", "viewBox" }`, stretched to the frame |

```json
{ "type": "linear", "angle": 90, "stops": [{ "at": 0, "color": "$coral" }, { "at": 1, "color": "#7A5CFF00" }] }
{ "type": "radial", "x": 0.5, "y": 0.5, "radius": 0.5, "stops": [ ... ] }
```
2 to 8 stops, in order. Angles and parts of the box instead of pixels, because the size of a layer that hugs or fills is only known in the window.

## First pull request: color and gradients
1. **Color picker in the panel**, instead of the system's color window: an area, a hue and a transparency slider, hex, and R, G and B. Works with the keyboard. A drag is a preview and one undo step; Escape restores. Done.
2. **Gradients in Rust:** format, tokens in stops, outline, schema, contrast. A text over a gradient is only reported when it is hard to read on every stop, until part C measures the real colors. Done.
3. **Gradients in the window**, on frames, lines, texts and vectors, with stops in the panel. Done.
4. **Dragging the ends of a gradient** on the canvas. Done.

## Second pull request: light and shape
5. **`blur`, `blend` and `rotation`**, in Rust, the window and the panel. The blur of a vector goes on the `svg`; WebKit ignores it on the `path`. Done.
6. **A smooth canvas:** each top layer is drawn once and then only moved (`will-change: transform`). Check that it stays sharp at 800%, and what it costs in memory. If either is bad, only while the canvas moves. Done: it did not stay sharp, so only while it moves.
7. **`glass`:** `backdrop-filter` on the canvas. For `look`, a first picture without the glass and what is above it, made four times smaller and blurred in Rust, becomes the background of each glass frame. Glass on glass takes one more picture for each level. Done, but blurred in the page.
8. **`clip` to a shape.** Not measured yet: try first that WebKit stretches the shape with the frame, on the canvas and in the picture. Done.
9. **Turning a layer at its corner.** Moving and resizing a turned layer follows the pointer. Done.

## Review focus
1. Old files: open, look the same, and are only written again at the next change.
2. Deleting a token that only a gradient uses is refused.
3. `look` and the canvas show the same: glass on glass, turned glass, and glass over a text.
4. Turned layers: what is under the pointer, the outline, and the measurements that `look` checks.
5. The canvas with an ordinary design is not slower and takes no more memory than `main`.

## Done when
Claude redraws the petals with only Magenta's tools, and the user compares them.
