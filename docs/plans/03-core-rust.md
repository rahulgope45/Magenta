# Stage 3: Core in Rust, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** The document, operations, tokens and undo work in Rust exactly as they do in TypeScript, plus shadows.

**Architecture:** One pure crate, `crates/core`. Parsing makes invalid values impossible, `apply_ops` turns one document into the next, and `History` holds undo. One file of shared cases runs against both languages, which is how we show they match (decision 12).

**Tech stack:** Rust 1.100, edition 2024, serde, ts-rs.

**Spec:** `docs/decisions.md` (3, 4, 5, 8, 12 and the stage 2 results). The behaviour to match is `src/core/schema.ts`, `src/core/ops.ts` and the undo rules in `src/server/store.ts`.

## Constraints
- No file, network or window code in the crate. Saving is stage 4.
- Dependencies, **to approve before task 3**: `serde` (features `derive`, `rc`), `serde_json`, `serde_path_to_error` (names the exact property that is wrong), `thiserror`; for tests only, `ts-rs` 12 (writes the TypeScript types).
- The document stays at version 1. Existing files must still open.
- Error text is for people and agents: it names the operation and the property, and says what is allowed. Where TypeScript has a message, use the same words.
- Every Rust task ends with `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test` passing, then one commit. Do not push.

## Review focus
Likely problems that the TypeScript tests do not cover. Each has a test in the task named.
1. `index` past the end of a list: goes last, no panic (task 5).
2. A file with a loop, a missing child, or a node in two places: refused, naming the node (task 4).
3. Saving fails: the document and undo history stay as they were (task 6).
4. A misspelled property set to `null`: rejected, not ignored. TypeScript ignores it today (task 5).
5. A file saved by the TypeScript version: opens, and whole numbers are saved again as `16`, not `16.0` (task 4).

## Files
| File | Holds |
|---|---|
| `fixtures/ops-cases.json` | Cases both languages must pass |
| `crates/core/src/value.rs` | `Number`, `Id`, `TokenName`, `Color`, `Measure`, `Size`, `TokenValue` |
| `crates/core/src/node.rs` | `Node`, `FrameNode`, `TextNode`, `VectorNode`, `Shadow` |
| `crates/core/src/doc.rs` | `Doc`, loading, saving, structure and token checks |
| `crates/core/src/op.rs` | `Op`, `parse_ops`, `apply_ops` |
| `crates/core/src/history.rs` | `History` |
| `crates/core/src/error.rs` | `EditError` |
| `src/web/generated/` | TypeScript types written by Rust |

---

### Task 1: Shadows in the TypeScript version
Added here first, so the TypeScript version remains the reference.

**Files:** modify `src/core/schema.ts`, `src/core/ops.ts`, `src/web/NodeView.tsx`; test `src/core/ops.test.ts`

**Produces:** frames have `shadows`, a list of at most 8, default `[]`. Each is strict: `x`, `y`, `spread` (any number, default 0), `blur` (0 or more, default 0), `color` (hex or token, required).

- [ ] Write the failing tests:
```ts
test('frames take shadows, and their colors can be tokens', () => {
  const doc = run(card(), [{ op: 'update', id: 'card', props: { shadows: [{ y: 4, blur: 16, color: '#00000033' }, { color: '$brand' }] } }])
  assert.deepEqual(doc.nodes.card?.type === 'frame' && doc.nodes.card.shadows[0], { x: 0, y: 4, blur: 16, spread: 0, color: '#00000033' })
  assert.throws(() => run(doc, [{ op: 'update', id: 'card', props: { shadows: [{ color: '$nope' }] } }]), /card\.shadows\[0\]\.color uses missing token \$nope/)
  assert.throws(() => run(doc, [{ op: 'update', id: 'card', props: { shadows: [{ color: '#000000', blurr: 2 }] } }]), /blurr/)
})
```
- [ ] Run `npm test`. Expected: this test fails.
- [ ] Add `Shadow` to the schema and extend `checkTokens` to look inside `shadows`.
- [ ] In `NodeView`, join the inset stroke (first) and the shadows into one `boxShadow`, resolving token colors.
- [ ] Run `npm run check`, `npm test`, `npm run build`. Expected: all pass. Then `npm run dev`, draw a frame with two shadows and a stroke, and look at it.
- [ ] Commit: `Add shadows to frames`

### Task 2: Shared cases
**Files:** create `fixtures/ops-cases.json`, `src/core/cases.test.ts`

**Produces:** a list of `{ "name", "before"?: Op[], "ops": Op[], "doc"?: Doc, "error"?: string }`. Start from an empty document named `Untitled`, apply `before`, then `ops`. The result equals `doc`, or fails with a message containing `error`. Each case has exactly one of the two.

