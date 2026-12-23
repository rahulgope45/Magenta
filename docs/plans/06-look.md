# Stage 6: Look, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** Claude Code sees what it drew, with a list of likely mistakes, and fixes them before the user has to point them out.

**Architecture:** A new tool, `look`, goes through the private socket like the others. The app copies the open design, then lets go of its state, so the user can keep working. A hidden window draws the copy with the same components as the canvas and sends the measured boxes to Rust. `crates/core` turns those into a crop and a list of findings, WebKit takes the picture, and the window is closed.

**Tech stack:** Rust 1.100, Tauri 2.13, `webkit2gtk` 3, `cairo-rs` 0.22, React 19, Vite 8.

**Spec:** `docs/features/checks.md` (the rules of each check), `docs/decisions.md` (4, 9, 13, 15, 20).

## Constraints
- New direct dependencies of `src-tauri`, approved 2026-12-23: `webkit2gtk` 3 with `v2_40`, and `cairo-rs` 0.22 with `png`. Tauri already brings in both. Nothing else: base64 comes from `webkit2gtk::glib::base64_encode`.
- One new agent tool: `look`. It is read-only.
- `unsafe_code` stays forbidden.
- The state is never locked while the window draws.
- At most one hidden window at a time, and none left open: not after an error, a timeout or closing Magenta.
- Try everything with `MAGENTA_DIR` set to a scratch folder, never on the user's own `~/Magenta`.
- Every task ends with all checks in `CLAUDE.md` passing and one commit. Pushing is `/ship`.

## Limits, measured in the finished app
- A look at a 500-node design is answered within 2 seconds.
- Ten seconds after a look, the app is within 20 MB of what it used before, and under 350 MB with 500 nodes.
- The stage 4 limits still hold when nobody looks: under 1% of a core when idle.
- A picture is at most 1,568 px on its long side, which every current Claude model accepts. It is drawn at up to 2x.

## The tool
| Tool | Arguments | Answer |
|---|---|---|
| `look` | `design`, `id?` | The text below, then a PNG |

```json
{"design":"Brand","shown":{"x":0,"y":0,"w":640,"h":480,"scale":2},
 "findings":[{"check":"overflow","id":"title","message":"\"Title\" sticks out 12 px on the right of \"Card\" (card)."}],
 "notShown":0,"contrastNotChecked":["badge"]}
```
- Without `id`, the whole design. With `id`, the picture is cut to that node, with what is really around and behind it. Only findings about that node and what is in it are listed.
- `shown` is in the design's own pixels. The background is the canvas color, `#ecece8`.
- Findings come in the order `overflow`, `overlap`, `contrast`, `lastLine`, `fixedValue`, and in drawing order within each. At most 50 are listed; `notShown` counts the rest. `contrastNotChecked` lists at most 20 ids.

| Situation | Message |
|---|---|
| Another design is open | `"Brand" is not open; "Shop" is. Read it first.` (as for the other tools) |
| The design is empty | `"Brand" is empty, so there is nothing to see.` |
| No picture within 10 seconds | `Magenta could not draw this in time. Try again, or ask the user to look at its window.` |
| Drawing failed | `Magenta could not draw this: <reason>` |

## Review focus
Likely problems. Each has a test, or a step to try by hand, in the task named.
1. The user closes Magenta during a look. Tauri exits only when no window is left, so the hidden one would keep it running unseen, holding the folder. It must exit (task 3).
2. The user edits, undoes or opens another design during a look: they never wait, and the picture and findings are of one and the same state (task 3).
3. A node inside a row that fills its width: it is measured in its real place, not alone (task 3).
4. One node far away, or a design 20,000 px wide: the picture stays within its limit and the call still works (tasks 1 and 3).
5. An icon of several paths, or a badge inside a card: no false overlaps that teach agents to ignore the list (task 1).

## Files
| File | Holds |
|---|---|
| `crates/core/src/drawing.rs` | What the window measured, and the crop that follows from it |
| `crates/core/src/check.rs`, `contrast.rs` | The findings; the background and contrast of a text |
| `crates/agent/src/{wire,tools,mcp,socket}.rs` | The request, the tool, and answers with a picture |
| `src-tauri/src/look.rs` | The hidden window, its commands and the picture |
| `src-tauri/src/{state,agents,lib}.rs` | The copy of the design to look at; closing |
| `src/web/look.html`, `look.tsx`, `measure.ts`, `lines.ts` | The page in the hidden window |

---

### Task 1: The findings
**Files:** create `crates/core/src/{drawing,check,contrast}.rs`; modify `crates/core/src/lib.rs`; tests in `crates/core/tests/check.rs`

