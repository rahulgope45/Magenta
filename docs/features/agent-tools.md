# Agent tools

**Goal:** Let an agent draw a whole screen in a few calls.

## Works now
- `read_document`, `edit_document`, `undo`

## To do
- Read one subtree instead of the whole document
- Report the current selection, so "make this bigger" works
- Ask whether to replicate or redesign when given a reference

## Done when
An agent can build a landing page in under ten calls and explain any error it hits.

## Notes
Code: `src/mcp`. Keep the total near ten tools (decision 4). `parse_ops` takes JSON that is already parsed, so in stage 5 check that a property written twice in an agent's message is refused, not dropped.
