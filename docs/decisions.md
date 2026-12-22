# Decisions

Newest last. If one changes, add a new entry and mark the old one replaced.

## 1. TypeScript everywhere (2026-12-22)
The canvas has to run in the browser, so one language lets the canvas, server and agent tools share one schema. Rust would pay off only with a custom rendering engine; Go would not speed up anything slow here.

## 2. The canvas is HTML, CSS and SVG (2026-12-22)
The browser already does text and auto-layout, the hardest parts of a design tool, and designs stay close to real code. Cost: very large files will be slower than on a WebGL canvas.

## 3. The server owns the document (2026-12-22)
People and agents send the same operations to one process, which applies each batch fully or not at all. This gives one undo history and no conflicting copies. Undo keeps the last 200 changes and is lost on restart.

## 4. Few agent tools, strict input (2026-12-22)
Aim for about ten tools that accept large batches. OpenPencil offered 127, which costs tokens and makes choosing harder. Unknown properties are errors, because silently ignored ones produce broken designs.

## 5. Plain JSON files, saved on every change (2026-12-22)
We lost track of unsaved work in another tool. Files are readable and work with git. `designs/` is ignored by git so private work is not published by accident.

## 6. Local only (2026-12-22)
The server listens on 127.0.0.1 and refuses requests from other websites. No accounts or hosting.

## 7. Node runs the source directly (2026-12-22)
Node 24 strips types itself, and its test runner is enough. Only the web app is built, with Vite.

## Open
- License. The project is meant to be open source; MIT was suggested and is not yet confirmed.
