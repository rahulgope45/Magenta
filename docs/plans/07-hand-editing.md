# Stage 7: Editing by hand, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** A person can move, resize, reorder, rewrite and restyle layers without asking an agent.

**Architecture:** While the user drags or types, the window lays a preview over the saved design: one node with a few other properties. When they let go, it sends one operation and keeps the preview until the saved design arrives, so nothing jumps back. The arithmetic (where a drag ends, what a field means) is in small files without a page, tested in Node. Rust stays the only judge of what is allowed.

**Tech stack:** React 19, TypeScript run by Node 24, Rust 1.100, Tauri 2.13, WebKitGTK 2.54.

**Spec:** `docs/features/canvas.md` (behaviour), `docs/decisions.md` (2, 3, 15).

## Constraints
- No new dependency, agent tool, operation or document property.
- The window never edits its own copy: every change is an `Op` sent with `edit`.
- Moves are handled at most once per frame. No timers, and nothing runs when nobody drags or types.
- `src/web/generated` is written by `cargo test` only.
- Try everything with `MAGENTA_DIR` set to a scratch folder, never on the user's own `~/Magenta`.
- Every task ends with all checks in `CLAUDE.md` passing and one commit. Pushing is `/ship`.

## Limits, measured in the finished app
- A drag in a 500-node design: median 17 ms per frame, 95% under 34 ms, for move and for resize.
- 500 nodes, from letting go to the saved design on screen: within 50 ms.
- At most 350 MB with 500 nodes and a layer selected, and at most 10 MB more than `main`, measured in turn.
- Less than 1% of a core when a layer is selected and nothing happens.

## Review focus
Likely problems. Each has a test, or a step to try by hand, in the task named.
1. An agent changes or deletes the layer while the user drags it or types in it. Nothing the user did not touch is overwritten, and no edit goes to a node that is gone (tasks 1, 2 and 3).
2. The user types in a field and then clicks another layer, `Undo` or `All designs`. The value is saved to the layer it was typed for, before the other action (tasks 3 and 4).
3. Ctrl+Z or Escape inside a field: it undoes typing or restores the field, and never undoes the design or clears the selection (tasks 3 and 4).
4. Zoomed in or out, or scrolling during a drag: the layer stays under the pointer (task 2).
5. A plain click after all this: it still selects, and never leaves an undo step (task 2).

## Files
| File | Holds |
|---|---|
| `src/web/Editor.tsx` | The selection, the preview and the keys; puts the parts together |
| `src/web/Canvas.tsx` | View, outline, handles, dragging, drop line |
| `src/web/Layers.tsx`, `Panel.tsx` | The layer list; the side panel |
| `src/web/drag.ts`, `fields.ts` | The arithmetic of a drag; the fields of a node and what is typed in them |
| `src/web/tree.ts`, `NodeView.tsx` | The preview over a tree; a text that is being edited |
| `src-tauri/src/{state,commands}.rs` | The revision after an edit, and messages for a person |

---

### Task 1: The preview
**Files:** modify `src/web/{tree,design}.ts`, `Editor.tsx`, `src-tauri/src/{state,commands}.rs`; create `src/web/{Canvas,Layers,Panel}.tsx`; tests in `src/web/tree.test.ts`, `src-tauri/src/state.rs`

**Produces:**
```ts
// tree.ts
export type Preview = { id: string; props: Record<string, unknown> }
/** The tree with one node changed. Only that branch and the ones around it are new objects. */
export function overlay(tree: Tree, preview: Preview | null): Tree
// design.ts: the revision that holds the change
export const edit = (ops: Op[]) => change<number>('edit', { ops })
// Editor.tsx, passed to Canvas and Panel
export type Change = (id: string, props: Record<string, unknown>) => Promise<boolean>   // saves; says whether it worked
```
```rust
/// An edit from the window. The answer is the revision that has it; a refusal is worded for a person.
pub fn edit_by_hand(&mut self, ops: Value) -> Result<u64, String>;
```