**Produces:**
```rust
#[derive(Deserialize, TS)] pub struct Drawn { pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub text: Option<Written> }
/// `x` and `w` span the words. Heights follow from the lines, because WebKit measures glyphs, not line heights.
#[derive(Deserialize, TS)] #[serde(rename_all = "camelCase")]
pub struct Written { pub x: f64, pub w: f64, pub lines: u32, pub last_word_alone: bool }
pub type Drawing = BTreeMap<String, Drawn>;                    // by node id, in the design's pixels
#[derive(Serialize, TS)] pub struct Crop { pub x: f64, pub y: f64, pub w: f64, pub h: f64, pub scale: f64 }
#[derive(Serialize)] #[serde(rename_all = "camelCase")]
pub struct Findings { pub findings: Vec<Finding>, pub not_shown: usize, pub contrast_not_checked: Vec<Id> }
#[derive(Serialize)] pub struct Finding { pub check: Check, pub id: Id, pub message: String }
pub enum Check { Overflow, Overlap, Contrast, LastLine, FixedValue }   // camelCase in JSON
impl Doc {
    pub fn check(&self, node: Option<&str>, drawing: &Drawing) -> Result<Findings, EditError>;
    pub fn crop(&self, node: Option<&str>, drawing: &Drawing) -> Result<Crop, EditError>;
}
```
The types for the window are exported to `src/web/generated`, as in `typescript.rs`.

- [x] Failing tests for `crop`: it holds every box, also of nodes that stick out, but not what a `clip` frame hides; 32 px of room is added on each side; `scale` is `min(2, 1568 / longer side)`; a node 20,000 px away gives a scale under 0.1 and no error; an unknown `id` names it; boxes of 0 px still give at least 1 x 1.
- [x] Failing tests, one for each row and each exception in the table of `docs/features/checks.md`, with these values:
  - `overflow`: 12 px on the right is reported with side and amount; 1 px is not; with `clip` the message says `is cut off`; text of 2 lines of 16 px at line height 1.5 in a box of 48 px is fine, and in one of 40 px is not.
  - `overlap`: two cards sharing 10 x 10 px; a badge inside a card; an icon of three vectors; text under a later frame with a fill, and under one without; an empty frame without fill.
  - `fixedValue`: `#ffffff` with a token `#FFFFFFFF` is found; a gap of 16 with tokens `space` and `text` of 16 names both; 0 and defaults are not (defaults added after the review); shadow colors are.
  - `lastLine`: follows `last_word_alone`.
- [x] Failing tests for contrast: `#777777` on `#FFFFFF` is 4.47 and reported, never shown rounded up to 4.5; the same at 24 px is not; at 19 px it depends on weight 700; `#00000080` on white counts as mixed; opacity 0.5 on a white card with black text on black gives the mixed result; white text on a card without fill, text half outside its card, and text over a vector are in `contrast_not_checked` and not in `findings`.
- [x] Failing tests for the limits: 60 findings give 50 and `not_shown` 10; the order is as above; with `node`, findings about other nodes are left out; a node missing from the drawing is skipped; 5,000 nodes in one frame take under 200 ms in a release build.
- [x] Implement. For contrast, carry two colors outward, the text's and its background's. Put each fill under both, then apply the frame's opacity to both, and stop when both are opaque. The ratio is WCAG 2's.
- [x] Commit: `Find likely mistakes in a drawn design`

### Task 2: Answers with a picture
**Files:** modify `crates/agent/src/{wire,tools,mcp,socket,lib}.rs`, `src-tauri/src/{state,agents}.rs`; tests in `crates/agent/tests/{mcp,socket}.rs`, `src-tauri/src/state.rs`

**Produces:**
```rust
pub enum Request { /* as before */ Look { design: String, id: Option<String> } }
pub struct Answer { pub text: String, pub picture: Option<String> }   // PNG as base64
impl From<String> for Answer;
pub type Reply = Result<Answer, String>;
// in state.rs: a copy to draw, after checking the name and that the node exists
pub struct Sight { pub design: DesignName, pub doc: Doc, pub id: Option<String> }
impl State { pub fn sight(&self, design: &str, id: Option<String>) -> Result<Sight, String>; }
```

- [x] Failing tests in `mcp.rs`: `look` reaches the app with `design` and `id`; the result has a text item, then `{ "type": "image", "data": …, "mimeType": "image/png" }`; a text-only answer is unchanged; `look` without `design` and with an unknown argument is refused as for the other tools; `tools/list` marks it `readOnlyHint: true`.
- [x] Failing test in `socket.rs`: a picture of 8 MB arrives whole.
- [x] Failing tests on `State::sight`: no design open; another design open; an empty design; an unknown `id`; a later edit does not change the copy.
- [x] Implement. `State::answer` refuses `Look` with `Magenta could not draw this: no window`, because `agents.rs` handles it from task 3 on.
- [x] In the instructions, replace the line `You cannot see the result…` with `After drawing, call look. Fix what is wrong and look again; some findings are deliberate, so judge them by the picture.` Keep them under 1,000 characters.
- [x] Commit: `Let agents receive pictures`

