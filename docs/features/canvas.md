# Canvas

**Goal:** See the design live and make small fixes by hand.

## Works now
- Frames, text and vectors, with row and column auto-layout
- Shadows, and the Inter font included
- Pan (scroll), zoom (Ctrl+scroll), select, layer list
- Undo and redo (Ctrl+Z, Ctrl+Shift+Z)
- Editing by hand, as follows

## Editing by hand
A nudge of a gap, a color or a word should not need a request to an agent.

**Dragging**
- **Which layer:** a press inside the selected layer drags that one, so a card selected in the layer list can be dragged by any part. Otherwise it drags the innermost layer under the pointer, which is then selected.
- **Move:** at the top level and in a frame without layout, the layer follows the pointer in whole pixels.
- **In a row or column:** x and y do nothing there, so dragging changes the order. A line shows where the layer will land. It stays in its own frame.
- **Resize:** handles on the selected layer. In a row or column only right, bottom and their corner, because the frame decides where a layer starts. A side set to `hug` or `fill` becomes a number only when that side is dragged.
- Escape cancels. A press that moves less than 3 px is a click.

**Text:** double-click to edit in place. Clicking elsewhere or Ctrl+Enter saves, Escape cancels, Enter starts a new line. A text that could not be saved opens again with what was typed, once no other text is being edited.

**Side panel**
- A field for each property: numbers, choices, switches, and colors with a swatch. A vector's path and view box are only shown.
- Properties that do nothing are hidden: x and y in a row or column; gap, padding, align and justify without a layout.
- Where tokens work, pick one from a list or type a value. An empty field goes back to the default, or removes a fill or stroke.
- Enter or leaving the field saves, Escape restores it. A refused value stays in the field, and the message says what is allowed. It goes when the property is put right in another way, such as with a token.
- Ctrl+Z undoes the typing first, here and in a text on the canvas. Once there is none left, it undoes the last change.
- Closing the window or the design saves what is being typed, in a field or on the canvas. If that is refused, it stays open once and says why.

**Nothing selected:** the side panel has the tokens and text styles of the design, see [tokens](tokens.md).

**Always**
- Each drag, text edit or field change is one operation when it ends, so one save and one undo step.
- Only the properties that were touched are sent, so an agent's work on the same layer stays.
- If the layer disappears during a drag or text edit, for example because an agent deletes it, the edit stops and Magenta says so.

**Not yet:** dragging into another frame, selecting several layers, snapping, adding or deleting layers, moving with the arrow keys.

## Approaches
1. **Preview in the window, one operation at the end (chosen).** The window draws a preview over the saved design. Smooth, and nothing is saved until the user lets go.
2. **An operation for each movement.** Simpler, but one drag would fill the 200 undo steps and write the file 60 times a second.
3. **Blocking drags in rows and columns** instead of reordering. Simpler, but the order could then only be changed by an agent.

## Done when
A person can fix spacing, color and text without asking the agent.

## Notes
Code: `src/web`. `Canvas.tsx` has the pointer, `NodeView.tsx` the text field, `Panel.tsx` the side panel, with `Row.tsx` for one property and `Design.tsx` for nothing selected. Two things keep it fast: pan and zoom move one element without React (`Canvas.tsx`), and unchanged nodes stay the same object so React skips them, also under a preview (`tree.ts`).

Clipped boxes use `overflow: clip`, not `hidden`: the browser scrolls a hidden box to follow someone who types.

Tried in WebKitGTK 2.54: a `textarea` with `field-sizing: content` takes the place of a text at exactly the same size, and grows with it. Pressing a button or the canvas takes the focus out of a field. A captured pointer keeps sending moves outside the canvas.
