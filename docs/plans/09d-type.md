# Stage 9D: type

**Goal:** headlines with character. A text follows one style, and any word or letter in it can look different.

**State:** approved on 2026-12-26: the five fonts, and changing one word or letter of a text that follows a style. Built: see [decision 29](../decisions.md).

## What it looks like in the format (version 6)
| Property | On | Value |
|---|---|---|
| `letterSpacing` | texts and text styles | -0.5 to 2, a part of the font size. 0 is the font's own |
| `italic` | texts and text styles | `true` or `false` |
| `accents` | texts | Words that look different: at most 50 |

```json
{ "text": "Find your calm", "style": "heading", "accents": [{ "words": "calm", "nth": 1, "italic": true, "font": "Fraunces", "color": "$brand" }] }
```
- An accent has `words` and at least one of `font`, `weight`, `italic` and `color`. The rest comes from the text or its style.
- `words` can be a single letter. `nth` says which one, when they are in the text more than once.
- Words and not positions: an agent counts letters badly, and words stay right when the text around them changes.
- No size or letter spacing of its own, because the height of a line follows from the size of the text.
- Accents cannot overlap. An accent whose words are not in the text is refused. When only the text changes, accents whose words are gone go away.

## Fonts that come with the app
All are free (OFL-1.1), from Fontsource, like Inter. WebKit loads a font only when a design uses it.

| Font | For | Weights | Its own italic |
|---|---|---|---|
| Inter | Everything | 100 to 900 | Yes |
| Fraunces | Soft, warm headlines | 100 to 900 | Yes |
| Instrument Serif | Thin, elegant headlines | 400 | Yes |
| Bricolage Grotesque | Bold headlines with character | 200 to 800 | No, slanted by WebKit |
| Space Grotesk | Technical headlines, dashboards | 300 to 700 | No, slanted by WebKit |
| JetBrains Mono | Numbers and code | 100 to 800 | Yes |

## Steps, each a commit
1. **Letter spacing and italics** in Rust, the window and the panel. Version 6.
2. **Accents** in Rust: reading, changing the text, tokens, contrast, and what agents read about them.
3. **Accents in the window:** drawing and measuring them. By hand: select letters in a text and change them in the panel. Typing in a text keeps its accents in place.
4. **Fonts**, with a list in the panel, and told to agents.
5. **Try it** in the real window, measure memory, and write down the results.

## Limits
- At most 350 MB with 500 simple nodes, and 450 MB with four rich pages, as before.
- The schema for agents stays short.
