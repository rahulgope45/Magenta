# Storage

**Goal:** Never lose work.

## Works now
- Designs in `~/Magenta`, or the folder in `MAGENTA_DIR`; list, create, open, rename, copy and delete them: see [home page](home.md)
- Saves after every change, in one step, before the change is shown
- A damaged file is left as it is, and the others still open
- Refuses to save over a change made by another program (decision 17)
- Pictures in `pictures/`: the originals untouched and each stored once, and small copies in `pictures/small/` that can be made again
- One copy of Magenta at a time (decision 16)
- Closing the window waits for a change that is being saved
- Several pages in one design. A file from an older Magenta opens, and is written in the new format at its first change. After that the older Magenta cannot open it

## To do
- Nothing planned

## Done when
Several designs can be managed without restarting.

## Notes
Code: `crates/store`, and `src-tauri/src/pictures.rs` for the small copies and the address `picture://localhost/<name>`. `DesignName` is what keeps files inside the folder, so never build a path from plain text.