- [ ] Write the runner: one `node:test` test per case, parsing with `Ops` before applying.
- [ ] Write the cases. Successes: defaults of all three node types; nested create in one batch; `index: 0` and `index: 99`; move to another parent, to the top level, and later within the same parent; delete a subtree; `null` clears `fill`; set, use and delete a token; shadows with a token color.
- [ ] Errors, with the text to look for: missing node (`Operation 1 (delete): No node "nope"`), duplicate id (`already exists`), create with children (`Create children separately`), child of a text node (`only frames have children`), update of `id` (`cannot be updated`), move inside itself (`inside itself`), unknown property (`fontsize`), unknown property in a new node (`colour`), missing token (`missing token $nope`), wrong kind of token (`needs a number`), deleting a token in use (`missing token $brand`).
- [ ] Run `npm test`. Expected: all pass. Change one expected value to see a case fail, then restore it.
- [ ] Commit: `Add operation cases shared by TypeScript and Rust`

### Task 3: Values and nodes
**Files:** create `Cargo.toml` (workspace, members `crates/*`), `crates/core/Cargo.toml` (package `magenta-core`), `crates/core/src/{lib,value,node}.rs`

**Produces:**
```rust
pub struct Number(f64);              // get(); whole numbers serialize without ".0"
pub struct Id(String);               // 1 to 64 of A-Z a-z 0-9 _ -
pub struct TokenName(String);        // the same characters, any length from 1
pub enum Color { Hex(String), Token(TokenName) }        // "#RRGGBB", "#RRGGBBAA" or "$name"
pub enum Measure { Px(Number), Token(TokenName) }       // 0 or more, or "$name"
pub enum Size { Px(Number), Word(SizeWord) }            // 0 or more, "hug" or "fill"
pub enum TokenValue { Color(String), Number(Number) }
pub enum Node { Frame(FrameNode), Text(TextNode), Vector(VectorNode) }  // tag: "type"
impl Node { pub fn id(&self) -> &Id; pub fn property_names(&self) -> &'static [&'static str]; }
```
Property names, defaults and limits are those in `schema.ts`. Write the shared fields out in each struct; serde's `flatten` loses the list of valid names. `Number`, `Id` and the enums get hand-written `Deserialize`, because serde's own message for an untagged enum does not help. `Node` reads a JSON map, removes `type`, then reads the matching struct through `serde_path_to_error`, so errors name the property. Tried in the scratch folder: it works.

- [ ] Write the failing tests in `node.rs`: a text node with only `id`, `name`, `type` and `text` gets the defaults `#1A1A1A`, `Inter`, 16, 400, 1.4, `left`, `hug`, opacity 1; each node type survives a round trip; `property_names` matches the keys of a fully filled node of each type.
- [ ] Write the failing error tests, checking the message contains:

| Input | Contains |
|---|---|
| frame `w: "big"` | `w: "big" is not a size; use a number from 0, "hug" or "fill"` |
| frame `shadows[1].y: "4"` | `shadows[1].y` |
| text `lineheight: 1.2` | `lineheight` and `lineHeight` |
| `type: "rect"` | `use frame, text or vector` |
| `fill: "red"` | `#RRGGBB` |
| `opacity: 1.5`, `weight: 950`, `gap: -1`, empty `name`, `viewBox: [0,0,0,24]` | the property's name |

- [ ] Run `cargo test`. Expected: they fail to compile or fail.
- [ ] Implement the types.
- [ ] Run the three cargo checks. Expected: pass. Commit: `Add document values and nodes in Rust`

### Task 4: The document
**Files:** create `crates/core/src/{doc,error}.rs`

**Consumes:** task 3. **Produces:**
```rust
pub struct Doc { pub version: Version, pub name: String, pub tokens: BTreeMap<TokenName, TokenValue>,
                 pub roots: Vec<Id>, pub nodes: BTreeMap<Id, Arc<Node>> }
impl Doc {
    pub fn empty(name: &str) -> Self;
    pub fn from_json(text: &str) -> Result<Self, EditError>;  // also checks structure and tokens
    pub fn to_json(&self) -> String;                          // 2 spaces, newline at the end
    pub(crate) fn check_tokens(&self) -> Result<(), EditError>;
}
pub enum EditError {
    Document(String),   // "This is not a valid Magenta document: {0}"
    Batch(String),      // "{0}"
    Operation { index: usize, op: &'static str, message: String },  // "Operation {index} ({op}): {message}"
    Token(String),      // "{0}"
}
```
`BTreeMap` keeps files in a steady order for git. `Arc` lets 200 undo steps share the nodes that did not change.

- [ ] Write the failing tests: `{ "version": 1` is refused; `version: 2` is refused and the message says the file needs a newer Magenta; an unknown top-level property is named; each of these is refused with the node's id in the message: a map key that differs from the node's `id`, a missing child, a node with two parents, a loop, a node nothing refers to; a missing token gives `card.fill uses missing token $nope`; `gap: 16` is saved as `16`; a file without `shadows` opens.
- [ ] Run `cargo test`. Expected: fail.
- [ ] Implement. Walk the tree with a stack and a visited set, not recursion, so a damaged file cannot crash the app.
- [ ] Run the three cargo checks. Commit: `Load, check and save documents in Rust`

