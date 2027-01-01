# Canvas

**Goal:** See the design live, draw in it, and change it by hand.

A **frame** is a screen, a card or any other box that holds layers. A **page** is a canvas with frames on it.

## Works now
- Frames, text, shapes, lines and vectors, with row and column auto-layout
- A toolbar to draw with, as follows
- Shadows, and six fonts included: see `src/web/fonts.css`
- Frames can be glass, which blurs what is behind them, and can be cut to a shape that stretches with them. A shape comes from an agent; the side panel can only take it away
- Blur, blending and rotation on every layer. A blurred copy of a shape behind it is its glow. Colors mix with what is behind them in the frame around, up to the nearest one that is at the top level, or has opacity, blur, blending or rotation itself
- Film grain on frames and shapes: how strong, and how large a grain is. It lies over the fill, the photo and the stroke, and under what is in the frame. An empty frame on top lays it over all that is behind. If it has nothing but grain, clicks go through it, it takes no layers or photos, and it is selected in the layer list
- Moving, zooming and scaling, as follows
- Selecting one or several layers, and grouping them, as follows
- Pages and a layer list, as follows
- Photos in frames, as follows
- Undo and redo (Ctrl+Z, Ctrl+Shift+Z)
- Editing by hand, as follows

## Moving and zooming
- **Move the canvas** by scrolling, by dragging with Space held down, or by dragging with the middle mouse button. The last two work with every tool.
- **Zoom** with Ctrl+scroll, around the pointer, or with the keys. The percentage at the top opens a menu with the same.

| Key | What it does |
|---|---|
| Ctrl +, Ctrl − | To the next round size, around what is selected if it is in view, or else around the middle |
| Ctrl+0 | 100% |
| Shift+1, Shift+2 | Shows everything on the page, or what is selected, at 800% at most |

- From 5% to 3,200%. The keys do nothing while someone types.

## Rulers
Along the top and the left, to line things up. Their numbers and lines get finer when zooming in and rounder when zooming out.

- They count from the frame at the top level that the selected layers are in, or else from the canvas. A turned frame does not count, because it is not level.
- They mark where the selection starts and ends, also while it is dragged.
- Shift+R or the zoom menu hides and shows them. Magenta remembers that for all designs.

## Scaling
Resizing changes the box, and letters, corners and strokes keep their size. **The Scale tool (K)** makes all of it larger or smaller together, always in proportion.

- Drag a handle: the other side stays where it is, or the middle with Alt. Or type a size such as `2` or `50%` in the side panel, which goes around the middle.
- It works on one layer, several, groups and whole screens, and is one undo step. A press selects and drags as with Select.
- Places, sizes, letters, corners, strokes, shadows, blur, glass, padding and gaps go along. Blur stops at 200 and glass at 100, the most that a layer can have.
- **A size from a token or a text style** becomes a plain number in the scaled layer, because others use the token too. Colors keep their token.
- **When an agent changes what is being scaled,** so that it would come out differently, the drag is called off and Magenta says so. A new color does not matter.
- `hug` stays, and so does `fill` in what is scaled. In a row or column the others make room.
- It does not snap. A text can break its lines in another place, because letters are not exactly in proportion: 1 of 144 did in a test with all fonts.

## Drawing
The bar at the bottom of the canvas has the tools. After each use Magenta goes back to Select, with the new layer selected. The pencil and the brush stay on instead.

| Tool | Key | What it does |
|---|---|---|
| Select | V | As described under editing by hand |
| Scale | K | As described under scaling |
| Frame | F | Drag a screen, or a box that holds other layers. **Double-click** for another frame as large as the one you work in, to the right of all others. The arrow next to it has ready sizes. The canvas moves to show the new one |
| Rectangle, ellipse | R, O | Drag. Shift keeps a square or a circle |
| Line, arrow | L, A | Drag. Shift keeps it straight or diagonal |
| Pencil, brush | P, B | Drag to draw by hand, as follows |
| Text | T | Click and type. A click on a text that is there edits that one |
| Image | I | Opens the file chooser. The photo goes where a pasted one would |

