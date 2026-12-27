# 10C: Selecting several layers and grouping them

**State:** built on 2026-12-27, see [decision 34](../decisions.md#34-groups-and-selecting-several-layers-2026-12-27). It works as in Figma: anything of our own would confuse people and agents.

**Goal:** a label on a rectangle moves with it, and a change can be made to several layers at once.

## What the user can do
- **Select several:** Shift+click adds or removes a layer, on the canvas and in the layer list. A drag that starts on an empty spot draws a box, which selects what it touches.
  - The background of a page with layers in it counts as empty. To move such a page, select it first.
- **Use them together:** drag them, or delete them. Each is one operation batch, so one undo step. The side panel says how many there are and has a Group button.
- **Ctrl+G** groups them. The group takes the place of the front one. Layers from different frames move into the frame of the front one, and stay where they are on the screen.
- **Ctrl+Shift+G** takes a group apart. What was in it stays where it is, and is selected.
- **A click** selects the whole group, the outermost one. A double-click goes one level in.
- **Resizing a group** stretches what is in it. Letters keep their size.

## Format
- A new type `group`: id, name, x, y, w, h, opacity, blur, blend, rotation, children. No fill, stroke, layout, clip, glass or picture: those are for frames, and the message says so.
- Its box fits what is in it. The window measures that, because only WebKit knows how large a text is, and sends it with the change that made it different.
- After a change by an agent the box can be off until the next change by hand. The outline on the canvas is measured, so it is right at all times.
- The format becomes version 8. Older designs open.
- `read_design` gives the selected layers as a list. No new tool.

## Approaches
1. **A type of its own (chosen).** The word and the rules that people and agents know from Figma. A group with a fill cannot exist.
2. **A frame with a mark.** Less work, but a rule that only Magenta has, and a frame whose fill and layout mean nothing.
3. **A box that Rust works out.** It cannot know the size of a text.

## Steps, each with failing tests first and a commit
1. The type `group` in Rust, with the checks, the outline for agents and the schema.
2. The window draws groups. The list, the panel and the outline know them. A click selects the group, a double-click goes in.
3. Selecting several, the box, dragging and deleting them, and the list of selected layers for agents.
4. Ctrl+G and Ctrl+Shift+G, also across frames and in turned ones, and fitting the box.
5. Resizing a group.
6. Trying it all in the real window, memory with 500 layers, the feature files, the decision and the status.

**Not in this step:** changing a color on several layers at once, and aligning them.
