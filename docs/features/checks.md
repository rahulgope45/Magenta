# Look: picture and checks

**Goal:** Let the agent see its work and catch mistakes before the person does.

## Works now
- `look`: a picture of the design, or of one node in its place, and the likely mistakes in it. The picture is up to 2x and at most 1,568 px on its long side.
- `id` takes one node, or a list of up to six on the same page: a picture of each, and one list of findings for all ([issue 32](https://github.com/rahulgope45/Magenta/issues/32)). The design is drawn and measured once.
- `layers` in the answer: the x, y, width and height that each layer ended up with, in the frame it is in and before it is turned, so that they fit in an operation. `letters` is around the visible letters of a text, with the baseline of its first line ([issue 25](https://github.com/rahulgope45/Magenta/issues/25)). About 12,000 characters at most, and less next to five or six large pictures, because Claude Code refuses an answer of 25,000 tokens; then the deepest layers are left out and counted, and `id` gives those of one part.
- A group in `layers` reaches from its x and y to the far edge of what is in it. The size that is saved can be off, because an agent does not know how large a text is.
- It works while the user edits, and when Magenta is minimised. The user sees nothing of it.
- Tried with Claude Code: it found and fixed three planted mistakes without help ([results](../decisions.md#stage-6-results-2026-12-23)).

## To do
- Nothing planned. Ideas: warn about fonts that are not installed; compare with a reference picture.

## Approaches
Approved 2026-12-23: **one tool, `look`**, that returns the picture and the mistakes together. An agent cannot skip the checks, and both describe the same drawing. Each look costs an image, up to about 3,100 tokens. The other way was two tools: checks alone would be cheaper, but agents have to remember both.

## What is checked
Hints for the agent. Nothing is ever refused because of them: some overlaps are deliberate. A difference of 1 px or less is ignored, and so is anything with opacity 0.

| Check | Reported when | Not reported |
|---|---|---|
| `overflow` | A node sticks out of the frame it is in, or is cut off by it (`clip`). Text needs more room than its own box has | Artwork without words in it. A layer without words that was placed freely, in a frame without a row or column, and is partly cut off |
| `overlap` | Two nodes in the same frame, or at the top level, partly cover each other. A later node paints a fill or words over the words of an earlier one, also when either is deeper inside. The part of a photo that is in front covers more than three quarters of the letters of a text in its frame; then the contrast is not checked | Unless words are hidden: words over the edge of a photo that are easy to read, one fully inside the other, two layers without words, anything on a drawing, and a card with words over a box without any. Two vectors, which are often one icon. Frames without fill, stroke, shadow or children. What is in a tilted frame |
| `contrast` | Text is below 4.5:1, or below 3:1 from 24 px, or from 18.66 px at weight 700 | Text that is blurred, blended or tilted: see below |
| `fixedValue` | A color or measure is exactly the value of a token. A text has exactly the letters of a text style | A token that is only used for other kinds of measure, such as a radius for a gap. A color in a gradient, if its token is used but in no gradient: it draws light or metal. 0, and a default nobody chose: text size 16, text color `#1A1A1A`, stroke width 1 |
| `lastLine` | A paragraph that wraps ends in a line of one word | A line the author ended with a line break |

**On purpose:** a layer names the checks that should not report it again, as `"intended": ["overlap"]`, in the layer that the finding has as `id`. Then `look` only counts them, as `intended` ([issue 33](https://github.com/rahulgope45/Magenta/issues/33)). It is for all findings of that kind for the layer, also later ones. The side panel does not show it, because only agents get findings.

**Letters:** whether words overlap something goes by the letters that can be seen, and not by the lines they are in, which are twice as high for a large word.

**Words over the edge of a photo** are no mistake if the part on the photo is easy to read, which the picture says. So a look at the photo alone does not report them, because the words are not checked then. Until the picture has answered they are kept apart, so that they take no room from other findings (`pending` in `check.rs`).

**A group** paints nothing, so the checks look at its layers as if the group was not there. Only one that is blurred, blended or tilted counts as a layer, because it is artwork as a whole.

**Artwork** is a layer with blur, a blend mode, a shape it is cut to, or a rotation that is not a quarter turn. Such layers lie over each other and stick out on purpose. Of a tilted layer only the upright box around it is measured, so what is in it cannot be compared.

**A drawing** is artwork, a vector, a line, a glow that fades out, or a frame with nothing but those. Nobody sees where its box ends, so a label may lie on its edge. A glow is a radial gradient that ends clear: a linear one always has sides. Where a frame cuts off a part of a drawing, or the box of a glow is too small for it, there is a line that can be seen. Words that cross that line are reported, and those on the other sides are not.

**A card over a box:** words may lie over the edge of a box without any, such as a sun, when they are on a card of their own, however deep in the layer that is: glass, a picture, or a fill that is at least half opaque. It may be tilted or cut to a shape, but not blurred or blended. Other words are reported if they cross the edge of the box, and the empty part of their frame is not. A border through words is reported too, whichever of the two was drawn first.

**The top level** is stricter: pages without words should not lie over each other either.

**Accents** with a color or weight are checked for contrast on their own, because thinner words need more of it, and the message names the words. A text that is all accents is judged by those.

**Background of a text:** the fills behind it, from the inside out, with their transparency and opacity, until nothing shines through. It is unclear when that never happens, when a frame or shape on the way does not hold the whole text, which an ellipse does not in its corners, when a vector, a line or a partly covering node lies between, or when a blur, a blend mode, a tilted layer, or glass or a shape next to it has a part in it. In a tilted frame, a fill next to the text is unclear too, because its upright box can hold a text that is beside it. Under a text on glass, what lies near it counts too, because the glass spreads it.

**Grain** makes a text unclear that would be easy to read on the plain color, because on white it can only get darker. It counts behind the words as far as it can be seen, and over them. Then the picture says whether it is too much.

**Unclear ones are checked in a picture.** The page hides these words, and `look_words` compares their color with the pixels that were behind them: photos, gradients, glass and grain. A text is hard to read when more than a fifth of them has too little contrast, so a thin bright line behind it is no trouble. What the part of a photo in front covers is left out, because no letters can be seen there. Only texts that are blurred, blended or tilted, or in a frame that is or that has opacity, stay not checked, and their ids are listed.

## Notes
- A look waits at most 15 s for the ones before it and draws for at most 10 s, because `magenta-mcp` gives up after 30 s.
- The picture has to be tried at a display scale of 200% too: `GDK_SCALE=2 GDK_BACKEND=x11`. WebKit captures in the pixels of the screen, so the page divides by `devicePixelRatio`.
- Sizes and line breaks are not in the document; only WebKit knows them. So a hidden second window (decisions 13 and 21) draws and measures everything, also for a look at one node, and `crates/core` applies the rules above. The app must be running.
- **Glass in the frame of a photo** does not see the part of the photo in front, which is painted after it.
- **Glass:** WebKit leaves `backdrop-filter` out of pictures. So the page first takes a small picture without the glass and what is over it (`look_behind`), blurs it itself, and puts it under each glass frame, in a box around it. `glass.ts` decides which frames can share one. Not with a CSS blur on each frame: with about 40 of them WebKit never finished the picture.
- **Letters:** WebKit only says roughly where the ink of a letter is, and nothing of the empty strip beside it. So from 40 px on, `place.ts` draws each letter once and looks for its edges. Within 2 px of the picture at 300 px, tried with three fonts. In lines that go from right to left it is WebKit's own answer.
- `src-tauri/src/look.rs` opens the window, `src/web/look.tsx` is its page. It draws with the same `NodeView` as the canvas.