- **Where it goes:** into the frame where the drag began, or onto the canvas. On a background photo that is the frame that has the photo. In a row or column it gets the place in the order that is nearest, and only its size counts.
- **Shapes and lines hold nothing,** so what is drawn over one stays a layer of its own. They have no photo and no glass; frames have.
- A click instead of a drag makes something of 100 px. Escape during a drag cancels it, and another Escape puts the tool away.
- **A line** has a length, a thickness, a color and what is at its ends. Drag either end on the canvas to change the length and the angle; Shift keeps it straight. In a row or column only its length can be dragged, and a line drawn there lies flat, because turning it takes no room.
- A text without words is not added. One that could not be saved opens again with what was typed.
- **The pencil** draws an even, smoothed line with round ends. **The brush** is thin where the hand is fast and thick where it is slow. Each line is a layer of its own and one undo step, and a press without a drag is a dot. The tool stays on until Escape or V; Escape during a line only drops that line.
- **Color and size** of the pencil and of the brush are in the side panel while one of them is on. They stay for the next lines until the design is closed. A color can be a token.
- **Afterwards** the color of a line can be changed, and the thickness of a pencil line (Stroke width). A brush line has its thickness in its outline, so it only gets thicker by making all of it larger.
- A press anywhere in the box of a line selects it, also where nothing is drawn. To reach what is under it, use the layer list.
- The keys do nothing while someone types, and the bar is away while a photo is cropped. In a narrow window the bar shows only its icons.

## Selecting and grouping
It works as in Figma, so that nobody has to learn rules of our own.

- **Click** a layer to select it. In a group that is the whole group, the outermost one. A double-click goes one level in, and from then on a click selects the other layers in there too.
- **Shift+click** adds a layer, or takes it out again, also in the layer list. A layer and one that is in it are never selected together: the later one stays.
- **A box:** drag from an empty spot to select what the box touches. With Shift it adds to the selection. The background of a frame at the top level with layers in it counts as empty, so to drag such a frame, select it first. It is only selected when all of it is in the box.
- **Several layers** can be dragged and deleted together, in one undo step. They all go equally far, so between them nothing shifts. In a row or column, those of that row move to their new place next to each other. The side panel says how many there are.
- **Ctrl+G** puts the selection in a group, and **Ctrl+Shift+G** takes a group apart. The side panel has a button for each. The group takes the place of the front layer, in the frame of that one. Layers from other frames come along and stay where they are on the canvas, also when a frame is turned. In a row or column the group becomes one item, also with a free layer in it, such as a card with its badge. Only free layers make a free group. When it is taken apart, each layer is free if it was, or if the group is.
- **A group** has a place, a size, rotation, opacity, blur and blending, but no look of its own. Between its layers, a press goes to what is behind it.
- **Resizing** a group stretches what is in it: with the handles, or with its width and height in the side panel. Letters, corners and strokes keep their size.
- **Nothing fills a group,** because the group is as large as what is in it. The side panel does not offer it there, and a layer that an agent gave `fill` gets its size in numbers at the next change by hand in the group.
- The box of a group fits what is in it. After a change by an agent or of a token it can be off until the next change by hand in the group. The outline is measured, so it is always right.
- A group goes away with the last layer in it. When a group is taken apart, its opacity goes to its layers; its blur and blending are lost.

## Copying
- **Ctrl+C, Ctrl+X and Ctrl+V** copy, cut and paste what is selected, with all that is in it. **Ctrl+D** duplicates. **Dragging with Alt** leaves the layers where they are and drags copies; letting go of Alt before the end moves them instead. Each is one undo step.
- **Where a copy goes:** into the frame or group of the original, on top and 10 px further, so that it can be seen. In a row or column right after the original. A screen goes to the right of the others.
- **With another frame selected,** it goes into the middle of that one, if it is larger than the copy. Pasting again goes on in that frame, 10 px further each time.
- **On another page** it lands at the same place as before, and what was cut comes back to where it was, also in a row, a column or a group.
- With words selected outside a field, such as a message, Ctrl+C copies those and Ctrl+X does nothing.
- **In another design,** a token or text style that is not there becomes a plain value, so the copy looks the same. One of the same name is used, also when it looks different there.
- Ctrl+V takes what was copied last, also a screenshot from another program. A copied text layer can be pasted as words elsewhere.
- In a field these keys are for the words in it.

