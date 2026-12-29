# Magenta

Linux desktop design app shared by a person and a coding agent. Personal project: no hosting, accounts or multiplayer.

## Start here
1. `docs/status.md`: what works and what is next.
2. The one file in `docs/features/` for the feature in hand. Do not read the others.
3. `docs/decisions.md` before changing the stack, the document format or the tool list.

## Where the code is going
A desktop app: Tauri 2, Rust, React. Stages are in `docs/status.md`, the reasons in decisions 8 to 12.
- Skills to load: `rust-best-practices` for Rust, `tauri-v2` for the app. Check the official Tauri docs too; the skill can be out of date.

## Map
- `crates/core`: document, operations, tokens, undo, and the checks on a drawn design. Pure Rust, no files or windows. The only place the format is defined.
- `crates/store`: the designs folder and the open design. Saves before anything is shown.
- `crates/agent`: `magenta-mcp`, which Claude Code starts, and the socket to the open app. `tools.rs` has the tools, `crates/core/src/ops.schema.json` describes the operations to agents.
- `src-tauri`: the window and its commands. `state.rs` is what they act on, tested without a window. `look.rs` takes pictures for agents and files in a hidden window, `export.rs` asks where to save them, `pictures.rs` makes photos smaller for the canvas.
- `src/web`: the React interface. Draws the document and sends operations; never edits its own copy, only a preview on top (`overlay` in `tree.ts`). `design.ts` has every command, `drag.ts` and `fields.ts` the rules for editing by hand, `svg.ts` writes SVG files.
- `scripts`: `dev.ts` runs the app with live reload, `install.ts` puts it in the app menu, `package.ts` makes packages. `Dockerfile` and `packaging` are for those.
- `site`: the landing page, plain HTML that GitHub Pages serves as it is. Not part of the app.
- `src/web/generated`: TypeScript types written by `cargo test`. Never edit them; commit them with the Rust change.

## Rules
- Every change to a design is an operation, for people and agents alike. `crates/core/src/op.rs` defines them.
- Write the failing test first. One commit per finished step; never push without being asked.
- Schemas are strict. Reject unknown input with a message that says how to fix it.
- Node runs the TypeScript directly: use `.ts` in imports, and no enums or parameter properties.
- Keep it light: the laptop has 3 to 4 GB of memory free. No background timers, no idle work, no second window left open. The limits are in `docs/decisions.md` under stage 4 results; measure before and after a change that could affect them.
- Ask before adding a dependency or an agent tool.
- Do not copy Figma's, Pencil's or OpenPencil's code, icons or interface. No client or Octobot material in this repo.

## Before calling a feature done
- `npm run check`, `npm test` and `npm run build` pass, and so do `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings` and `cargo test`. New behaviour has a test.
- Try it in the running app, with `MAGENTA_DIR` set to a scratch folder and never on the user's own `~/Magenta`.
- Update its feature file and `docs/status.md`. Record a lasting choice in `docs/decisions.md`.

## Shipping: `/ship`
- Every change gets its own new branch from the latest main: `git fetch origin && git switch -c <short-name> --no-track origin/main`. One topic per branch.
- Never commit on `main` or push to it. Changes reach it only as a pull request, and only the user merges.
- When the change is done and the checks above pass, ask the user to type `/ship`. It is built into Claude Code: it pushes the branch, opens the pull request and reviews it. Do not add a project skill with that name; it would not load.
- After the merge, start the next change from the new `main`, not from the old branch.
