# Agent tools

**Goal:** Let an agent draw a whole screen in a few calls, without the user preparing anything but the open app.

## Works now
- `magenta-mcp`, started by Claude Code, passes calls to the open app (decisions 9, 19 and 20). The README says how to connect it.
- `read_design`: the tree, tokens, text styles and selection, or one node with what is in it. Large designs are cut by level, and say what is left out; `after` goes on from there.
- `open_design`: opens a design, or makes one with `create`, when none is open. `read_design` lists them then. An open design is never taken away from the user (decision 41).
- Pages: `read_design` names them all and gives the nodes of the open one. The id of a page works in `read_design` and `look`, and as `parent`. New nodes without a parent go on the open page, and the answer names it. `set_page` adds, renames, moves and deletes them. An agent does not change which page the user sees, also not with `undo`, unless it takes that page away.
- `edit_design`: up to 500 operations, all or none, as one undo step. It appears in the window at once.
- `create` takes a frame or group with its `children`, nested as deep as needed, as `read_design` gives them. Each counts as one of the 500. A layer without an `id` gets one from its name, and the answer gives those in order ([issue 31](https://github.com/rahulgope45/Magenta/issues/31), decision 44). Code: `nested.rs`.
- A photo in a frame: `picture.file` takes the whole path of a file, and the app keeps a copy and writes its short name.
- `picture.front`: the part of a photo that covers what is in its frame, as an outline on the whole photo. Decision 47.
- `shape` and `line`: rectangles, ellipses, lines and arrows, which hold nothing. Buttons and cards are frames, and the schema says so.
- `group`: layers that belong together, such as a label on a shape. It has no look of its own, and goes away with the last layer in it.
- `selected` is a list. When very many are selected it has the first ones, and `selectedNotShown` counts the rest.
- Words that look different: `accents` on a text names them by their words, because agents count letters badly.
- `look`: a picture, or one of each of up to six parts, the likely mistakes in it, and where every layer ended up, see [checks](checks.md).
- `undo`: the latest step, whoever made it.
- Clear answers when Magenta is closed, no design is open, another one is, or a name is wrong.

## To do
- Nothing planned

## Notes
- Keep the total near ten tools (decision 4).
- `crates/core/src/ops.schema.json` is written by hand. Its tests compare it with the Rust types, so a new property needs both.
- Descriptions and messages are what the agent goes by. After changing them, try a real run: `claude -p --strict-mcp-config --mcp-config <file>` with `MAGENTA_DIR` set to a scratch folder.
