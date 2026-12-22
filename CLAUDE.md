# Magenta

Local design canvas shared by a person and a coding agent. Personal project: no hosting, accounts or multiplayer.

## Start here
1. `docs/status.md`: what works and what is next.
2. The one file in `docs/features/` for the feature in hand. Do not read the others.
3. `docs/decisions.md` before changing the stack, the document format or the tool list.

## Map
- `src/core`: document schema and operations. Pure, no I/O. The only place the format is defined.
- `src/server`: owns the open document, undo, autosave, HTTP and WebSocket.
- `src/mcp`: agent tools. Stateless; calls the server.
- `src/web`: React canvas. Draws the document and sends operations; never edits its own copy.

## Rules
- Every change to a design is an operation from `src/core/ops.ts`, for people and agents alike.
- Schemas are strict. Reject unknown input with a message that says how to fix it.
- Node runs the TypeScript directly: use `.ts` in imports, and no enums or parameter properties.
- Ask before adding a dependency or an agent tool.
- Do not copy Figma's, Pencil's or OpenPencil's code, icons or interface. No client or Octobot material in this repo.

## Before calling a feature done
- `npm run check`, `npm test` and `npm run build` pass, with a test for new behaviour in core or server.
- Try it in the running app.
- Update its feature file and `docs/status.md`. Record a lasting choice in `docs/decisions.md`.
