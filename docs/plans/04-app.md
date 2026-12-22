# Stage 4: The desktop app, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** Magenta opens as a desktop app: pick or create a design in `~/Magenta`, see it on the canvas with shadows, undo, and never lose work. The browser version is then deleted.

**Architecture:** `crates/store` handles the designs folder and the open design, with no window code, so its tests are fast. `src-tauri` is a thin layer that offers it to the window as commands. After a change the app sends a small `design-changed` notice and the window fetches the design, because Tauri's events are not meant for large data.

**Tech stack:** Rust 1.100, Tauri 2.13, React 19, Vite 8.

**Spec:** `docs/decisions.md` (2, 5, 8, 9, 10, 12, 14), `docs/features/storage.md`, `docs/features/canvas.md`.

## Constraints
- New dependencies, approved 2026-12-22: `tauri` 2.13 and `tauri-build` 2.8 (the app), `@tauri-apps/api` 2 (the window talks to Rust), `@fontsource-variable/inter` 5 (the Inter font, free license OFL-1.1). Tauri 3 is still an alpha, so not that.
- Removed in task 5: `zod`, `ws`, `@types/ws`, `@modelcontextprotocol/server`.
- No network port in the finished app. Only `npm run dev` uses one, for live reload.
- Try the app with `MAGENTA_DIR` set to a scratch folder, never on the user's own `~/Magenta`.
- Every task ends with all checks in `CLAUDE.md` passing and one commit. Pushing is `/ship`.
- **Until stage 5, agents cannot draw.** Task 5 removes their old way in.

## Memory and speed
The laptop has 13 GB, with 3 to 4 GB free in normal use. Measured 2026-12-22, with memory shared between programs counted once:

| | Memory |
|---|---|
| Stage 2 test window, small design | 285 MB |
| Stage 2 test window, 500 nodes | 355 MB |
| The same with a second, hidden window for a very large picture | 530 MB |
| Browser version, 500 nodes: two servers 190 MB, a Chrome of its own 410 MB | 600 MB |

Most of the window's memory is WebKit, the web engine that draws the canvas. Our Rust code is a small part, so the savings come from giving WebKit less to do.

Limits for this stage, measured in the finished app (`npm start`):
- At most 350 MB with 500 nodes, everything included.
- At most 100 MB more after 200 changes to a design of 5,000 nodes.
- Under 1% of one processor core when nothing is happening.
- A 500-node design is on screen within 1 second of starting the app.
- Pan and zoom stay at 60 frames a second with 500 nodes, as in stage 2.

If a limit cannot be met, record the number and the reason, and tell the user.

What keeps it light:
- One window. The hidden one for pictures (stage 6) is opened when needed and closed after.
- Nothing runs on a timer. The app waits for the user, or for an agent.
- Moving the canvas changes only its position and does not redraw the nodes. Nodes that did not change are not redrawn after an edit.
- No server, and no added libraries beyond the four above.

Building must fit too: at most 4 compile jobs at once, reduced debug data, and build files on disk, not in `/tmp`, which is in memory here.

## Review focus
Likely problems. Each has a test, or a step to try by hand, in the task named.
1. A crash or full disk while saving: the old file is still whole (task 1).
2. The open file is changed by something else, such as `git checkout`: refuse to save over it, and say so (task 2).
3. Magenta is started twice: the second one says it is already open and cannot touch the files (task 1).
4. A design name such as `../notes`, `.hidden`, an empty one or a very long one: refused with the reason (task 1).
5. One damaged file in the folder: the others are still listed and open, and the damaged one is never written to (tasks 1 and 2).

## Files
| File | Holds |
|---|---|
| `crates/store/src/{lib,name,folder,session,error}.rs` | Design names, the folder, the open design, errors |
| `src-tauri/{Cargo.toml,build.rs,tauri.conf.json}`, `capabilities/default.json`, `icons/icon.png` | App setup |
| `src-tauri/src/{main,lib,commands}.rs` | Window, commands |
| `src/web/design.ts` | Talks to Rust; replaces `useDoc.ts` |
| `src/web/{App,StartScreen,Editor}.tsx` | Which screen, the list of designs, the canvas and panels |
| `src/web/shadow.ts` | Stroke and shadows as CSS |

---

### Task 1: The designs folder
**Files:** create `crates/store` (package `magenta-store`; depends on `magenta-core`, `serde`, `serde_json`, `thiserror`); tests in `crates/store/tests/folder.rs`

