# Stage 5: Agent tools, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task by task. Steps use checkboxes for tracking.

**Goal:** Claude Code reads and draws in the design that is open in Magenta, while the user watches and can undo.

**Architecture:** Claude Code starts `magenta-mcp`, a small program without a window. It speaks MCP on stdin and stdout, and passes each call to the open app through a private Unix socket. The app runs it through the same `State` as the window's own commands, so an agent's change is checked, saved, drawn and undone like any other.

**Tech stack:** Rust 1.100, standard library for the socket and threads, serde_json. MCP `2026-07-28` and `2025-11-25`.

**Spec:** `docs/decisions.md` (3, 4, 9, 14, 15), `docs/features/agent-tools.md`, [MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic), [MCP in Claude Code](https://code.claude.com/docs/en/mcp).

Approved 2026-12-23, with the three tools, the separate program, two Claude Code runs and one reviewer.

## Constraints
- **No new dependency.** Only serde_json's `raw_value` feature is switched on. The official Rust SDK (`rmcp`) is not used: we need five methods, it brings an async runtime, and it drops a property that is written twice before we can refuse it.
- **Three tools:** `read_design`, `edit_design`, `undo`. An agent cannot create, open or close designs; the user decides what is on screen.
- **A program of its own changes decision 9**, which made it a mode of the app. Measured 2026-12-23: only loading the app's libraries takes 19 MB, 8 MB of it not shared, for every Claude Code session. An empty program takes 0.1 MB.
- No network port. Only this user can reach the socket.
- Try everything with `MAGENTA_DIR` set to a scratch folder, never on the user's own `~/Magenta`.
- Every task ends with all checks in `CLAUDE.md` passing and one commit. Pushing is `/ship`.

## Limits, measured in the finished app
- `magenta-mcp`: at most 5 MB, and no processor use while it waits.
- The app: the stage 4 limits still hold. 350 MB with 500 nodes and under 1% of a core when idle.
- A call that changes one property of a 500-node design is answered within 50 ms.
- `read_design` answers with at most 40,000 characters. Claude Code puts a result over 50,000 in a file, and refuses one over 25,000 tokens. Our 500-node test design is 134,000 characters in full, and 77,000 nested and without default values.

## The tools
Each argument list is strict: an unknown property is an error that names the allowed ones.

| Tool | Arguments | Answer |
|---|---|---|
| `read_design` | `id?` or `after?` | `{ design, selected, tokens, nodes }`. `nodes` is the tree, or only the node `id` and what is in it. Values equal to the default are left out |
| `edit_design` | `design`, `ops` (1 to 500) | `Saved. "Brand" has 24 nodes.` |
| `undo` | `design` | `Undone.` or `There is nothing to undo.` |

- **`design` is the name from `read_design`.** If the user has opened another one since, the call is refused: `"Brand" is not open; "Shop" is. Read it first.` Without this, an agent would draw in the wrong design.
- **Too much to show:** nodes are added level by level until the limit. A frame with children left out gets `notShown: { count, ids }`, with at most 100 ids. The agent reads those by `id`, or goes on `after` the last one shown (added after the review: past 100, the rest had no way in). Tokens are always shown.
- **`selected`** is the id of the node the user selected, or null, so "make this bigger" works.
- `read_design` has the hint `readOnlyHint: true`.
- Server instructions, under 1,000 characters: read before editing; send one large batch; define tokens first and use them as `$name`; only the Inter font is included; when given a reference to follow, ask whether to copy it closely or redesign it.

What the agent is told when it cannot work:
| Situation | Message |
|---|---|
| Magenta is closed | `Magenta is not open on <folder>. Ask the user to start it and open a design. If it is open, it uses another folder: MAGENTA_DIR must be the same for Magenta and magenta-mcp.` |
| No design is open | `No design is open in Magenta. Ask the user to open or create one.` |
| Magenta closes during a call | `Magenta closed before it answered. The change may be saved: read the design before trying again.` |
| No answer in 30 seconds | `Magenta did not answer. Ask the user to look at its window. The change may still be made: read the design before trying again.` |

## Review focus
Likely problems. Each has a test, or a step to try by hand, in the task named.
1. The user opens another design between an agent's read and its edit: refused, nothing changes (task 4).
2. A property written twice anywhere in a call: refused, not silently dropped (tasks 1 and 3).
3. The app was killed and left its socket behind, or a second Magenta is started: the first keeps the agents, and a restart works without cleaning up (tasks 2 and 4).
4. A program connects and sends nothing, half a message or far too much: other calls still work (task 2).
5. The window is closed while an agent's change is being saved: saved whole or not at all, and the agent gets a true message (task 4).

## Files
| File | Holds |
|---|---|
| `crates/core/src/{outline.rs,ops.schema.json}` | A design as an agent reads it; the JSON Schema of the operations |
| `crates/agent/src/{lib,wire,socket}.rs` | What the two programs say to each other, and the socket. No window code |
| `crates/agent/src/{mcp,tools}.rs`, `src/bin/magenta-mcp.rs` | The protocol, the three tools, the small program |
| `src-tauri/src/agents.rs` | Listens in the app, and runs calls on `State` |
| `src-tauri/src/{state,commands}.rs`, `src/web/{design.ts,Editor.tsx}` | The selection, and the check on the design's name |

---

### Task 1: What an agent reads and writes
**Files:** create `crates/core/src/{outline.rs,ops.schema.json}`; modify `crates/core/src/{lib,json}.rs`; tests in `crates/core/tests/outline.rs` and beside the schema

**Produces:**
```rust
pub fn parse_json(text: &str) -> Result<Value, EditError>;   // refuses a property written twice
pub const OPS_SCHEMA: &str;                                  // JSON Schema of the list of operations
impl Doc { pub fn outline(&self, from: Option<&str>, limit: usize) -> Result<Value, EditError>; pub fn node_count(&self) -> usize; }
```

- [x] Write failing tests for `outline`: children are nested in order; a value equal to the default is left out, and one that differs is there; `from` gives one subtree; an unknown `from` names the id; with a small limit the text stays within it, every level shown is above every level hidden, and `notShown` has the right count and ids; 5,000 top-level nodes stay within the limit; every id left out can be read with `from`.
- [x] Implement it. Defaults come from reading a node of that type with only its required properties, so there is no second list of them.
- [x] Write failing tests for the schema: for each operation and node type its properties are exactly those Rust accepts (`property_names`), the required ones match, and every word in an `enum` is accepted. Unknown properties are forbidden everywhere.
- [x] Write the schema by hand, with a short description where a name is not enough: sizes (`hug`, `fill`), `$token`, shadows, `index`. Keep it under 8,000 characters, because the agent pays for it in every session that uses Magenta.
- [x] Commit: `Describe designs and operations for agents`

### Task 2: The private socket
**Files:** create `crates/agent` (package `magenta-agent`; depends on `magenta-core`, `magenta-store`, `serde`, `serde_json`); modify `crates/store/src/folder.rs`; tests in `crates/agent/tests/socket.rs`

**Produces:**
```rust
pub enum Request { Read { id: Option<String> }, Edit { design: String, ops: Value }, Undo { design: String } }
pub type Reply = Result<String, String>;                     // text for the agent, or why it failed
pub fn socket_path(folder: &Path) -> Result<PathBuf, String>;
pub fn listen(path: &Path, answer: impl Fn(Request) -> Reply + Send + 'static) -> io::Result<Listening>;
pub fn ask(path: &Path, request: &Request) -> Reply;
// in magenta-store, moved from src-tauri so that both programs agree:
pub fn designs_folder() -> Result<PathBuf, StoreError>;      // MAGENTA_DIR, or ~/Magenta; always absolute
```

- [x] Failing tests: a request gets its answer; two at once both do; nobody listening gives the "not open" message; a socket file left by a killed program is replaced; dropping `Listening` removes the file; the file can be used by this user only; a client that sends nothing, half a line, invalid JSON or over 16 MB does not stop the next call.
- [x] Implement. One connection for each call, one line of JSON each way. Path: `$XDG_RUNTIME_DIR/magenta-<hash of the folder's path>.sock`, so that a scratch folder never reaches the real app; without the variable, `/run/user/<user id>`. That folder belongs to the user alone. One thread waits in `accept`, which costs nothing; each connection gets its own thread and 5 seconds to send its line.
- [x] Commit: `Add the private socket for agents`

### Task 3: `magenta-mcp`
**Files:** create `crates/agent/src/{mcp,tools}.rs`, `src/bin/magenta-mcp.rs`; modify `package.json`; tests in `crates/agent/tests/mcp.rs`, which run the real program

- [x] Failing tests, one line in and one line out: `server/discover` with protocol `2026-07-28`; an unsupported version gives `-32022` with `supported` and `requested`; `initialize` for `2025-11-25`, then `notifications/initialized` without an answer, then `ping`; `tools/list` in both, with `resultType`, `ttlMs` and `cacheScope` in the new one; an unknown method gives `-32601`, an unknown tool `-32602`, a line that is not JSON `-32700`, and the next line still works; the end of stdin stops the program.
- [x] Failing tests for calls: arguments reach the app unchanged; every problem the agent can correct comes back as a result with `isError: true` and the reason; a property written twice inside `ops` is refused with its name; nothing but messages is written to stdout.
- [x] Implement as one loop over stdin. Read `arguments` as raw text (`RawValue`) and pass it to `parse_json`, so that nothing is lost before the check.
- [x] `npm start` and `npm run dev` also build `magenta-mcp`.
- [x] Commit: `Add magenta-mcp, the way in for agents`

### Task 4: Agents in the app
**Files:** create `src-tauri/src/agents.rs`; modify `src-tauri/src/{lib,state,commands}.rs`, `src/web/{design.ts,Editor.tsx}`

**Produces:** `State::answer(&mut self, Request) -> Reply`, `State::select(&mut self, Option<String>)`, command `select`

- [x] Failing tests on `State`: each tool with no design open; an edit and an undo for a design that is not the open one change nothing; undo says whether there was anything; `selected` follows `select`, is null after its node is deleted, and is cleared when a design is opened or closed.
- [x] Implement. An agent's call goes through `commands::change`, so the window is told in the same way, and a panic still gives an answer.
- [x] Start listening once this copy holds the designs folder, so a second Magenta never takes the agents over. It starts when the first is closed and its own list loads. Stop listening on exit, before `finish_saving`.
- [x] The editor sends the selection when it changes, through the queue in `design.ts`.
- [x] Try in the real window: an edit appears without a click; Ctrl+Z undoes the agent's whole batch; two agents edit at once; the window closes during a call; the app is killed and started again; a second copy.
- [x] Commit: `Let agents draw in the open design`

### Task 5: Try it with Claude Code, and document it
- [x] Run Claude Code itself twice (`claude -p --strict-mcp-config --mcp-config <file>`) on a scratch folder. This uses the user's plan, so not more often without asking. First: build a landing page for a made-up product. Second: fix a design after an edit that is refused.
- [x] Done when it takes under ten calls, and the agent explains the error correctly. If an agent stumbles on a description or a message, improve the text and add a test where one fits.
- [x] Measure every limit above and write the results in `docs/decisions.md`. Change decision 9, and add one for writing the protocol ourselves.
- [x] README: connect Claude Code with `claude mcp add --transport stdio --scope user magenta -- "$PWD/target/release/magenta-mcp"`. The user runs this; it changes their own settings.
- [x] Update `CLAUDE.md` (map), `docs/features/agent-tools.md` and `docs/status.md`.
- [x] Commit: `Document the agent tools`

## Not in this stage
Screenshots, so an agent cannot see its work yet (stage 6). Creating or opening designs by an agent. Moving the canvas to what an agent just drew. Installing both programs (stage 9).
