# Tokens and text styles

**Goal:** One change updates every design.

## Works now
- Color and number tokens, used as `$name`, also in shadows, in the colors of a gradient and in the size of a text style
- Text styles: a name for a font, size, weight and line height. The color and alignment stay the text's own.
- With nothing selected, the side panel lists both, to add, change or delete
- Missing or wrong-type tokens are rejected, and so is deleting a token or style in use
- `look` points out a text that has the letters of a style but does not use it

## To do
- Light and dark values
- Renaming a token or style

## How a text uses a style
A text has a style, or its own four properties. Never both, so it is always clear where a value comes from.

| Change | Result |
|---|---|
| Choose a style | The text's own four go away |
| Choose "No style" | It keeps its look: the four are filled in from the style |
| Set one of the four on a text with a style | Refused. The message names the style, `set_text_style` and `style: null` |

## Approaches
1. **A style or your own values (chosen).** Nothing to look up when a text looks wrong, and a restyle reaches every text.
2. **A style with exceptions.** Closer to CSS, but texts drift from their style one by one, and neither a person nor an agent sees it.
3. **Copy the values into the texts.** Simple to draw, but then each change of a style has to rewrite all of them.

## Done when
Changing a brand color or heading style updates every use, on the canvas and in exports.

## Notes
- Width, height, position, font family, weight and line height do not accept tokens.
- `Doc::letters` in `crates/core/src/doc.rs` and `letters` in `src/web/token.ts` are the only places that decide between a style and a text's own values.
- `set_text_style` changes only the properties it is given, like `update`, so a person and an agent can change one style at the same time.
- The canvas shows a token's new color when you let go in the picker, not while dragging.