**Produces:**
```rust
pub struct DesignName(String);      // TryFrom<String>; 1 to 60 characters, no "/", no control characters, no "." first, no space at either end
pub struct DesignInfo { pub name: DesignName, pub modified: u64 }   // milliseconds since 1970
pub struct Folder { /* path, lock file */ }
impl Folder {
    pub fn open(path: PathBuf) -> Result<Self, StoreError>;          // creates it, and takes the lock
    pub fn list(&self) -> Result<Vec<DesignInfo>, StoreError>;       // newest first
}
pub(crate) fn save(path: &Path, text: &str) -> Result<(), StoreError>;
pub enum StoreError { Edit(EditError), Name(String), AlreadyOpen, Exists(DesignName), NotFound(DesignName),
                      ChangedOutside(DesignName), Io { doing: String, source: io::Error } }
```
A design called `Brand page` is the file `Brand page.json`. The lock is `.lock` in the folder, taken with `File::try_lock` from the standard library; the system frees it even after a crash. `save` writes `.<name>.json.tmp`, flushes it to disk, renames it over the design, then flushes the folder.

- [x] Write the failing tests: names (each rule, and `Größe 2` is allowed); a missing folder is created; `list` ignores `.lock`, `.tmp` files, folders and files that are not `.json`, still lists a damaged design, and puts the newest first; a second `Folder::open` on the same path gives `AlreadyOpen`, and works once the first is dropped; when the `.tmp` path cannot be written (make it a folder), `save` fails and the old design is unchanged.
- [x] Run `cargo test -p magenta-store`. Expected: fail. Implement. Run all checks. Commit: `Add the designs folder`

### Task 2: The open design
**Files:** create `crates/store/src/session.rs`; tests in `crates/store/tests/session.rs`

**Consumes:** task 1; `Doc`, `History`, `parse_ops` from `magenta-core`. **Produces:**
```rust
impl Folder {
    pub fn create_design(&self, name: DesignName) -> Result<Session, StoreError>;  // saved at once
    pub fn open_design(&self, name: DesignName) -> Result<Session, StoreError>;
}
pub struct Session { /* name, path, history, last text on disk, revision */ }
impl Session {
    pub fn name(&self) -> &DesignName;
    pub fn doc(&self) -> &Doc;
    pub fn revision(&self) -> u64;                                  // goes up by one with every change
    pub fn edit(&mut self, ops: Value) -> Result<(), StoreError>;
    pub fn undo(&mut self) -> Result<bool, StoreError>;
    pub fn redo(&mut self) -> Result<bool, StoreError>;
}
```
Before saving, compare the file with the text last read or written. If it differs, return `ChangedOutside`; if it is gone, write it again. If the design is a link, follow it once on opening, so saving keeps the link.

- [x] First make undo smaller: in `crates/core/src/value.rs`, `Id` and `TokenName` hold `Arc<str>` instead of `String`, so undo steps share the ids. No behaviour changes, so today's tests must still pass. Measure 200 one-property edits of 5,000 nodes before and after (95 MB before), and put both numbers in the commit message.
- [x] Write the failing tests: a new design is on disk before its first edit; creating an existing name gives `Exists` and leaves the file alone; edit, close and open again gives the same document; undo and redo are saved too; a refused edit changes neither file nor revision; a damaged file gives an error and keeps its exact bytes; a file changed outside gives `ChangedOutside` and keeps the outside change; a deleted file comes back on the next edit; a linked design stays a link; a file saved by the TypeScript version opens.
- [x] Run, see them fail, implement, run all checks. Commit: `Open, edit and save designs`

### Task 3: The window
**Files:** create `src-tauri` as listed above; modify `Cargo.toml` (add the member), `package.json`, `vite.config.ts`, `scripts/dev.ts`

**Produces:** commands, all `#[tauri::command(async)]` so that saving never freezes the window, all returning `Result<_, String>` with the message to show:

| Command | Returns |
|---|---|
| `designs()` | `DesignInfo[]` |
| `create_design(name)`, `open_design(name)`, `close_design()` | nothing |
| `current()` | `{ name, revision, doc }`, or `null` when no design is open |
| `edit(ops)`, `undo()`, `redo()` | nothing |

Everything that changes the open design then sends `design-changed`, without data. State is one `Mutex` holding the folder, or the reason it could not be opened, and the `Session`.

