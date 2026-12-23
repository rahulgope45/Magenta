# Look: picture and checks

**Goal:** Let the agent see its work and catch mistakes before the person does.

## Works now
- Nothing yet

## To do
- The `look` tool: a picture and the likely mistakes in one answer ([plan](../plans/06-look.md))

## Done when
The agent draws a card, looks at it, and fixes a planted mistake without help.

## Approaches
Approved 2026-12-23: **one tool, `look`**, that returns the picture and the mistakes together. An agent cannot skip the checks, and both describe the same drawing. Each look costs an image, up to about 3,100 tokens. The other way was two tools: checks alone would be cheaper, but agents have to remember both.

## What is checked
Hints for the agent. Nothing is ever refused because of them: some overlaps are deliberate. A difference of 1 px or less is ignored, and so is anything with opacity 0.

| Check | Reported when | Not reported |
|---|---|---|
| `overflow` | A node sticks out of the frame it is in, or is cut off by it (`clip`). Text needs more room than its own box has | |
| `overlap` | Two nodes in the same frame, or at the top level, partly cover each other. Text lies under a later node that has a fill | One fully inside the other. Two vectors, which are often one icon. Frames without fill, stroke, shadow or children |
| `contrast` | Text is below 4.5:1, or below 3:1 from 24 px, or from 18.66 px at weight 700 | Text whose background is unclear: see below |
| `fixedValue` | A color or measure is exactly the value of a token | 0, and a stroke width of 1 |
| `lastLine` | A paragraph that wraps ends in a line of one word | A line the author ended with a line break |

**Background of a text:** the fills behind it, from the inside out, with their transparency and opacity, until nothing shines through. It is unclear when that never happens, when a frame on the way does not hold the whole text, or when a vector or a partly covering node lies between. The ids of these texts are listed as not checked.

## Notes
Sizes and line breaks are not in the document; only WebKit knows them. So a hidden second window (decision 13) draws and measures, and `crates/core` applies the rules above. The app must be running.