### Task 5: Operations
**Files:** create `crates/core/src/op.rs`, `crates/core/tests/cases.rs`

**Consumes:** tasks 2 to 4. **Produces:**
```rust
pub enum Op {   // tag: "op"
    Create { parent: Option<Id>, index: Option<usize>, node: Node },
    Update { id: Id, props: serde_json::Map<String, Value> },
    Move { id: Id, parent: Option<Id>, index: Option<usize> },
    Delete { id: Id },
    SetToken { name: TokenName, value: Option<TokenValue> },
}
pub fn parse_ops(json: Value) -> Result<Vec<Op>, EditError>;       // 1 to 500
pub fn apply_ops(doc: &Doc, ops: &[Op]) -> Result<Doc, EditError>; // all or nothing
```
- [ ] Write the runner in `tests/cases.rs`: read `fixtures/ops-cases.json`, run every case, and report all failures by name. Compare documents as `serde_json::Value`.
- [ ] Write the failing Rust-only tests: 0 and 501 operations are refused (`Send at most 500 operations per batch; got 501`); an unknown operation lists the valid ones; `move` and `set_token` without `parent` or `value` are refused, since leaving them out is not the same as `null`; updating `{ "fontsize": null }` names `fontsize`; `index: 99` goes last for create and move; a parse error in the second operation says `Operation 1`.
- [ ] Run `cargo test`. Expected: fail.
- [ ] Implement. Update merges `props` into the node's JSON, drops the nulls and parses the result again; check names against `property_names` first. Move removes the node before limiting `index` to the list's length. Check tokens once, after the whole batch.
- [ ] Run the three cargo checks. Expected: every shared case passes. Commit: `Apply operations in Rust`

### Task 6: Undo
**Files:** create `crates/core/src/history.rs`

**Consumes:** `Doc`, `Op`, `apply_ops`. **Produces:**
```rust
pub struct History { /* current, past (at most 200), future */ }
impl History {
    pub fn new(doc: Doc) -> Self;
    pub fn doc(&self) -> &Doc;
    pub fn apply<E: From<EditError>>(&mut self, ops: &[Op], save: impl FnOnce(&Doc) -> Result<(), E>) -> Result<(), E>;
    pub fn undo<E>(&mut self, save: impl FnOnce(&Doc) -> Result<(), E>) -> Result<bool, E>;  // false: nothing to undo
    pub fn redo<E>(&mut self, save: impl FnOnce(&Doc) -> Result<(), E>) -> Result<bool, E>;
}
```
`save` runs before anything changes in memory, so what is on screen is always what is on disk.

- [ ] Write the failing tests: undo then redo returns the same document; a new change clears redo; after 201 changes, exactly 200 can be undone; undo on a new history returns `false` and does not call `save`; when `save` fails in `apply`, `undo` or `redo`, the document and both lists are unchanged.
- [ ] Run `cargo test`. Expected: fail. Implement, run the three cargo checks. Commit: `Add undo history in Rust`

### Task 7: Generated types and finishing
**Files:** create `.cargo/config.toml`, `src/web/generated/*.ts`, `src/core/generated.check.ts`; modify `CLAUDE.md`, `docs/decisions.md`, `docs/status.md`, `docs/features/tokens.md`

- [ ] In `.cargo/config.toml`, set `TS_RS_EXPORT_DIR` to `src/web/generated` (relative) and `TS_RS_IMPORT_EXTENSION` to `ts`. Export `Doc`, `Node` and `Op` with `#[cfg_attr(test, derive(TS))]`, so ts-rs stays out of the app.
- [ ] Run `cargo test`. Expected: the files appear. `fill` and `stroke` are optional, everything else is required.
- [ ] In `generated.check.ts`, assign the generated `Doc` to the zod `Doc` and the other way round. Run `npm run check`. Expected: passes. Rename a field in a generated file to see it fail, then run `cargo test` again to restore it.
- [ ] Add the cargo checks and the new folders to `CLAUDE.md`. Record the shape of shadows and the two places Rust is stricter (damaged structure, misspelled property set to `null`) in `docs/decisions.md`. Mark stage 3 done.
- [ ] Run everything: `npm run check`, `npm test`, `npm run build` and the three cargo checks. After `cargo test`, `git status` shows no change in `src/web/generated`.
- [ ] Commit: `Generate TypeScript types from the Rust core`

## Not in this stage
Files, autosave and the window (stage 4), agent tools (stage 5), shadows on text and vectors, text styles and components (stage 8). Nothing in the TypeScript version is removed.
