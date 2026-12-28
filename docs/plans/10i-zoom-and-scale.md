# 10I Zoom and scale

**State:** built on 2026-12-28, the user still tries it. Rulers came later that day: they are what the user had meant by a scale. Pinching on a touchpad is not tried: a hidden desktop has no touchpad.

**Goal:** people can get closer, further away and back with one key, and make anything larger or smaller as a whole.
It ships in one pull request with [10J](10j-flatpak.md), as the user asked.

## Zoom
**Now:** only Ctrl+scroll, from 10% to 800%, and a click on the percentage goes back to the start.

| What | How |
|---|---|
| In and out | Ctrl + and Ctrl −, also on the number keys. Around the selected layer if it is in view, otherwise around the middle |
| 100% | Ctrl+0 |
| Everything on the page | Shift+1 |
| What is selected | Shift+2 |
| With the mouse | The percentage at the top becomes a menu with all of these, and 50%, 100% and 200% |

- Ctrl+scroll stays, around the pointer. Pinching on a touchpad does the same, if WebKit passes it on: to try first.
- Farther both ways: from 5% to 3,200%, if memory and speed allow it. To measure first.
- **Moving the canvas:** hold Space and drag, or drag with the middle mouse button. Now it only scrolls.
- The keys do nothing while someone types, and the window's own zoom stays off.

## Scale
**Now:** resizing changes the box, but letters, corners and strokes keep their size.

- **Scale tool (K)** next to Select. Drag a handle, and all of it gets larger or smaller together: places, sizes, letters, corners, strokes, shadows, blur, glass, padding and gaps.
- It always keeps the proportions. The opposite corner stays where it is; with Alt the middle does.
- It works on one layer, several, groups and whole screens, and is one undo step. The tool stays on until V or Escape.
- **The side panel** has a field for it while the tool is on: type `2` or `50%`.
- **Tokens and text styles:** a size that comes from a token or a text style becomes a plain number in the scaled layer, because the token itself must not change. Colors keep their token.
- `hug` stays, and so does `fill` inside of what is scaled. In a row or column the others make room.

## How it is built
- No change to the format, no new operation, agent tool or dependency. Scaling is one batch of `update` operations.
- New rules in `scale.ts` and `zoom.ts`, tested without a window.
- While dragging, the window only stretches what is there and saves at the end, so a screen with hundreds of layers stays smooth.

## Watch out for
- A text can break its lines differently after scaling, by rounding. Tests with real fonts at several sizes.
- The stroke of a drawn line may already grow with its box. It must not grow twice.
- Memory at 3,200% with blur and glass. The limit of 350 MB with 500 layers stays.

## Steps, each with failing tests first and a commit
1. Try pinching, and measure the far ends of zooming.
2. Zoom: keys, the menu, and moving with Space and the middle button.
3. Scale: the rules for every kind of layer, tokens and text styles.
4. Scale: the tool, its handles for one and for several layers, and the field.
5. Try it in the real window, measure speed and memory, and update the docs.
