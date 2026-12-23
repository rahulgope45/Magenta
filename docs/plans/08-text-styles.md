# Stage 8, part A: Text styles and a token panel, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** Changing a heading style or a brand color once updates every use, by hand or by an agent.

**Architecture:** A design holds named text styles next to its tokens. A text either names a style or has its own font, size, weight and line height, never both. Rust holds that rule; the window looks a style up when it draws, as it does for tokens. With nothing selected, the side panel edits the tokens and styles of the design.

**Tech stack:** Rust 1.100, React 19, TypeScript run by Node 24, Tauri 2.13.

**Spec:** `docs/features/tokens.md`, `docs/decisions.md` (4, 14, 22 and 23).

Part B, components, gets its own plan and pull request after this one is merged.

## Constraints
- No new dependency or agent tool. One new operation: `set_text_style`.
- Every change is an `Op`, also from the panel.
- Files of version 1 open unchanged. They are saved as version 2 at the next change.
- `src/web/generated` is written by `cargo test` only.
- Try everything with `MAGENTA_DIR` set to a scratch folder, never on the user's own `~/Magenta`.
- Every task ends with all checks in `CLAUDE.md` passing and one commit. Pushing is `/ship`.

## Limits, measured in the finished app
- 500 nodes and a layer selected: at most 350 MB, and at most 10 MB more than `main`, measured in turn.
- Dragging: median 17 ms per frame, 95% under 34 ms, as in stage 7.
- A changed style that 500 texts use is on screen within 100 ms.
- Less than 1% of a core when nothing happens.

## The format
```json
{ "version": 2, "textStyles": { "heading": { "font": "Inter", "size": "$big", "weight": 700, "lineHeight": 1.2 } } }
```
A text with `"style": "heading"` has no `font`, `size`, `weight` or `lineHeight` of its own. Its color and alignment stay its own.

| Change | Result |
|---|---|
| `style` set on a text | Its own four go away |
| `style` set to null | It keeps its look: the four are filled in from the style |
| One of the four set on a text with a style | Refused, and the message names the style |
| A style deleted that a text uses | Refused, as for tokens |

## Review focus
1. An old file: opens, looks the same, and is only written again at the next change.
2. A batch that makes a style and uses it, in either order, and one that removes both.
3. A style's size is a token: deleting the token is refused, changing it changes the texts.
4. A field in the panel for a token or style: the value is saved before the next action, and a refused one stays (stage 7).
5. Selecting and clearing the selection while something is typed in either panel.

---

### Task 1: The format and the operation
**Files:** `crates/core/src/{value,node,doc,op,outline,check,contrast,drawing}.rs`, `ops.schema.json`, `typescript.rs`; tests next to them and in `crates/core/tests`

- [x] Failing tests: the table above; a version 1 file opens and saves as version 2; a style is read with its defaults and refuses unknown properties; a missing style and a missing token in a style are named; the outline lists styles and does not repeat them on each text; contrast and overflow use the size of the style.
- [x] Implement. `Doc::letters` is the only place that decides between a style and a text's own values.
- [x] A hint in `look`: a text whose own four are exactly those of a style, apart from the defaults.
- [x] `ops.schema.json` and the instructions for agents. Commit the generated types.
- [x] Commit: `Give designs text styles`

### Task 2: Styles in the window
**Files:** `src/web/{token,tree,fields}.ts`, `NodeView.tsx`, `Canvas.tsx`, `Panel.tsx`, `look.tsx`

- [x] Failing tests: `letters` takes the style, also in a preview that still has the old four; a change of a style renews the styles and no nodes; a text with a style shows no fields for the four.
- [x] Draw with it. A selected text gets a list of styles, with `No style`.
- [x] Commit: with task 1, because the generated types tie them together

### Task 3: The panel for the design
**Files:** `src/web/{Panel,Design,Row,Editor}.tsx`, `whole.ts`, `styles.css`

- [x] With nothing selected, the panel lists colors, numbers and text styles. Each can be changed, added and deleted.
- [x] A saved value does not jump back while the design is fetched.
- [x] Try in the finished app: add, change and delete each kind; a refused value and name; deleting one in use; everything with the keyboard only; an agent changing what is being typed in; Ctrl+Z after each.
- [x] Commit: `Edit tokens and text styles in the panel`

### Task 4: Measure and document
- [x] Measure every limit, `main` and this branch in turn. One run with the real Claude Code.
- [x] Update `docs/features/tokens.md`, `docs/status.md`, `docs/decisions.md`, `CLAUDE.md` and the whole `README.md`.
- [x] Commit: `Document text styles`

## Not in this stage
Light and dark values, renaming a token or style, sharing them between designs, several styles in one text.