- [x] App setup: product name `Magenta`, identifier `io.github.rahulgope45.Magenta`, window 1280 x 800 and at least 800 x 500, `devUrl` `http://127.0.0.1:4821`, `frontendDist` `../dist`, bundling off until stage 9. Security policy: `default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src ipc: http://ipc.localhost`. The only permission is `core:event:default`. The icon is the plain magenta circle already used in `index.html`.
- [x] The folder is `MAGENTA_DIR` if set, otherwise `Magenta` in the home folder from Tauri's path API.
- [x] In `.cargo/config.toml` set `jobs = 4`; in the workspace `Cargo.toml` set `debug = "line-tables-only"` for `dev`, and `lto = "thin"` and `strip = true` for `release`, which stays optimised for speed. Measure the most memory a full build takes.
- [ ] Not done, needs another dependency: try WebKit's cache model `DocumentViewer`, meant for apps that show one page. Keep it only if it saves memory and the canvas stays as fast.
- [x] The window title is `<design> - Magenta`, or `Magenta` on the start screen.
- [x] Scripts: `npm run dev` starts Vite and `cargo run -p magenta` and stops both together; `npm start` builds the interface and runs the finished app, with the cargo feature `custom-protocol`, which makes Tauri use `dist`.
- [x] Write failing tests for the state behind the commands, which needs no window: `current` is empty at first; create, edit and undo change what `current` returns; `edit` with nothing open says to open a design; a folder that is already in use gives its message from every command. Implement, run all checks.
- [x] Commit: `Add the desktop window and its commands`

### Task 4: The interface
**Files:** create `src/web/{design.ts,StartScreen.tsx,Editor.tsx,shadow.ts,shadow.test.ts}`; modify `src/web/{App,NodeView,main}.tsx`, `styles.css`; delete `src/web/useDoc.ts`

- [x] Write the failing test for `boxShadow(doc, node): string | undefined`: nothing gives `undefined`; a stroke alone gives `inset 0 0 0 2px #112233`; a stroke comes before the shadows, which keep their order; token colors and widths are resolved. Run `npm test`, see it fail, implement, use it in `NodeView`.
- [x] `design.ts`: `useDesign()` listens for `design-changed`, calls `current`, and ignores an answer with a lower revision than the one shown for the same design. It also exports one function per command.
- [x] Start screen: designs with the time they last changed, newest first, and a field to create one. Everything works from the keyboard. An empty folder says what to do.
- [x] Editor: today's canvas and panels, plus a button back to the list. Selection and view start fresh for each design. Replace the "Saved on this computer" text, which was only ever about the connection, with nothing: every change is saved or shows an error.
- [x] Keep it fast: pan and zoom move the canvas element without rendering React again; `NodeView` is wrapped in `memo` and takes what it needs, not the whole document. A fetched design is all new objects, so keep the old object for each node whose JSON is unchanged. A frame is drawn again when anything inside it changes.
- [x] Any failed command shows its message in a bar with `role="alert"` until dismissed or until the next success.
- [x] Types come from `src/web/generated`. The Inter font is loaded in `main.tsx`; `NodeView` asks for `"<font> Variable"` first, then `"<font>"`, so the bundled Inter wins.
- [x] Try it, both with `npm run dev` and `npm start`, on a scratch folder: create a design, close the app and open it again, undo, redo, a damaged file, a second copy of the app, a file changed outside. Put a design with shadows and a stroke in the folder and compare it with the same design in Chrome.
- [x] Measure every limit in "Memory and speed" with the finished app, and write the results in `docs/decisions.md`.
- [x] Commit: `Show designs in the desktop window`

### Task 5: Remove the browser version
Only after task 4 works in the real app.

**Files:** delete `src/core`, `src/server`, `src/mcp`, `.mcp.json`; modify `package.json`, `tsconfig.json`, `README.md`, `CLAUDE.md`, `docs/`

- [x] Before deleting, check that each behaviour tested in `src/server/server.test.ts` has a Rust test. The checks on web requests go away with the server.
- [x] Delete the files and the four packages. Search the repo for `src/core`, `src/server`, `src/mcp`, `4820`, `zod` and `ws`, and fix what is left.
- [x] README: what Magenta is, how to run it, where designs live. Say that agent tools come back in stage 5.
- [x] Docs: stage 4 done in `status.md`, with the feature table now about the desktop app; `storage.md` and `canvas.md`; new decisions for the lock, for not saving over outside changes, and for the bundled font.
- [x] Run all checks and `npm start` once more. Commit: `Remove the browser version`

## Not in this stage
Agent tools (stage 5), screenshots (6), editing by hand (7), renaming, copying and deleting designs, pages, installers (9).