- [x] Failing tests for `overlay`: `null` gives the same tree; the changed node has the new properties and the rest of its own; its siblings and their branches are the same objects; the frames around it are new, up to the root; a preview for a node that is gone gives the same tree; `branches` finds the changed node.
- [x] Failing tests for `State::edit_by_hand`: it returns `revision()` after the edit; a refused color says `color: "red" is not a color; use …` without `Operation 0 (update): `; a missing token still says so; `Request::Edit` from an agent keeps the operation's number.
- [x] Implement both. Match on `StoreError::Edit(EditError::Operation { message, .. })`; do not cut text. The command `edit` calls `edit_by_hand`.
- [x] Split `Editor.tsx` into the four parts with no change in behaviour. `Canvas` draws the overlaid tree, `Layers` and `Panel` the saved one, so a drag does not draw the list again.
- [x] `Editor` holds `{ preview, until: number | null }`. `Change` sets `until` to the revision from `edit`. The preview goes when the shown revision is at least `until`, or when the edit is refused. Properties equal to the saved ones are not sent; when none are left, nothing is.
- [x] Commit: `Show a change before it is saved`

### Task 2: Dragging
**Files:** create `src/web/drag.ts`, `drag.test.ts`; modify `Canvas.tsx`, `styles.css`

**Consumes:** `Preview`, `Change`

**Produces:**
```ts
export type Point = { x: number; y: number }
export type Box = { x: number; y: number; w: number; h: number }
export type Handle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }          // the side or corner that is dragged
export function far(from: Point, to: Point): boolean             // 3 px or more on the screen
export function moved(start: Point, by: Point): Partial<Point>   // whole pixels; only the axes that changed
export function resized(start: Box, by: Point, handle: Handle): Partial<Box>
/** The place among the siblings, without the dragged one, as `move` counts it. */
export function dropIndex(siblings: Box[], at: Point, layout: 'row' | 'column'): number
/** The line in front of that place: halfway a gap, or at the outer edge of the first or last. */
export function dropLine(siblings: Box[], index: number, layout: 'row' | 'column'): Box
```
`by` is in the design's pixels: the pointer's distance from where it started, divided by the zoom, with the view's own movement taken off.

- [x] Failing tests for `moved` and `resized`: 10.4 px gives 10; a move straight down has no `x`; from x 10.5, 3 px right gives 14, without `x` when it did not move; the right handle changes only `w`; the top left one changes `x`, `y`, `w` and `h` and keeps the bottom right corner in place; a size never goes below 1, and then the left handle stops moving `x`.
- [x] Failing tests for `dropIndex` and `dropLine`: before the first, between two, after the last; on a middle exactly; a column uses `y`; siblings of different sizes; no siblings gives 0 and a line of no length.
- [x] Implement, with pointer events and `setPointerCapture` on `main`, main button only. The layer is chosen on press as in the spec. What was `onClick` moves to the release of a press that never went far. Moves are taken once per frame, with the scroll handler's `requestAnimationFrame`.
- [x] Move and resize set the preview from the start box and the total distance, never from the last frame. A size of `hug` or `fill` starts from `offsetWidth` or `offsetHeight` (for a vector, its box divided by the zoom).
- [x] In a row or column, show the drop line and send `{ op: 'move', id, parent, index }` on release. Nothing is sent when the order stays the same. The layer itself stays in place at half opacity.
- [x] Handles: 8 px squares on the outline, all eight for a layer with its own position, otherwise right, bottom and bottom right. A side handle is hidden when that side is under 20 px on the screen, so a text of one line keeps the one for its width.
- [x] Escape and `pointercancel` drop the preview and send nothing. When the tree changes during a drag: if the layer is gone or has another parent, stop and say `This layer was deleted or moved while you were dragging it.`
- [x] Try in the finished app with WebDriver's pointer actions, and check the saved file:
  - move at 100%, 50% and 300%, and while scrolling; the layer stays under the pointer;
  - a card selected in the list, dragged by its title: the card moves;
  - reorder a row and a column, to both ends, and drop in the same place: no undo step;
  - resize a `fill` layer in a row on one side: the other side stays `hug`;
  - an agent changes the color of the layer during a drag, and in a second try deletes it;
  - a drag that ends outside the window; Escape halfway; one Ctrl+Z after each.
- [x] Commit: `Move, resize and reorder layers by dragging`

### Task 3: Text in place
**Files:** modify `src/web/{NodeView,Canvas,Editor}.tsx`, `styles.css`

**Consumes:** `Change`

**Produces:**
```ts
// NodeView.tsx: read only by texts. Null in the hidden window that draws for agents.
export const Editing = createContext<{ id: string; done: (text: string | null) => void } | null>(null)
```

