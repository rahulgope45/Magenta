# Canvas

**Goal:** See the design live and make small fixes by hand.

## Works now
- Frames, text and vectors, with row and column auto-layout
- Pan (scroll), zoom (Ctrl+scroll), select, layer list, read-only properties
- Undo and redo (Ctrl+Z, Ctrl+Shift+Z)

## To do
- Move and resize by dragging
- Edit text in place
- Edit properties in the side panel

## Done when
A person can fix spacing, color and text without asking the agent.

## Notes
Code: `src/web`. A drag should send one operation when it ends, so it is one undo step.
