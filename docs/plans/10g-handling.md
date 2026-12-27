# 10G Drawing and handling

**State:** approved by the user on 2026-12-28, being built.

Goal: the things that people try in the first minute work, and they can draw by hand.
It joins the old steps 5 and 7 of the [plan for version 1](10-v1-for-people.md). Where Figma has a rule for it, Magenta works in the same way.

## What the user can do

**Arrow keys**
- They move the selected layers by 1 px, and by 10 px with Shift. In a row or column they change the order.
- Holding a key down is one undo step, saved when it is let go. In a row or column each press is one place.

**Copy, cut, paste and duplicate** (Ctrl+C, Ctrl+X, Ctrl+V, Ctrl+D, and dragging with Alt)
- They work with one layer, several, groups and whole screens, and each is one undo step.
- A copy lands in the frame of the original, on top and 10 px further, so that it can be seen. In a row or column it comes right after the original. A screen lands to the right of the others.
- With another frame selected, it lands in the middle of that one. On another page it lands at the same place as before.
- In another design, tokens and text styles that are not there become plain values, so it looks the same.
- Ctrl+V always takes what was copied last, also when that is a screenshot from another program.

**Snapping**
- While a layer is dragged, resized or drawn, its edges and its middle stick to those of its neighbors and of its frame, from 6 px on the screen. A thin line shows to what.
- Ctrl turns it off for as long as it is held. In a row or column there is nothing to snap to.

**Pencil (P) and brush (B)**, together under one button in the toolbar
- The pencil draws an even, smoothed line with round ends. The brush is thin where the hand is fast and thick where it is slow.
- Each line is a layer of its own and one undo step. The tool stays on for the next line, until Escape or V.
- While one of them is on, the side panel has its color and its size, which stay for the next lines.
- Later on, the color of both can be changed, and the thickness of a pencil line too. **A brush line has its thickness in its outline,** so afterwards it only gets thicker by making all of it larger.

## How it is built
- **No new kind of layer.** A pencil line is a vector with a stroke, and a brush line is one with a fill. So export, agents, undo and pages work with them at once.
- **One addition to the format:** round ends for the stroke of a vector. Without them a pencil line looks cut off. Older designs keep opening and look the same.
- **No new operation, agent tool or dependency.** A copy is made of `create` operations with new ids.
- Few points: a long line is simplified before it is saved, so that drawing a lot does not fill the memory.

## Approaches for the brush
1. **Save the outline (chosen).** A normal vector that every program can read.
2. **Save the points and how thick each is.** The thickness could be changed later, but it needs a new kind of layer that agents, the checks and the export all have to learn.

## Steps, each with failing tests first and a commit
1. Arrow keys.
2. Copy, cut, paste and duplicate. **First to try:** whether WebKit keeps our own kind of data in the clipboard. If not, Magenta remembers the copy itself, and only between its own designs.
3. Snapping, for dragging, then for resizing and drawing. It has to stay at 60 frames a second with 500 layers.
4. Round ends in the format, and the pencil.
5. The brush, and color and size in the side panel.
6. Trying it all in the real window, memory with 500 layers and with 200 drawn lines, the feature files, a decision and the status.

## Not now
Aligning and spacing with buttons, equal distances while dragging, an eraser, pressure of a drawing pen, and changing a line point by point.