### Task 3: The hidden window
**Files:** create `src-tauri/src/look.rs`, `src/web/{look.html,look.tsx,measure.ts,lines.ts,lines.test.ts}`; modify `src-tauri/{Cargo.toml,src/lib.rs,src/agents.rs}`, `vite.config.ts`

**Consumes:** `Sight`, `Answer`, `Doc::check`, `Doc::crop`

**Produces:**
```rust
pub struct Look(/* one at a time */);
impl Look { pub fn take(&self, app: &AppHandle, sight: Sight) -> Reply; }
// commands, which find their job by the label of the window that calls: "look-<number>"
fn look_design(window) -> Result<Doc, String>;
fn look_measured(window, drawing: Drawing) -> Result<Crop, String>;
fn look_ready(window) -> Result<(), String>;                   // takes the picture
fn look_failed(window, reason: String);
```
```ts
// lines.ts: pure, so it is tested without a page. `start` and `end` are the middles of a word's first and last part, from the
// top of the text; `paragraph` is the line the author wrote it on.
export function lines(words: { start: number; end: number; paragraph: number }[], lineHeight: number): { lines: number; lastWordAlone: boolean }
// measure.ts: every [data-id] in the page
export function measure(): Drawing
```

- [x] Failing tests for `lines`: no words; one word; two words on two lines; three lines with one word on the last; the last word alone after a line break the author made; words of slightly different height on one line.
- [x] Implement the page. Draw everything, also for one node, because its background can be another top-level node (changed after the review). Draw with `NodeView` in `flushSync`, wait for `document.fonts.ready`, then measure at 1x with one `Range` for each word. Send the boxes, move and scale the drawing to the crop with a `transform`, force the layout (WebKit's snapshot fails while it is out of date), and call `look_ready`. Never use `requestAnimationFrame` (decision 13). Errors go to `look_failed`, also from React.
- [x] Implement `Look::take`: one at a time behind a `Mutex`; a window built with `visible(false)`; wait on a channel for at most 10 seconds; a guard destroys the window on every way out. Take the snapshot with `with_webview`, `SnapshotRegion::FullDocument` and `SnapshotOptions::NONE`, and copy it onto a surface of exactly `w * scale` by `h * scale`, because a small page is captured at the size of the window.
- [x] `agents.rs` sends `Look` to `State::sight` under the lock and to `Look::take` after it. When the main window is destroyed, `lib.rs` destroys any `look-` window.
- [x] Try in the finished app, with calls through the real `magenta-mcp`, and open every picture:
  - a card with text, icon, stroke and shadow looks the same as on the canvas;
  - one node inside a row that fills its width, with its background;
  - an off-screen node, a design 20,000 px wide, and Magenta minimised;
  - text aligned left, center and right, with trailing spaces and with blank lines, has the right width and number of lines;
  - drag, edit and undo during a look of 5,000 nodes: the canvas never stops;
  - open another design during a look: the answer is about the first;
  - close Magenta during a look: the process ends and the folder is free;
  - two looks at once: both are answered;
  - a page that never answers: the message after 10 seconds, and no window left.
- [x] Commit: `Let agents look at the open design`

### Task 4: Try it with Claude Code, and document it
- [x] Run Claude Code twice (`claude -p --strict-mcp-config --mcp-config <file>`) on a scratch folder. This uses the user's plan, so not more often without asking. First: draw a card and look at it. Second: a card with planted mistakes, namely a title that is cut off, grey text on grey and a color that has a token, with only `Look at this card and fix what is wrong`.
- [x] Done when the second run finds and fixes all three without help, and leaves a deliberate overlap alone. If an agent stumbles on a description or a message, improve the text and add a test where one fits.
- [x] Measure every limit above, and write the results in `docs/decisions.md`. Change decision 13: a node is drawn in its place, not alone and transparent. Add decision 21: one tool, and rules in Rust over sizes measured in the window.
- [x] Update `README.md`, `CLAUDE.md` (map, next stage), `docs/features/{checks,agent-tools}.md` and `docs/status.md`.
- [x] Commit: `Document looking at a design`

## Not in this stage
Showing findings to the user in the window. Fixing anything automatically. Saving pictures as files (stage 9). Pictures at more than 2x. Comparing with a reference picture. Warning about fonts that are not installed.
