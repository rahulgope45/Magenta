# Stage 9C: pictures

**Goal:** a photo in a design, put there by hand or by an agent, cropped inside its frame, with words on it that are checked for contrast.

**State:** approved on 2026-12-24, with `gdk-pixbuf` and version 5. Built: see decision 28.

## Measured first (2026-12-24)
Four rich pages with 48 glass cards, and made-up photos of 6,000 x 4,000 px (24 megapixels, 8 MB each).

| Photos | Memory of the app |
|---|---|
| None | 329 MB |
| 4, at most 1,500 px | 362 MB |
| **4, at most 2,000 px** | **379 MB** (limit 450) |
| 4, as they are | 696 MB, and a frame of 130 ms |
| 12, at most 1,500 px | 413 MB |
| 12, at most 2,000 px | 448 MB |

- So the canvas never gets the original. At 2,000 px a photo takes about 10 to 13 MB, and moving the canvas is as smooth as without photos.
- `gdk-pixbuf` makes the small copy of a 24-megapixel JPEG in 0.5 s, of a WebP of 11 megapixels in 0.7 s. The process that does it takes up to 111 MB meanwhile. It turns photos as the camera says, and reads WebP here without anything else installed.
- A picture for an agent, which a second, hidden page draws, takes 0.7 s for these four pages with a photo on each, against 0.6 s without.

## What it looks like in the format (version 5)
A frame gets `picture`, or nothing: `{ "file": "beach.jpg", "x": 0.5, "y": 0.5, "zoom": 1 }`.
- It fills the frame. `x` and `y` say which part shows when it does not fit, from 0 to 1. `zoom` goes from 1 to 10.
- It is drawn over the fill and under what is in the frame. Radius, shape, blur, blending, rotation and opacity work on it as on any frame.
- Not a kind of fill, because texts, vectors and strokes have those too. Not a new kind of layer, because it would need everything a frame has.

## Where files go
- `pictures/` in the designs folder has the originals, untouched. The same file is stored once; another one with the same name gets a number. `pictures/small/` has the copies for the canvas, and can be made again.
- JPEG, PNG and WebP, by what is in the file and not by its name. At most 50 MB and 100 megapixels.
- Nothing is deleted when a layer is, because undo and other designs may need it.

## Steps, each a commit
1. **Try out** what WebKit gives for a dropped file, a pasted picture and a file copied in the file manager. This decides how step 5 is built. Done:
   - A dropped file: Tauri tells the window its whole path and where it was dropped (`tauri://drag-drop`). The page itself does nothing with it.
   - A copied image, such as a screenshot: the page gets it as a PNG, 3.6 MB in 8 ms.
   - A file copied in the file manager: WebKit hides its path from the page. Rust can read it from the clipboard, but only with `gtk` as a direct dependency. **To ask the user.**
2. **Format:** `picture` in Rust, with the types, version 5 and what agents read about it.
3. **Files:** storing, shrinking, and an address of its own (`picture:`) from which the window may load pictures and nothing else. Both the canvas and `look` draw them. Measure `look`.
4. **Agents** name a file on this computer in `picture.file`, with its whole path. The app stores it and writes the short name. No new tool.
5. **By hand:** drop or paste on the canvas makes a frame as large as the photo, at most 800 px. Dropped on a photo or on an empty box in a page, it goes into that one. Anywhere else it is a new layer in the frame there, because a photo dropped on a page is seldom meant as its background.
6. **Crop by hand:** double-click a photo, then drag it and zoom with the wheel or a slider. Enter keeps it, Escape puts it back, and it is one undo step.
7. **Contrast from real pixels:** `look` also takes a small picture without the words, and compares each text that is now "not checked" with the colors really behind it: photos, gradients and glass.
8. **Measure again**, write down the results, and make one page with a photo to look at.

## Approved
- `gdk-pixbuf` as a direct dependency. Tauri already brings it, so nothing new is downloaded.
- Version 5 of the format. Older files still open.

## Limits
- At most 450 MB with four rich pages and a photo on each. 60 frames a second while the canvas moves.
- `look` within 1 s with four photos.
- A dropped photo of 24 megapixels is on the canvas within 1 s, and the window does not freeze meanwhile.
