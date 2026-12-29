# Tokens and text styles

**Goal:** One change updates every design.

## Works now
- Color and number tokens, used as `$name`, also in shadows, in the colors of a gradient and in the size of a text style
- Text styles: a name for a font, size, weight, line height, letter spacing and italics. The color and alignment stay the text's own.
- Accents: words or letters in a text with another font, weight, slant or color, also when the text has a style
- With nothing selected, the side panel lists both, to add, change or delete
- Missing or wrong-type tokens are rejected, and so is deleting a token or style in use
- `look` points out a text that has the letters of a style but does not use it

## To do
- Light and dark values
- Renaming a token or style

## How a text uses a style
A text has a style, or its own six properties. Never both, so it is always clear where a value comes from.

| Change | Result |
|---|---|
| Choose a style | The text's own six go away |
| Choose "No style" | It keeps its look: the six are filled in from the style |
| Set one of the six on a text with a style | Refused. The message names the style, `set_text_style` and `style: null` |

## Accents
A text follows one style, and some of its words look different: `{ "words": "calm", "nth": 1, "italic": true }`. What an accent does not say is as in the rest of the text, so a restyle reaches it too.
- **By hand:** double-click a text and select letters in it, or select them in the field *Text*. The side panel then has their font, weight, italics and color. The × makes them look like the rest again.
- While a text is edited in place, all of it has one look.
- Typing keeps accents on their words, also when such a word is changed. An accent goes away with its word.
- `nth` counts every place where the words are, also inside other words.
- The size and letter spacing cannot differ: the height of a line follows from the size of the text.

## Approaches
1. **A style or your own values (chosen).** Nothing to look up when a text looks wrong, and a restyle reaches every text.
2. **A style with exceptions.** Closer to CSS, but texts drift from their style one by one, and neither a person nor an agent sees it.
3. **Copy the values into the texts.** Simple to draw, but then each change of a style has to rewrite all of them.

## Done when
Changing a brand color or heading style updates every use, on the canvas and in exports.

## Notes
- **Places and sizes** (x, y, width, height) accept number tokens too, so what lines up with the padding of its frame stays in line when that changes. Dragging, resizing or scaling replaces the token with a number, only on the sides that change. Tokens are not below 0, so neither is such a place. A group has only numbers, because Magenta measures it.
- Font family, weight and line height do not accept tokens.
- `accent.rs` in `crates/core` checks accents, and `accents.ts` in `src/web` places them, changes a part of one, and moves them while someone types.
- `Doc::letters` in `crates/core/src/doc.rs` and `letters` in `src/web/token.ts` are the only places that decide between a style and a text's own values.
- `set_text_style` changes only the properties it is given, like `update`, so a person and an agent can change one style at the same time.
- The canvas shows a token's new color when you let go in the picker, not while dragging.