## Pages
Each page is a canvas of its own. The list is above the layers, with the open page marked. Older designs open with everything on "Page 1".

- **+** adds a page and opens it. A click opens a page. Double-click a name, or press F2 on it, to change it.
- **Order:** drag a name up or down. A line shows the place.
- **Delete** with the cross on a row, or with the Delete key on a name that was reached with Tab. Ctrl+Z brings the page back with all its layers. The last page cannot be deleted.
- **Move layers to another page:** drag them from the canvas onto its name, which gets an outline. They keep their place on the canvas and land on top. Groups go whole, and several layers together. A layer of an opened group leaves it, as between frames.
- Undo and redo open the page that they changed, unless an agent asked for it. If the open page goes away while someone types, drags or crops, Magenta says that this was not saved.
- Something that could not be saved holds the page back once, as it does when closing.
- Each page remembers where its canvas was until the design is closed.
- Tokens and text styles are the same on all pages.
- At most 100 pages. Copying a page is not there yet.

## Layer list
- An icon says what a layer is, and how a frame lays out what is in it.
- It has the layers of the open page, folded to the frames at the top level. Selecting a layer on the canvas opens the frames around it and scrolls to its row.
- **Order:** where layers can cover each other, the front one is at the top. A row or column is in reading order, because nothing but a free layer overlaps there.
- Pointing at a row outlines that layer on the canvas.
- Double-click a name, or press F2 on it, to change it. Enter or a click elsewhere saves, Escape or an empty name leaves it as it was. A name that could not be saved opens again with what was typed. If the layer goes away meanwhile, Magenta says so.
- Which frames are open is not saved.
- Memory with 500 layers: 345 to 350 MB folded, where the old list took 344 to 355. With all 100 frames unfolded, 370 to 375 MB.

