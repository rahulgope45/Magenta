# Stage 2: risk test

**Question:** can a Tauri window on this laptop (GNOME, Wayland, NVIDIA GTX 1650 with AMD Vega) draw our canvas correctly and give us an image of it?

This is throwaway code. It lives in the session scratch folder, not in this repo, and gets no tests. Only the answers come back here.

**Versions:** tauri 2.13, tauri-build 2.8, webkit2gtk 3 (features to match Tauri's: `v2_40`), gtk 0.19, Rust 1.92 or later.

## Steps
1. **Window.** Smallest Tauri app showing a plain page. Pass: it opens on Wayland with no blank window, flicker or crash. If it is blank, retry with `WEBKIT_DISABLE_DMABUF_RENDERER=1` and record whether it is needed.
2. **Card.** Show the sample card with the existing `NodeView` components: auto-layout, text, a vector icon, a shadow, rounded corners. Pass: it matches the same card in Chrome, apart from small text differences.
3. **Movement.** Pan and zoom with 500 nodes. Pass: it stays smooth, measured as frame times in the page, median under 17 ms.
4. **Capture.** Call WebKit `snapshot` through `with_webview` and save a PNG. Pass: the PNG shows the card, with sharp text.
5. **Capture, hard cases.** Off-screen node, node larger than the window, window minimised or covered, 2x size. Record which work; these set the limits of the screenshot tool.
6. **Strict input.** A tagged Rust enum with `deny_unknown_fields` must reject a misspelled property and name it in the error.

## Result
Write the answers into `docs/decisions.md` and `docs/status.md`.
- All pass: write the stage 3 plan.
- 1 or 4 fails: stop and talk to the user before any more work.
- 3 or 5 fails in part: record the limit and propose a workaround.
