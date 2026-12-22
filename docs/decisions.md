# Decisions

Newest last. If one changes, add a new entry and mark the old one replaced.

## 1. TypeScript everywhere (2026-12-22, replaced by 8)
The canvas has to run in the browser, so one language lets the canvas, server and agent tools share one schema. Rust would pay off only with a custom rendering engine; Go would not speed up anything slow here.

## 2. The canvas is HTML, CSS and SVG (2026-12-22)
The browser already does text and auto-layout, the hardest parts of a design tool, and designs stay close to real code. Cost: very large files will be slower than on a WebGL canvas.

## 3. The server owns the document (2026-12-22, the owner becomes the app: see 9)
People and agents send the same operations to one process, which applies each batch fully or not at all. This gives one undo history and no conflicting copies. Undo keeps the last 200 changes and is lost on restart.

## 4. Few agent tools, strict input (2026-12-22)
Aim for about ten tools that accept large batches. OpenPencil offered 127, which costs tokens and makes choosing harder. Unknown properties are errors, because silently ignored ones produce broken designs.

## 5. Plain JSON files, saved on every change (2026-12-22)
We lost track of unsaved work in another tool. Files are readable and work with git. `designs/` is ignored by git so private work is not published by accident. Location replaced by 10.

## 6. Local only (2026-12-22, the port goes away: see 9)
The server listens on 127.0.0.1 and refuses requests from other websites. No accounts or hosting.

## 7. Node runs the source directly (2026-12-22, until the Rust version replaces it)
Node 24 strips types itself, and its test runner is enough. Only the web app is built, with Vite.

## 8. A desktop app: Tauri 2, Rust and React (2026-12-22)
Magenta should be an app you open, not a server and a browser tab. Tauri shows the existing HTML canvas (decision 2) in a small native window. Rust holds the document rules, saving, undo and agent tools; TypeScript types are generated from Rust so the two cannot drift. Cost: on Linux the window is WebKitGTK, not Chrome, so canvas work must be tried in the real app.

## 9. The app owns the document; agents use a private socket (2026-12-22)
`magenta mcp` is a mode of the same program. Claude Code starts it, and it talks to the open window through a Unix socket only this user can access. No network port.

## 10. Designs live in `~/Magenta` (2026-12-22)
One file per design, outside the source code. The app opens on a list of recent designs.

## 11. MIT license (2026-12-22)

## 12. The TypeScript version stays until Rust matches it (2026-12-22)
It is the reference for behaviour. Remove it only when the Rust version passes the same tests, and ask first.

## To prove in stage 2
- Screenshots through WebKit's own `snapshot` function (`webkit2gtk` 3, the version Tauri 2.13 uses). Tauri has no screenshot function of its own.
- The window renders correctly on GNOME, Wayland and NVIDIA.