## Photos
A photo is part of a frame: it fills it, over the fill and under what is in the frame. What does not fit is cut off.
- **Drop** a JPEG, PNG or WebP on the canvas, or several. On a photo or on an empty box in a frame, it goes into that one. Anywhere else it is a new layer in the frame there, at most 800 px and no larger than the frame. An outline shows which frame is meant.
- **Paste** a copied image, such as a screenshot. It goes to the middle of the canvas, or into the selected frame if that is empty. A file copied in the file manager cannot be pasted: WebKit does not say which one it is.
- **Crop** by double-clicking a photo. Drag it, and zoom with the wheel or the slider, up to 10 times. Enter or a click elsewhere saves it as one step, Escape puts it back.
- **Brightness, contrast and grayscale** are in the side panel, under the file. 1.1 and 1.1 make light gray paper white, so that drawings from different sources match. The file stays as it is.
- **A word behind a person:** put the word in the frame of the photo, press the button at "In front" in the side panel, and drag once around the person. That part of the photo then covers what is in the frame ([issue 29](https://github.com/rahulgope45/Magenta/issues/29)). It stays on the person when the photo is cropped, zoomed, resized or turned, because the outline belongs to the photo. Drawing again replaces it, and the cross removes it. Zoom in to draw it more exactly. Another photo in the frame starts without one.
- What should lie in front of the person too, such as a button, goes beside the frame of the photo and not in it. The edge is sharp, so fine hair needs a careful outline. Magenta does not find the person by itself.
- A photo that is gone shows grey stripes. The side panel has the name of the file, and takes it out of the frame.
- The canvas gets a copy of at most 2,000 px: see [storage](storage.md).

## Editing by hand
A nudge of a gap, a color or a word should not need a request to an agent.

**Dragging**
- **Which layer:** a press inside the selected layer drags that one, so a card selected in the layer list can be dragged by any part. Otherwise it drags the layer under the pointer that a click would select.
- **Move:** at the top level and in a frame without layout, the layer follows the pointer in whole pixels.
- **Snapping:** while a layer is dragged, resized or drawn, its edges stick to the edges of its neighbors and of its frame, and its middle to their middles, from 6 px on the screen. A thin line shows to what. Ctrl turns it off for as long as it is held. A layer that goes straight to the side does not jump up or down. In a row or column there is nothing to snap to, and a turned layer that is resized does not snap.
- **In a row or column:** x and y do nothing there, so dragging changes the order. A line shows where the layer will land. A free layer is dragged, nudged and snapped as in a frame without layout, and the others pass over or under it. One that keeps its place in the order also stays under its badge.
- **To another frame:** drag a layer over it, or out onto the canvas. An outline shows which frame takes it, and in a row or column a line shows the place. It stays exactly where it was dropped, also in a frame that is turned, and lands on top. A side set to `fill` becomes a number. The frame has to be larger than the layer, so two screens do not swallow each other. An empty frame that covers all of another, such as a photo behind a title, passes what is dropped on it to the frame it is in.
- **Groups and several layers** go together to the other frame, in one undo step. A layer of an opened group stays in the group for as long as it stays in that frame, and leaves it for another one; the group then shrinks to fit. Dropping a layer on a group does not add it: that is what Ctrl+G is for.
- **Resize:** handles on the selected layer. In a row or column only right, bottom and their corner, because the frame decides where a layer starts. A side set to `hug` or `fill` becomes a number only when that side is dragged.
- **Turn:** drag the round knob outside the top right corner. In whole degrees, and near a straight or diagonal line it snaps to it. A layer turns around its middle, and the layout does not change. The outline, the handles and the ends of a gradient turn with it, and dragging follows the pointer in a turned frame too.
- Escape cancels. A press that moves less than 3 px is a click.

**Arrow keys** move the selected layers by 1 px, and by 10 px with Shift. Holding one down is one undo step, saved when it is let go. In a row or column each press moves the layer one place. In a field, the side panel and the list of pages they do what they do there.

**Text:** double-click to edit in place. Clicking elsewhere or Ctrl+Enter saves, Escape cancels, Enter starts a new line. A text that could not be saved opens again with what was typed, once no other text is being edited. Letters that are selected can get [a look of their own](tokens.md#accents).

**Direction** of a text, in the panel: *across*, or from top to bottom with *upright* letters under each other or *turned* letters on their side. The next line is on the left, as in Japanese, and *left* in Align is then the top. It wraps when its height is a number or fills. While it is edited in place, its letters are turned.
- A column frame that hugs its width is one line too narrow around an upright text that fills its height and wraps. `look` reports it; give the frame or the text a width.

**Delete:** Delete or Backspace removes the selected layers with everything in them. Ctrl+Z brings it back. Someone who goes through the layer list with Tab deletes the layer they are at. These keys do not delete a layer in the side panel, during a drag, or when an agent has just taken away the field that was typed in.

**Side panel**
- A field for each property: numbers, choices, switches, and colors. A vector's path and view box are only shown.
- **Padding** takes one value, or two such as `96 48` for top and bottom, and left and right. Four go around from the top. The button next to it opens a field for each side. All of them take tokens.
- **Place** is there for a layer in a row or column. "Freely" takes it out of the layout: the others close up, x and y place it in the frame, and by hand it stays where it was. Such a layer can lie behind the others as a photo, or on a corner as a badge. With width and height at `fill` it covers the frame, also its padding. A frame that hugs does not count it.
- Properties that do nothing are hidden: x and y in a row or column, unless the layer is free; gap, padding, align and justify without a layout.
- Where tokens work, pick one from a list or type a value. An empty field goes back to the default, or removes a fill or stroke.
- The swatch of a color opens the picker under it: saturation and brightness, hue, opacity, and red, green and blue. The canvas shows the color while you drag; letting go saves it as one step. Escape goes back during a drag, and closes the picker otherwise. The arrow keys work too, with Shift for larger steps. Choosing a color where a token was replaces the token there, not the token itself.
- A fill, a stroke and the color of a text can also be a straight or round gradient, chosen in the same place. Press the bar to add a color, drag a color along it, and remove one with Delete. Two to eight colors, each of which can be a token. While it is open, its ends are on the canvas in place of the handles for resizing: drag the first or last color of a straight one, or the middle and the edge of a round one. Near a straight or diagonal line it snaps to it. A text shows its first color while it is edited in place.
- A straight gradient goes by an angle, or by two points as parts of the box: *By* in the panel changes between them. With points it looks the same as with the angle. Back with an angle it starts and ends within the box, so points outside it or off its middle can look different. Points can lie anywhere, also outside the box, so a gradient can start and end on the edges of a turned shape. An end that is dragged goes exactly there, and is straight or diagonal if it nearly is.
- Enter or leaving the field saves, Escape restores it. A refused value stays in the field, and the message says what is allowed. It goes when the property is put right in another way, such as with a token.
- Ctrl+Z undoes the typing first, here and in a text on the canvas. Once there is none left, it undoes the last change.
- Closing the window or the design saves what is being typed, in a field or on the canvas. If that is refused, it stays open once and says why.

**Nothing selected:** the side panel has the tokens and text styles of the design, see [tokens](tokens.md).

**Always**
- Each drag, text edit or field change is one batch of operations when it ends, so one save and one undo step.
- Only the properties that were touched are sent, so an agent's work on the same layer stays.
- If the layer disappears during a drag or text edit, for example because an agent deletes it, the edit stops and Magenta says so.

**Not yet:** changing a color of several layers at once, aligning them, equal distances while dragging, hiding or locking layers, an eraser, changing a drawn line point by point.

## Approaches
1. **Preview in the window, one operation at the end (chosen).** The window draws a preview over the saved design. Smooth, and nothing is saved until the user lets go.
2. **An operation for each movement.** Simpler, but one drag would fill the 200 undo steps and write the file 60 times a second.
3. **Blocking drags in rows and columns** instead of reordering. Simpler, but the order could then only be changed by an agent.

## Done when
A person can fix spacing, color and text without asking the agent.

## Notes
Code: `src/web`. `Toolbar.tsx` has the tools, `draw.ts` what they make and `arrow.ts` the outline of an arrow; a new layer is a preview with a `place` until it is saved (`tree.ts`). `Canvas.tsx` has the pointer, `NodeView.tsx` the text field, `Panel.tsx` the side panel, with `Row.tsx` for one property, `Picker.tsx` and `color.ts` for colors, `Gradients.tsx` and `gradient.ts` for gradients, and `Design.tsx` for nothing selected. `Layers.tsx` has the list, `layers.ts` its order. `Pages.tsx` has the pages and `pages.ts` its rules; a tree is always one page, and the canvas is made anew for each. `several.ts` has the rules for selecting, and `group.ts` those for groups: `fitted` adds to a change what makes the groups around it fit. `drop.ts` has those for another frame, `copy.ts` those for copies, `snap.ts` those for what sticks, `zoom.ts` those for the canvas, `ruler.ts` the rulers, `scale.ts` those for the Scale tool and `nudge.ts` those for the arrow keys. `pen.ts` makes a layer of what the hand drew, and `Pen.tsx` has its color and size. Over one, the canvas shows copies of what is dragged and hides the layers themselves, because in their own frame they could be cut off. Three things keep it fast: pan and zoom move one element without React (`Canvas.tsx`); a design with blur or glass is drawn once when the canvas starts to move, and again 200 ms after it stops, so while you zoom it is not quite sharp; and unchanged nodes stay the same object so React skips them, also under a preview (`tree.ts`).

Clipped boxes use `overflow: clip`, not `hidden`: the browser scrolls a hidden box to follow someone who types.

Tried in WebKitGTK 2.54: the clipboard keeps data of a kind of our own (`application/x-magenta`) next to plain words, also between two designs. A `textarea` with `field-sizing: content` takes the place of a text at exactly the same size, and grows with it. Pressing a button or the canvas takes the focus out of a field. A captured pointer keeps sending moves outside the canvas. WebDriver lets go of the wrong button after a press with the middle one, so that was tried with input from `org.gnome.Mutter.RemoteDesktop`. Reading where a layer is after moving another one makes WebKit work out the whole layout again, so with many outlines all are measured first: 17 ms a frame instead of 74 with 400 layers. A hidden `<input type="file">` opens the file chooser of the desktop, but not while WebDriver controls the window.
