# Stage 10B: the toolbar

**Goal:** someone without an agent draws a first screen by hand: frames, shapes, lines, text and photos.

**State:** approved on 2026-12-27. Built: see [decision 33](../decisions.md).

## Decided with the user
- Shapes never hold other layers. What is drawn goes into the frame where the drag starts, or onto the canvas.
- Things move together only in a group. Selecting several layers and grouping is the step right after this one, before export.

## What it does
- A bar at the bottom of the canvas: Select (V), Frame (F), Shapes (R, O, L, A), Text (T), Image (I). The icons are our own.
- **Frame:** drag any size, or pick phone, tablet, laptop, desktop or square post. A ready one lands beside the other pages.
- **Shapes:** rectangle, ellipse, line, arrow. Shift keeps a square, a circle or a straight line.
- **Lines and arrows:** drag either end to change the length and the angle.
- **Text:** click and type. Nothing typed, nothing added.
- **Image:** the file chooser of the computer, then placed as pasting does.
- After drawing, the new layer is selected and Select is back. Escape cancels. One drawing is one undo step.
- Keys do nothing while someone types. The bar hides during a crop, and errors appear above it.

## What it looks like in the format (version 7)
| Type | Its own properties |
|---|---|
| `shape` | `kind`: `rectangle` or `ellipse`, `fill`, `stroke`, `strokeWidth`, `radius` (rectangles only), `shadows` |
| `line` | `w` is its length, `strokeWidth` its thickness, `stroke` its color, `start` and `end`: `none` or `arrow`. No `h` |

- Both have the position, opacity, blur, blending and rotation that every layer has.
- Neither can hug, because there is nothing in it: a side is a number or `fill`, and 100 when it is left out.
- A line lies flat, and `rotation` turns it around its middle like any other layer. So nothing new is needed to draw, turn or measure it, and with `w: "fill"` it is a divider in a column.

## Approaches
1. **Two new types (chosen).** What can hold layers and what cannot stays clear, for people and agents.
2. **Rectangles and ellipses as frames.** Photos and glass for free, but everything drawn over a shape would go into it. The user decided against that.
3. **Paths, which exist already.** No new format, but a path does not stretch freely, so its stroke and corners would change with its size.

## Steps, each a commit
1. This plan, and grouping earlier in the [plan of version 1](10-v1-for-people.md).
2. **Format version 7** in Rust, with the checks, the outline and the schema for agents. No new tool.
3. **Show and edit them:** drawing, the side panel, the layer list, and the two ends of a line on the canvas.
4. **The bar,** and drawing frames, shapes and lines.
5. **Text and Image.** First try whether the window opens a file chooser by itself. A new dependency needs the user's yes.
6. **Try it** in the real window, measure memory, and write down the results.

## Limits
- At most 350 MB with 500 simple layers, as before.
- The schema for agents grows by two types and nothing else.

## Not in this step
Groups, selecting several, snapping, arrow keys, pencil, curves, and photos or glass in shapes.