- [x] A text that is being edited is a `textarea` with the same style and `data-id`, `field-sizing: content`, and no border, padding or outline. It starts with the focus and everything selected. React does not control its value, so an agent's change to the text or style does not take away what was typed.
- [x] Double-click starts it. Leaving it or Ctrl+Enter calls `done(value)`, Escape `done(null)`, and only the first call counts. Keys pressed in it do not reach the window. A press inside it never starts a drag. The outline follows on every `input`.
- [x] When the layer disappears, stop, send nothing, and say `This layer was deleted while you were editing it.`
- [x] Try in the finished app:
  - a hugging text and a wrapping one do not move or change size when editing starts (compare the boxes);
  - type, add lines and an empty last line, save: the file has exactly that text;
  - Escape restores; Ctrl+Z undoes typing only; an unchanged text leaves no undo step;
  - click another layer, `Undo` and `All designs` while typing: the text is saved first;
  - paste text with formatting: only the words arrive; text with emoji and `<b>` stays as typed;
  - an agent changes the color, the text, and in a third try deletes the layer.
- [x] Commit: `Edit text on the canvas`

### Task 4: The side panel
**Files:** create `src/web/fields.ts`, `fields.test.ts`; modify `Panel.tsx`, `styles.css`

**Consumes:** `Change`

**Produces:**
```ts
export type Field =
  | { kind: 'text' | 'lines' | 'number' | 'size' | 'measure' | 'color' | 'switch' | 'shadows' | 'shown'; label: string }
  | { kind: 'choice'; label: string; options: readonly string[] }
/** The fields of a node in the order they are shown, without those that do nothing. `parent` is its frame's layout. */
export function fields(node: Node, parent: Layout): [string, Field][]
/** What was typed, as the format spells it. What makes no sense is passed on, so that Rust can say why. */
export function typed(field: Field, draft: string): unknown
/** Tokens that fit the field, as `$name` and value. */
export function fitting(field: Field, tokens: Tokens): [string, string | number][]
```
The tables behind `fields` are typed `Record<Exclude<keyof FrameNode, 'id' | 'type' | 'children'>, Field>`, and the same for texts and vectors, so a new property in Rust does not compile until it has a field.

- [x] Failing tests for `fields`: a frame without layout has no `gap`, `padding`, `align` or `justify`; a node in a row has no `x` and `y`; a text has `text`, `size`, `weight`; `path` and `viewBox` are `shown`.
- [x] Failing tests for `typed`: `" 12 "` is 12; `1.5` is 1.5; an empty field is `null`, but `""` for `text` and `name`; `hug` stays a word; `$space` stays; `1,5`, `big` and `Infinity` are passed on as text.
- [x] Failing tests for `fitting`: a measure gets the numbers, a color the colors, a plain number none.
- [x] Implement the panel with native fields. A draft is kept until Enter or leaving the field, and belongs to the layer it was typed for. A field nobody is typing in follows the design. A refused value stays, with `aria-invalid`. Every field has a label.
- [x] Colors: a native color input as the swatch, which saves on `change` and keeps the old transparency; the text field takes hex and tokens. A list of tokens next to it. Picking `No token` writes the token's value.
- [x] Shadows: one row each with x, y, blur, spread and color, a button to remove it, and one to add `{ y: 4, blur: 16, color: "#00000033" }`. The whole list is sent.
- [x] Try in the finished app:
  - change one property of every kind, and check the file;
  - `red` as a color: the message says what is allowed, without an operation number, and the field keeps `red`; Escape restores it;
  - type a gap, then click another layer, `Undo` and `All designs`: it is saved to the right layer first;
  - Ctrl+Z in a field; Escape in a field keeps the selection;
  - everything with the keyboard only;
  - an agent changes a field that is shown, one that is being typed in, and deletes the layer;
  - the native color window opens, and closing it without choosing changes nothing (pressed through the accessibility interface, because WebDriver cannot reach it).
- [x] Commit: `Edit properties in the side panel`

### Task 5: Measure and document
- [x] Measure every limit above, `main` and this branch in turn, and write the results in `docs/decisions.md`. Add decision 22: a preview in the window, one operation at the end.
- [x] Try `look` once more: the hidden window draws with the same `NodeView`, and its picture must be the same as before.
- [x] Update `docs/features/canvas.md` (to do becomes works now), `docs/status.md`, `README.md` and `CLAUDE.md` (map, next stage).
- [x] Commit: `Document editing by hand`

## Not in this stage
Dragging into another frame, selecting several layers, snapping, adding or deleting layers, moving with the arrow keys, keeping proportions while resizing, a token panel (stage 8), editing vector paths.
