# 10F Pages, and moving layers between frames

Goal: a design has several pages, each a canvas of its own, and a layer can be dragged from one frame to another.
Asked for by the user on 2026-12-28, on the same branch as export. It works as in Figma, so nobody learns rules of our own.

**Words:** a *page* is a canvas. A *frame* on it is a screen or a box. Until now the docs said page for a frame at the top level.

## Steps, one commit each
1. **Between frames.** Drag a layer onto another frame, or out onto the canvas.
   - The frame under the pointer takes it, if it is larger than the layer. An outline shows which one, and in a row or column a line shows the place.
   - The layer stays where it is on the canvas, also when a frame is turned. What it filled becomes a number.
   - A group goes as a whole. A layer in an opened group leaves it only for another frame. Dropping on a group does not add to it.
   - A double-click on Frame adds one to the right, as large as the one the user works in.
2. **Pages in the format** (version 9). `pages` with an id, a name and `roots` takes the place of `roots`. An older file opens with everything on "Page 1".
   - One new operation, `set_page`: adds, renames, moves or deletes a page. The last page cannot be deleted.
   - `parent` can be the id of a page. `null` works as before while there is one page, and is refused with the ids when there are several, so nothing lands on a page nobody meant.
   - Everything that draws or checks gets a design with only one page, so it does not have to know about pages.
3. **Agents.** The same four tools. `read_design` gives the open page and names the others. Ids of pages work where ids of layers do.
4. **The window.** A list of pages above the layers: add, rename, drag to reorder, delete.
   - Layers dropped on the name of a page go there, and keep their place on the canvas.
   - Each page remembers where its canvas was until the design is closed. Undo opens the page that it changed.
5. **Export and home page.** With nothing selected, the open page is exported. The small picture shows the first page.
6. **Finish:** all checks, the window tests, memory, docs and a decision.

## Not now
Copying a page, dragging in the layer list, and copy and paste between pages: the last one comes with step 7 of the [plan](10-v1-for-people.md).
