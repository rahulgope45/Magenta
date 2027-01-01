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

## 6. Local only (2026-12-22)
No accounts, hosting or network port. Only `npm run dev` opens one, on 127.0.0.1, for live reload.

## 7. Node runs the scripts and interface tests directly (2026-12-22)
Node 24 strips types itself, and its test runner is enough. Only the interface is built, with Vite.

## 8. A desktop app: Tauri 2, Rust and React (2026-12-22)
Magenta should be an app you open, not a server and a browser tab. Tauri shows the existing HTML canvas (decision 2) in a small native window. Rust holds the document rules, saving, undo and agent tools; TypeScript types are generated from Rust so the two cannot drift. Cost: on Linux the window is WebKitGTK, not Chrome, so canvas work must be tried in the real app.

## 9. The app owns the document; agents use a private socket (2026-12-22, changed 2026-12-23)
Claude Code starts `magenta-mcp`, a small program that passes each call to the open app through a Unix socket only this user can access. No network port. The first idea was a mode of the app itself, but only loading the app's libraries takes 19 MB in every Claude Code session.

## 10. Designs live in `~/Magenta` (2026-12-22)
One file per design, outside the source code. The app opens on a list of recent designs.

## 11. MIT license (2026-12-22)

## 12. The old TypeScript parts are removed (2026-12-22, done in stage 4)
Rust replaces `src/core`, `src/server` and `src/mcp`. They were deleted once the desktop window could open and save designs, with their tests rewritten in Rust. Agents cannot draw until stage 5. `src/web` stays: it is the interface inside the window.

## 13. Screenshots come from a second, hidden window (2026-12-22, changed 2026-12-23)
Tauri has no screenshot function, so we call WebKit's `snapshot` (`webkit2gtk` 3) through `with_webview`. The hidden window draws the whole design, and cuts the picture to the node that was asked for, so it has its real size, background and neighbours. (The first idea was to draw it alone on a transparent page.) This works for nodes that are off-screen or larger than the window, at 2x, and while the main window is minimised, and it never disturbs what the user sees. In the hidden window, do not wait for `requestAnimationFrame`: it never fires there. Bring the layout up to date before the capture, or `snapshot` fails: with 500 nodes 8 times out of 8.

## 14. The document format in Rust (2026-12-22)
Same format and version as the TypeScript one, so its files open. Differences:
- Frames have `shadows`, a list of up to 8: `x`, `y`, `blur`, `spread` and `color`. The first is on top, as in CSS. Text and vectors have none yet, because CSS draws those differently.
- A file whose tree is damaged is refused: a missing child, a node in two places, a node nothing refers to, or a node stored under another id.
- A file with the same property, token or node written twice is refused. TypeScript keeps the last one, which would lose the other at the next save.
- Text holding half an emoji is refused, because Rust text cannot hold it.
- The version is checked first, so a file from a newer Magenta says so.
- A misspelled property is refused even when it is set to `null`.
- At most 500 levels of nesting (added in stage 4). Drawing time grows much faster than depth: 500 levels take 0.15 s, 2,000 take 4.4 s, and 6,000 froze the window.
- A document can only be made by `Doc::empty`, `Doc::from_json` or operations, so one in memory is always valid.
- A change is saved before it takes effect. If saving fails, the design and its undo history stay as they were.

## 15. Light on memory (2026-12-22)
Magenta runs next to other heavy programs, with 3 to 4 GB free. The limit is 350 MB for the whole app with a 500-node design. WebKit takes most of that, so features are judged by what they make WebKit do. The hidden window from decision 13 is opened for a picture and closed after, because it can add 175 MB.

## 16. One copy of Magenta at a time (2026-12-22)
The app holds a lock on `.lock` in the designs folder. A second copy says Magenta is already open. Two copies would each hold their own version of a design and overwrite the other's. The system frees the lock when the app stops, even after a crash. If the folder or its lock file is moved or deleted, the next action makes the folder and takes the lock again.

## 17. Never save over a change made outside (2026-12-22)
During each save, when the new text is on the disk and only the swap is left, the file is compared with what Magenta last read or wrote. If it differs, for example after `git checkout`, the change is refused and the file stays. A deleted file is written again, because the open design may be the only copy.

## 18. The app brings its own Inter font (2026-12-22)
`@fontsource-variable/inter`, all weights in one file. Inter is the default font of the format but is not installed on most computers, and the substitute breaks lines elsewhere. Other fonts still have to be installed.

## 19. We speak MCP ourselves, without a library (2026-12-23)
A server with only tools needs five methods, on stdin and stdout. The official Rust library brings an async runtime, and drops a property that is written twice before we can refuse it. We answer both `2026-07-28` and `2025-11-25`; when Claude Code moves on, `crates/agent/src/mcp.rs` has to follow.

## 20. Agents name the design they mean (2026-12-23, changed 2026-12-29)
Agents can create or open a design only from the start screen: see 41. Each change names its design, and is refused when the user has opened another one since. Reading leaves out default values and cuts large designs by level, because Claude Code limits how much a tool may answer.

## 21. One tool to look, with the rules in Rust (2026-12-23)
`look` gives the picture and the likely mistakes together, so an agent cannot skip the checks. The hidden window only draws and measures, because only WebKit knows sizes and line breaks. The rules are in `crates/core`, tested without a window. Findings are hints: nothing is refused because of them.

## 22. A preview in the window, one operation at the end (2026-12-23)
While you drag or type, the window draws the change over the saved design. The operation is sent when you let go or leave the field, so each edit is one save and one undo step. Only the properties that were touched are sent. The preview stays until the saved design with that change is on screen, so nothing jumps back. Sending every movement would fill the 200 undo steps with one drag and write the file 60 times a second.

- **Choosing a color** is a preview while the user drags in the picker, and saved when they let go. (The system's color window, used until stage 9B, never said that it had closed.)
- **Closing the window** first lets it save what is being typed. It closes after one second without an answer, or at once if asked twice before one, so a frozen page cannot stop it. If something could not be saved, the window or the design stays open once and says so. Closing again leaves without it, because a full disk must not keep Magenta open.
- **An edit that changes nothing** is no undo step, and Rust decides that. The window sends what looks unchanged too, because an earlier change may still be on its way.

## 23. A text has a style or its own letters, never both (2026-12-24)
Text styles are in the document as `textStyles`, and the format is version 2. A text that names a style has no font, size, weight or line height of its own, and setting one is refused with a message that says how to go on. Exceptions on top of a style were the other way; they make texts drift from it unseen. Version 1 files open, and are written as version 2 at the next change. A new operation, `set_text_style`, makes a style or changes the properties it is given. It first replaced the whole style, but then a person changing the size could bring back a weight that an agent had just changed.

## 24. Striking designs before components (2026-12-24)
Components were next. Looking at about 25 popular product pages showed that what Magenta lacks most is light, artwork, pictures and type with character, so these come first, and components move to stage 11. The agent should draw abstract artwork itself, from shapes and light, and not download or generate pictures. See the [plan](plans/09-striking-designs.md). The memory limit stays 350 MB for a simple design, and becomes 450 MB for four full pages with photos, glass and glow.

## 25. How light and glass are drawn (2026-12-24)
Measured before building stage 9B, with throwaway pages in WebKitGTK 2.54.5 outside the app. The scene is a page of 1440 x 1000 px with 24 gradient shapes and 12 glass cards; "rich" also blends all shapes and blurs 8 of them.

| Picture for an agent, in a new process | Time |
|---|---|
| No glass | 0.03 s |
| Each card with its own copy of what is behind it | 0.15 to 0.26 s, rich 0.29 to 0.30 s |
| One shared picture without the glass, four times smaller, for all cards | 0.12 to 0.14 s, rich 0.19 s |

| Canvas with four rich pages, in a window of 1400 x 900 px | Median for each frame |
|---|---|
| Zooming, blended but not blurred | 17 ms |
| Zooming, blurred but not blended | 28 ms |
| Zooming, blended and blurred | 31 ms |
| The same, with each page drawn once and then moved | 17 ms in three runs, worst 26 ms |

- **Glass in the picture is one shared picture.** Copies are fast enough here, but each one draws the whole design again, so they get slower with every layer. Glass on glass needs one more picture for each level.
- **Each top layer is drawn once and then moved**, because blur is what makes the canvas slow. Its sharpness when zoomed in, and its memory in the app, are still to be checked.
- WebKit's picture has gradients, blending, blur, rotation and clipping right, compared with Chrome by eye. It leaves out `backdrop-filter`, and blur on a `path` inside an `svg`; on the `svg` itself it works.
- **Our own color picker** replaces the system's color window, which has no transparency, covers the design and cannot be tested. Gradients and glass need all three.

## 26. Gradients (2026-12-24)
A fill, a stroke and the color of a text take a color or a gradient. The format is version 3; older files open, and are written as version 3 at the next change.

- **Parts of the box, not pixels:** an angle for a straight gradient, and a middle and radius from 0 to 1 for a round one. Only the window knows the size of a layer that hugs or fills. So a round gradient is as round as its box is square.
- **A stroke with a gradient** is a box with its middle cut out, because CSS shadows, which draw the other strokes, have one color.
- **A text with a gradient** is cut out of a painted area that is larger than its box, because letters such as y and g reach outside it. A **vector** gets extra stops where the opacity changes, because SVG mixes colors and opacity apart and CSS together.
- **Contrast:** a text is reported when it is hard to read on every color of the gradient, and fine when it is easy to read on all of them and lighter, or darker, than all. Otherwise it is listed as not checked, until `look` measures the real colors (stage 9C).
- **Measured** in the finished app with 500 plain layers and one selected: 287 to 289 MB in three runs, and 285 to 287 MB for `main`, in turn. Dragging in the color picker draws 60 frames a second. A design full of gradients is measured with the rest of stage 9B.

## 27. Light and shape (2026-12-24)
Every layer has `blur`, `blend` and `rotation`; a frame has `glass`, and `clip` takes a shape. The format is version 4; older files open, and are written as version 4 at the next change.

- **Glow is a blurred copy** behind a shape, not a property of its own. That works for any shape, color and gradient.
- **A frame cut to a shape** uses a `clipPath` in parts of the box, so the browser stretches it and the path is never read or changed by us. It also cuts the frame's own stroke and shadows. CSS blurs before it cuts, so a frame with both is drawn as a box in a box.
- **The canvas is drawn once while it moves,** and not all the time: a layer that is kept stays blurred at 600%. Only in designs with blur or glass. One layer for the whole canvas; one for each page, as in decision 25, did not help in the app.
- **Glass in pictures** is blurred by the page and not by CSS, which made WebKit hang from about 40 glass frames. Glass over glass takes about 0.1 s for each level, so at most 40 levels are told apart.
- **Blending has a box of its own** around the layer. On the layer itself, WebKit's canvas forgets it over glass when the layer is also blurred or turned.
- **Glass that blends,** or is in a frame that does, sees nothing behind it, as CSS says. In a frame with opacity, blur, a shape or glass it only sees what is in that frame on the canvas; the picture for the agent shows a little more.
- **Turned layers** are measured as the upright box around them, so the checks say less about them: see [checks](features/checks.md).

| Limit | Result in the finished app |
|---|---|
| 350 MB with 500 simple layers | 331 to 336 MB in four runs, and 327 to 328 MB before stage 9B, in turn |
| 450 MB with four rich pages | 341 MB: 96 blended shapes, 32 of them blurred, and 48 glass cards |
| Median 17 ms for each frame, 95% under 34 ms | 17 ms and 17 ms with those pages. **Over it in the first second** of zooming after the design opens, 25 to 38 ms, and in one or two frames when panning starts |
| A picture with 12 glass cards within 1 s | 0.4 s, and 0.5 s for all four pages with 48. A flower of 19 glass petals over each other takes 1.7 s |
| No limit was set: dragging a layer in one of those pages | Median 24 to 31 ms for each frame |

## 28. Pictures (2026-12-25)
A frame has a `picture`: the name of a file, the part that shows, and a zoom. The format is version 5; older files open, and are written as version 5 at the next change.

- **Not a kind of fill** and not a new kind of layer: see the [plan](plans/09c-pictures.md).
- **The canvas gets small copies,** at most 2,000 px and without motion, from `picture://localhost/<name>`. The page may load pictures from there and from itself, and nowhere else.
- **`gdk-pixbuf` makes them,** as a direct dependency that Tauri already brings.
- **The app starts itself once more** with a setting for glibc (`memory.rs`). Without it, glibc keeps the memory of large photos after they are done: 428 to 466 MB on the day four are added, so over the limit. It reads the setting only when a program starts, and changing it later takes `unsafe` code, which this project forbids.
- **An agent names a whole path** and the app writes the short name. Files are kept before the edit and without holding the design, so the user never waits. When the edit is then refused, the file stays, and trying again costs nothing.
- **Contrast on photos, gradients and glass** is read from a picture without the words that are unclear. More than a fifth of the pixels behind a text must have too little contrast before it is reported.
- **A file copied in the file manager cannot be pasted.** WebKit hides which one it is, and asking GTK takes `gtk` as a direct dependency.

| Limit | Result in the finished app |
|---|---|
| 450 MB with four rich pages and a photo on each | 386 MB, and 389 after four looks, in two runs. 327 to 331 without the photos |
| As smooth as without photos | Panning: median 17 ms for each frame, both ways. Zooming right after opening: 26 to 27 ms, and 26 without. The worst frame was 53 ms in one run of two, and 34 without |
| A picture for an agent with four photos within 1 s | 0.83 to 0.9 s, and 0.66 s without the photos. The setting for glibc costs 0.05 to 0.1 s of it |
| A dropped photo of 24 megapixels on the canvas within 1 s | 0.54 s, and no frame longer than 22 ms meanwhile |

## 29. Type (2026-12-26)
Texts and text styles have `letterSpacing` and `italic`, and a text has `accents`: words that look different. The format is version 6; older files open, and are written as version 6 at the next change. See the [plan](plans/09d-type.md).

- **An accent names its words,** not where they start and end. An agent counts letters badly, and the words stay right when the text around them changes. When an agent changes only the text, Rust compares it with the old one: accents stay on the words they were on, and those whose words are gone go away. The window follows each key and the cursor instead, because "calm calm" with one word deleted does not say which, and sends the accents along with the text. There, a word typed where only the accent's own words were deleted gets its look, and undoing brings back what was deleted with it. If more than those words is replaced, the accent goes away.
- **An accent is an exception to a style,** which decision 23 refused for whole texts. It is allowed for a part of a text, because nobody can see it as a mistake in the style, and all it does not say still follows the style.
- **No size or letter spacing for an accent.** `look` knows the height of a text from its lines and its size.
- **An accent in another font has a line height of 0,** so it does not push the lines apart. Measured: the headline is 134.375 px high with and without it.
- **A text is drawn anew when a color in its accents changes.** Otherwise WebKit leaves the ends of slanted letters in the old color, because they stick out of their word.
- **In a text with a gradient,** words with a color of their own are drawn in a second copy over it. Otherwise the gradient shows through them.
- **Line ends** are all `\n` once a text is read, because a field in the window counts letters that way.
- **Five more fonts** from Fontsource, approved by the user: Fraunces, Instrument Serif, Bricolage Grotesque, Space Grotesk and JetBrains Mono, and the italic of Inter. They add about 1 MB to the app. WebKit loads one only when a design uses it.

| Limit, in the finished app with 500 nodes and a layer selected | Result |
|---|---|
| At most 350 MB | 289 and 291 MB, and 286 and 288 MB in the version before, in turn |
| The same with all six fonts and 330 accents | 299 MB, twice |

One run with the real Claude Code (2.1.358), asked for the top of a calm wellness page with one word that stands out: 28 operations in one call, then a look, 9 small changes and another look. It chose Fraunces for the headline, gave "quiet" italics and a color token of its own with an accent, and no call was refused.

## 30. Fewer instructions, quieter checks (2026-12-26)
Stage 9E was to teach the agent to design. Before writing anything, Claude Code 2.1.358 with Opus 5.6 drew the three pages of the plan with the instructions of stage 9D, one short request each, in two to three minutes. The user found them superb. So instructions are only added for what a test shows to go wrong.

- **The checks were the weak part.** The finished calm page had 20 findings and the dashboard 19, all about hills, glows, chart lines and radius tokens. A real mistake is lost among them. They now have none, and four planted mistakes are all found.
- **Words decide.** Layers without words may lie over each other, and over the edge of anything. Words may lie on the edge of a drawing, but not of a box, because a label that is too long for its button looks like that. A card that brings its own surface may lie over a box without words.
- **A token is named only for what it is used for.** A gap of 8 is not a radius of 8.
- **What is missed now:** two photos or empty boxes that partly cover each other by mistake, and a line without a fill that runs through words. Only the box around a line is known, and the box of a chart line lies over its labels in most charts. The picture shows both.

Then the things that had not been tried. Opus needed no help to follow the style of a picture, to copy a design closely or to draw three versions side by side. The smaller Sonnet 5.6 made the same three pages tidy but ordinary, without an idea of their own, and judged long pages mostly in one small picture. So there are two new instructions: **choose one idea that comes from the subject**, and **look at each part of a long page up close**. All three pages were drawn again with both models, one run each, and compared by eye:

| Page | Opus 5.6 | Sonnet 5.6 |
|---|---|---|
| Product | Better: the cable of the photo also writes a word | Much better: the cable runs down the page |
| Calm | Different: bolder and simpler | Better: one idea, a reflection that settles |
| Dashboard | As good | A little better: one large curve, but still ordinary cards |
| Looks at one part, before and after, in the order above | 4 and 5, 5 and 8, 1 and 2 | 2 and 2, 1 and 4, 0 and 0 |

- **The instructions are 1,470 characters**, over the 1,200 of the plan, because the smaller model gained from them and the user chose to keep them. The test allows at most 1,600.
- **Still reported without need:** a glow that sticks out of an inner frame which does not clip, though the page around it cuts it off neatly. The new calm page of Opus has three.
- **What this does not prove:** one run for each page leaves room for luck, and the example in the instruction, a train line through a timetable, may have led Sonnet to the cable.

## 31. Installing into the user's own folders (2026-12-26)
Magenta was only started with `npm start`, from the project. `npm run install-app` now copies it to `~/.local`, with an entry in the app menu.

- **No package yet.** It needs no administrator password, no new dependency and no bundler, and the user is the only one who installs it. The other ways were an Arch package, and an AppImage that has to bring its own WebKitGTK. They come when others want Magenta.
- **`magenta-mcp` has a fixed place**, so agents stay connected while the project is rebuilt.
- **It does not update itself.** That would need a server or a timer.
- **The icon is a crooked witch hat**, drawn in Magenta: a few words, and a drawing appears. The user chose the roughest version over smoother ones.

## 32. Pictures of designs on the home page (2026-12-27)
A list of names does not help to find a design, so the home page shows a small picture of each. See the [plan for version 1](plans/10-v1-for-people.md).

- **Drawn when they are looked at,** not when a design changes. So nothing runs while someone works, and a design that was changed by another program is drawn again too.
- **The hidden window for agents draws them,** one at a time, without the checks. No second way to draw a design.
- **The date of a picture is that of its design.** No list of what is up to date that could be wrong.
- **What a screen shows first:** of a long page the top, at least 900 px of it, so that a phone is whole. A whole landing page would be a thin strip.
- **Deleting moves the file to the trash,** through `gio`, which comes with WebKitGTK, so without a new dependency. Photos stay, because other designs can use them.

Measured with the finished app and 17 designs, 15 of them with something in them, in turn with the version before:

| | Before | Now |
|---|---|---|
| List on screen after starting | 0.38 and 0.40 s | 0.39 to 0.40 s |
| Memory of the home page | 277 and 280 MB | 302 to 306 MB |
| The first time, while all 15 are drawn | | 401 MB at most, for 5 seconds |
| Processor, 4 to 9 seconds after opening | 3.0 and 3.8% of a core | 3.0 and 3.6% |

## 33. Shapes, lines and a toolbar (2026-12-27)
Two new types of layer, `shape` and `line`, and a bar to draw them, frames, texts and photos. The format is version 7; older files open, and are written as version 7 at the next change. See the [plan](plans/10b-toolbar.md).

- **Shapes hold nothing** (the user's decision). With shapes as frames, which would have been less work, a circle drawn over a rectangle would go into it. What belongs together will be grouped: that is stage 10C.
- **A line is a flat box that is turned.** Its length is its width, its thickness its height, and `rotation` its angle, so that drawing, turning, measuring and the checks need nothing new. Two points would be another way to say where a layer is, next to x, y, w and h.
- **A new layer is a preview until it is saved,** as every change by hand is. It is drawn with the same `NodeView`, in its place in a row or column too, and one drawing is one operation.
- **The file chooser is the one WebKitGTK brings** for a file field, so there is no new dependency. The page only gets what is in the file, so the photo is kept as one that is pasted, and its layer has the name of the file.
- **The schema for agents may be 12,500 characters,** from 10,500. The two types take 1,900 of them.

| Limit | Result in the finished app |
|---|---|
| 350 MB with 500 simple layers | 294 MB twice, and 293 MB twice before this stage, in turn. 299 MB when 300 of them are shapes and lines |

## 34. Groups and selecting several layers (2026-12-27)
A new type of layer, `group`. The format is version 8; older files open, and are written as version 8 at the next change. See the [plan](plans/10c-grouping.md).

- **It works as in Figma** (the user's decision). Rules of our own would confuse people and agents.
- **A type of its own,** and not a frame with a mark: a fill or a layout on a group is refused, with a message that says what it has.
- **The window measures the box of a group.** Only WebKit knows how large a text is. `fitted` in `group.ts` adds to each change by hand what makes the groups around it fit, in the same batch, so it is one undo step. For that it works out in the window how the design will be. Rust still does the operations for real.
- **The change is drawn once before it is saved,** only to measure it, and nobody sees that. Otherwise a card in a group was measured before the change that made it higher. What a cleared property goes back to is in `generated/defaults.ts`, which `cargo test` writes, so the window has no list of its own.
- **After a change by an agent the box can be off,** because the agent does not know the size of a text either. So the outline, the picture and the checks use what is in the group, not its box.
- **Agents read `selected` as a list,** at most 600 characters of it, because a box can select every layer.
- **Only agents have a limit of 500 operations in a batch.** Grouping 400 layers takes 801.
- **The schema for agents may be 13,500 characters,** from 12,500.

| Limit | Result in the finished app |
|---|---|
| 350 MB with 500 simple layers | 295 MB, and 296 MB before this stage. With shapes and lines 301 MB, and 297 MB before. One run of each |
| 60 frames a second with 400 layers selected | Median 17 ms for drawing the box, dragging the layers, and dragging and resizing their group; 95% under 21 ms |

## 35. Export (2026-12-27)
See [export](features/export.md) and the [plan](plans/10d-export.md).

- **The hidden window that draws for agents also draws the files.** So a file looks like the canvas, and there is one way to draw.
- **The SVG has real elements,** and not a picture or a web page inside it. Other programs can edit those. The window measures each line of text, because only WebKit knows where lines break.
- **It is drawn before the save window opens,** so that whatever goes wrong is said before someone chooses a place.
- **`gtk` is a direct dependency,** only for the save window. It is a part of Tauri already, so nothing new is downloaded.
- **At most 64 megapixels, and 32,000 px on a side.** WebKit fails at 32,768 px, and each pixel takes 8 bytes while the file is made. An SVG has no limit.
- **Tests that start a program do not run beside those that check the lock on the folder.** `gdk-pixbuf` starts one to read a picture, and for a moment that holds the lock too. See `turns` in `src-tauri/src/lib.rs`.

| Limit | Result |
|---|---|
| 350 MB with 500 simple layers | 296 MB, and 295 MB before. One run of each, in the finished app |
| Memory for a page of 1920 x 1080 at 4x | At most 203 MB more for a PNG and 327 MB more for a JPEG. All of it is given back. One run of each, in a debug build |
| Time for that | 2.4 s for a PNG and 5.4 s for a JPEG in the same runs, with the save window |

## 36. Pages (2026-12-28)
See [canvas](features/canvas.md#pages) and the [plan](plans/10f-pages.md).

- **Version 9 of the format:** `pages`, each with an id, a name and `roots`, in place of `roots`. The nodes stay in one list, so moving a layer to another page only changes who holds it.
- **One operation, `set_page`,** like `set_token`: it adds, changes and deletes. The id of a page works as `parent`, so `create` and `move` need nothing new.
- **`parent: null` is the open page.** The app fills in its id before the operation is done. Refusing `null` with several pages was the first plan, but then each call of an agent would need an id that it seldom cares about.
- **The app knows which page is open,** not the window, because agents need it too. It is not saved: a design opens on its first page.
- **Whatever draws or checks gets a design with one page.** So the pictures, the checks and the export did not have to learn about pages.
- **The schema for agents may be 14,000 characters,** and was 13,500.

| Limit | Result |
|---|---|
| 350 MB with 500 simple layers | 290 MB, and 287 MB before. One run of each, in the finished app |

One run with the real Claude Code, asked for a second page, a text moved there and a small card: one call with six operations, right the first time, and one look at that page.

## 37. Drawing and handling (2026-12-28)
See [canvas](features/canvas.md#drawing) and the [plan](plans/10g-handling.md).

- **No new kind of layer for what is drawn by hand.** A pencil line is a vector with a stroke, and a brush line one with a fill. So agents, export, undo and pages work with them at once. The price: the thickness of a brush line cannot be changed later.
- **Version 10 of the format:** `strokeCap` of a vector, `butt` or `round`, which also rounds the corners. It has SVG's words, as `fillRule` has. Older designs open and look the same.
- **A brush line is several outlines that lie over each other in corners.** One outline would cross itself there and leave holes.
- **A line keeps only the points it needs,** within half a pixel on the screen of where the hand went.
- **A copy is made of `create` operations with new ids.** So there is no operation or agent tool for it. It goes through the clipboard of the desktop as data of a kind of our own, which WebKit keeps, so it also works between designs, and a screenshot that is copied later takes its place.
- **Edges snap to edges and middles to middles.** An edge that also sticks to middles stops too often. The neighbors are measured once for each frame that something is dragged to.

| Limit | Result |
|---|---|
| 350 MB with 500 simple layers | 291 MB, and 293 MB before. One run of each, in the finished app |
| The same with 200 drawn lines more | 330 MB, one run |
| 60 frames a second with 500 layers | Median 16 ms and 95% within 18 ms for dragging, resizing and drawing a shape with snapping, the same as before. Drawing by hand: median 16 to 17 ms, 95% within 19 ms |

Window tests that use the clipboard run in a hidden `mutter --headless`, which has a clipboard of its own.

## 38. Packages (2026-12-28)
See [install](features/install.md) and the [plan](plans/10h-sharing.md).

- **A small script of our own makes the packages,** not Tauri's bundler. That would be a new dependency, and does not make packages for Arch. `dpkg-shlibdeps` finds out what the `.deb` needs.
- **Built on Ubuntu 22.04,** the oldest system that Magenta supports, so that the same `.deb` works on newer ones.
- **The image has the tools and not the project,** so what a contributor changes in the folder is what is built.
- **The licenses of all parts go along,** because most of them ask for that wherever the program goes.
- **GitHub only makes a draft of a release.** The user publishes it, after trying a package.
- **The first version is 0.1.0.** It is 1.0.0 once it ran on a real Ubuntu or Mint.

## 39. Zoom and scale (2026-12-28)
See [canvas](features/canvas.md#scaling) and the [plan](plans/10i-zoom-and-scale.md).

- **Scaling is a batch of `update` operations,** one for each layer. A scale in the format would need no batch, but then a size of 16 would not look like 16, and agents, the checks and the export would all have to count with it.
- **It takes tokens and text styles off sizes,** because changing the token would change every other layer that uses it.
- **Rulers count from the screen that is worked in,** as people line things up in that and not on the canvas. They are drawn on two `<canvas>` elements in the same step that places the outlines, and cost no speed or memory that could be measured with 500 layers. Hiding them is remembered in the window's own storage, not in a design.
- **The thickness of a vector is left alone.** It is in the measure of the drawing, which grows with its box.

| Limit | Result |
|---|---|
| 60 frames a second with 500 layers | Not reached while a screen with 501 layers is scaled, all of which change: median 21 ms, 90% within 25 ms, in a hidden desktop without graphics card |
| Memory | No change: 373 MB with 500 layers and 377 MB before, measured in the same way, one run of each. Zooming to 5% or 3,200% adds nothing |

## 40. Flatpak and AppImage (2026-12-28)
See [install](features/install.md) and the [plan](plans/10j-flatpak.md).

- **The Flatpak reaches only `~/Magenta`** and what the user chooses in the windows of the desktop. No network, because Magenta needs none. The price: a photo dropped from another folder cannot be read, and Magenta says so, also to an agent that names one. Another designs folder has to be shared first, or Magenta does not open it.
- **Made with `flatpak` alone,** from the same programs as the `.deb`. `flatpak-builder` would build everything a second time. Flathub will want that, but it is for later.
- **The AppImage stays, because its windows are not blank:** not here on Wayland and X11, and not in a clean Fedora. It is the last choice in the README, because it brings its own WebKit, which gets no fixes until the next version of Magenta.

| | Size | Memory with 500 layers |
|---|---|---|
| `.deb` | 3.8 MB | 373 MB |
| Flatpak | 3.7 MB, and 1.1 GB of GNOME that apps share | 360 MB |
| AppImage | 83 MB | Not measured |

## 41. Agents create and open designs (2026-12-29)
Until now only the user could, to decide what is on screen (decision 20). In use, the user had to prepare a file each time before an agent could draw ([issue 36](https://github.com/rahulgope45/Magenta/issues/36)).

- **One tool, `open_design`,** which makes a new design with `create`. A wrong name never makes one by accident.
- **Only when none is open.** The user may be working in the open one, and leaving it forgets what can be undone. So the agent has to ask.
- **Nothing to allow in the window.** A new design takes nothing away, and the user sees it at once.
- **An agent can open a design while the user types a name.** The name of a new design is kept, a name being changed on a card is not. The next keys, Ctrl+Z too, do nothing in the editor until the user presses something there.
- **`read_design` lists the designs when none is open,** at most 150, the last changed first. Agents call it first anyway, so this needs no tool of its own.

## 42. Layout: padding by side, free layers, tokens for places (2026-12-29)
In use, an agent placed whole sections of a page by hand, because a layout could not do what they needed (issues [26](https://github.com/rahulgope45/Magenta/issues/26), [27](https://github.com/rahulgope45/Magenta/issues/27) and [28](https://github.com/rahulgope45/Magenta/issues/28)). Format version 11.

- **Padding is still one property,** with one value, `[vertical, horizontal]`, or `top`, `right`, `bottom` and `left`. Rust saves the shortest of those that says the same, so older designs do not change.
- **`free` on the layer, not a kind of frame.** It takes one layer out of the row or column, and `x` and `y` place it there. In a frame without layout it does nothing. The alternative, a frame around the photo and the row, needs one more frame each time, and that one cannot hug the row.
- **A free layer that fills covers the frame with its padding,** which is what a background is for. A hugging frame does not count free layers.
- **What is dropped on an empty frame that covers its whole parent goes to that parent,** and so does what is drawn there. Otherwise every layer dragged over a background photo would end up in it.
- **Places and sizes are numbers in the window.** The tree turns tokens into numbers where it is built, and keeps the saved node next to it for the side panel and for copies. So dragging, snapping and groups did not have to learn about tokens.
- **`check` does not ask for a token for a place or size** that has the same number as one. Most of those numbers are measured, so it would mostly be wrong.
- The description of the operations that agents read may be 14,900 characters long, where it was 14,000. It is 14,700 now.

## 43. What look tells an agent (2026-12-29)
Agents that drew two pages could not know how large a text became, and found no real mistake among eight findings (issues [25](https://github.com/rahulgope45/Magenta/issues/25), [33](https://github.com/rahulgope45/Magenta/issues/33), [37](https://github.com/rahulgope45/Magenta/issues/37) and [32](https://github.com/rahulgope45/Magenta/issues/32)). Format version 12.

- **`look` says where layers ended up, and `edit_design` does not.** Only a window can measure, and the hidden one takes up to 175 MB. Opening it after every edit is too much for a laptop with 3 GB free, and `look` has the numbers anyway. So an agent has to look before it knows them.
- **As operations have them:** in the frame around the layer and before it is turned, not as pixels of the picture.
- **Letters, not lines,** decide whether words overlap something. A line is about twice as high as the letters of a large word.
- **Words over the edge of a photo** are judged by the part that is on the photo. One dark corner under the last letter is still found, though it is too little to make the whole text hard to read.
- **`intended` is in the design,** on the layer that a finding names, so it also holds for the next agent. It is for a kind of finding and not for one pair of layers, which would need the ids of others that can go away. `look` counts what it leaves out.
- **A color in a gradient has a token only if that is used in a gradient,** or nowhere yet, as with numbers in decision 30.
- **At most six parts in one look,** because each picture takes an agent up to about 3,100 tokens. One picture is still sent as before, so a `magenta-mcp` from before the update goes on working.
- The description of the operations may be 15,200 characters long, where it was 14,900.

| Measured in the app | Result |
|---|---|
| Four parts of 1200 x 800 px with glass, in one call | 0.54 s, and 1.2 s in four calls. The same pictures, byte by byte |
| A page with 1,800 texts | 1.5 s, and 0.8 s before. It is the letters that take long |
| The edges of letters of 250 to 300 px | Within 2 px of the picture, with three fonts |

## 44. A layer with what is in it (2026-12-29)
An agent needed 63 operations for a page of 63 layers, and wrote every id again as the parent of others ([issue 31](https://github.com/rahulgope45/Magenta/issues/31)).

- **`create` takes `children` in its node,** in the form that `read_design` answers with. It is the same as an operation for each, which still works. The file and what the window sends stay as they are, so the format is still version 12.
- **An id can be left out.** The app makes it from the name, such as `total-row`, or `total-row-2` when that is taken. The answer lists the new ids in the order of the layers, about a hundred at most. When a later operation in the same call says `total-row` and that can be the old layer or the new one, the call is refused: changing the wrong layer would go unnoticed.
- **Every new layer counts** toward the 500 of one call.
- **The description refers to itself,** a layer in a layer. Claude Code takes that. It may be 15,500 characters long now, where it was 15,200.

Tried with Claude Code on an empty design: it drew a card of 27 layers with one `create`, which left out most ids, and all was right the first time.

## 45. Changed photos and film grain (2026-12-29)
Agents had to clean the paper of drawings and make noise with scripts outside Magenta (issues [42](https://github.com/rahulgope45/Magenta/issues/42) and [40](https://github.com/rahulgope45/Magenta/issues/40)).

- **Version 13 of the format:** a `picture` has `brightness`, `contrast` and `grayscale`, and a frame or shape has `grain` and `grainSize`. Older designs open and look the same.
- **Rust changes the photo, not a CSS `filter`.** WebKitGTK applies a filter at the size of the layout and enlarges what comes out, so photos lost detail when they were zoomed or exported. Now the address of the photo says what to change, and `pictures.rs` answers with other pixels. The numbers mean what they do in CSS, so an SVG can have them as a filter and keep the photo as it was.
- **Grain is one tile of 256 px,** 51 kB in the app and nothing in a design. `scripts/grain.ts` makes it.
- **Its pixels are black or white and partly see-through,** so it needs no blending. Overlay is closer to film, but an empty frame with it would only mix with the frame around it, and a see-through PNG with glass would come out wrong. Unlike overlay, it can also be seen on pure black and white.
- **Under what is in the frame,** so that words stay clean. An empty frame on top does the other thing.
- **Words on grain are checked in the picture,** because on white or black, grain only takes contrast away. Too little contrast without the grain is still reported at once.
- The description of the operations may be 16,200 characters long now, where it was 15,500.

Measured in the optimized app: a photo of 2,000 x 1,500 px shows 0.1 s after a change, and a picture for an agent takes 0.1 s longer with one. A page of 1440 x 4000 px with grain still scrolls at 60 frames a second, and a picture of it takes 0.3 s instead of 0.2. Photos are changed one at a time: with 20 changed photos on a page, the app itself takes 171 MB at most, where all at once took 604. The last of them shows after 1.7 s instead of 0.5. One run of each.

## 46. Gradients between two points, and text that runs down (2026-12-29)
A petal turned by 36 degrees needed a script to work out the angle and stops of its gradient (issue [41](https://github.com/rahulgope45/Magenta/issues/41)). A word from top to bottom needed a line break after every letter (issue [39](https://github.com/rahulgope45/Magenta/issues/39)).

- **Version 14 of the format.** Older designs open and look the same.
- **A straight gradient has an `angle`, or `from` and `to`:** two points as parts of the width and the height, inside the box or outside. Never both, so that nobody has to know which one counts.
- **CSS only knows angles,** so the window writes the size of such a layer on it as `--w` and `--h`, and the angle and stops are worked out from that. One observer for all of them, and none for layers without such a gradient. Beside the same gradient with an angle, no pixel is off by more than 1 of 255.
- **A text has a `direction`:** `across`, `upright` or `turned`. The last two are lines from top to bottom, from right to left, as in Japanese, so they serve that too.
- **Turned letters are CSS,** `writing-mode: vertical-rl` with letters on their side. **Upright letters are not:** WebKitGTK 2.54 draws them on top of each other and off the middle. So each letter gets a cell as high as the font size, and the letters of a word stay together. Japanese, Chinese and Korean can break after most letters, and Thai between words. Marks such as ー get the shapes for lines that run down.
- **A text field cannot have cells,** so upright letters are turned while they are edited in place.
- **In an SVG** nothing depends on `writing-mode`, which many programs leave out. Beside the app's own picture, the letters are within 2 px.
- The description of the operations may be 16,800 characters long now, where it was 16,200.

Measured with a debug build: 500 plain layers take 328 MB, and 324 before this change. With 250 gradients between points and 250 upright texts in their place it is 373 MB, and zooming still draws 60 frames a second, with the slowest at 31 ms. One run of each.

## 47. A part of a photo in front (2026-12-29)
A word that runs behind a person needed the photo twice, with the same crop, size and place (issue [29](https://github.com/rahulgope45/Magenta/issues/29)).

- **Version 15 of the format.** Older designs open and look the same.
- **`picture.front` is an outline on the photo.** What is in the frame runs behind that part. Its `viewBox` is the whole photo, however it is cropped, so nothing has to be worked out again when the crop, the size or the place changes.
- **Not a mask on the word.** That would belong to the place of the word, so moving the word would move the hole too. And every layer behind the person would need its own.
- **It covers all that is in the frame.** Which layers are behind is said by where they are, as everywhere, and not by a property of each.
- **The window draws the photo a second time,** cut to the outline, with the grain and the stroke of the frame. WebKit keeps one copy of the pixels. The outline is placed when the photo has loaded and when the size changes, with the observer that gradients between points use.
- **A photo that can be seen through is there only once.** Else its soft hair would be darker inside the outline. So the lower one has a hole there, about a pixel smaller than the part in front, or a line would show between them. Where the outline goes through something half clear, that pixel is a little darker. There is no hole where the part in front is solid, because glass next to it would show what is under the photo. Clear places elsewhere in the photo, such as round corners, do not count. `clear.ts` finds out from a copy of 200 pixels; photos are sent with a header that lets the page read them.
- **The hole is a mask from a `data:` picture.** WebKit takes no SVG mask from the page itself, and a clip cannot leave out a path that crosses itself, as a hand often draws it. So the content policy allows `data:` for pictures, and only for those. Nothing in such a picture can run or load anything.
- **The checks know what is covered.** The page measures which parts of a text lie under the part in front (`covered.ts`), where the photo is not clear. They do not count for its contrast, and a text of which more than three quarters are covered is reported as `overlap`.
- **An agent cannot lose it by accident.** A picture is replaced as a whole, but `front` stays while the file is the same, until it is null. It was drawn by hand, and nobody who makes a photo lighter thinks of it.
- **By hand** someone drags around the part once. A mask that fades, and finding the person by itself, are left for later.
- The description of the operations may be 17,500 characters long now, where it was 16,800.

## Stage 8A results (2026-12-24)
Measured with the finished app, on the same laptop, in turn with the version before.

| Limit | Result |
|---|---|
| At most 350 MB with 500 nodes and a layer selected, and at most 10 MB more than before | 354 to 359 MB in three runs, and 349 to 358 MB before in four. So no real difference, but **over 350 MB both ways** |
| Dragging: median 17 ms for each frame, 95% under 34 ms | 17 ms and 17 ms; worst 26 ms |
| A changed style that 500 texts use, on screen within 100 ms | Median 30 ms, worst 34 ms |
| Less than 1% of a core when idle | 0.17% in two runs, and 0 to 0.17% before. In the first run of each it was still 5 to 7% six seconds after opening |

- 382 MB after dragging in those 500 nodes, and 376 to 378 MB before.

One run with the real Claude Code (2.1.357), asked for a pricing section that is easy to restyle, and then for larger and bolder plan names: 59 nodes in one call, every text with one of six styles, and all plan names changed with one `set_text_style`. No findings, and no refused call.

## Stage 7 results (2026-12-23)
Measured with the finished app, on the same laptop, with 500 nodes and a layer selected.

| Limit | Result |
|---|---|
| Dragging: median 17 ms for each frame, 95% under 34 ms | 17 ms and 17 ms, for both moving and resizing; worst 19 ms |
| Let go to the saved design on screen within 50 ms | Median 15 ms, worst 16 ms |
| At most 350 MB, and at most 10 MB more than before this stage | 338 to 349 MB, and 338 to 348 MB before, in three runs in turn. In one earlier pair 352 and 351 MB, so slightly over both ways |
| Less than 1% of a core when idle | 0, as before. While the mouse moves over the window up to 20%, also as before |

- 374 MB after 20 seconds of dragging in those 500 nodes. Not compared with the version before, which cannot drag.
- The pictures that `look` makes are the same as before, byte for byte.
- Closing the window takes 0.01 s, and 1 s when the page is frozen.

For testing: a window that loses the focus also leaves its field, which saves. Try one window at a time. The color window and the close button are GTK's, and a script can press them through the accessibility interface (AT-SPI).

## Stage 6 results (2026-12-23)
Measured with the finished app, on the same laptop and in the same way as stage 4.

| Limit | Result |
|---|---|
| A look at 500 nodes within 2 s | Median 0.25 s, worst 0.28 s. 5,000 nodes take 0.7 to 0.8 s |
| Within 20 MB of before, ten seconds after a look | At most 16 MB more after 13 looks, in seven runs |
| At most 350 MB with 500 nodes | 293 to 347 MB. During a look 366 to 445 MB, for a quarter of a second. It differs by the hour: the same program took 30 MB more later that day, so compare two versions in turn |
| Less than 1% of a core when idle | 0 to 0.2% after looks, apart from the mouse moving over the window (see stage 5) |
| At most 1,568 px on the long side | 1,568 px, also for a design 20,000 px wide |

- The canvas moves as smoothly during a look as without one: with 5,000 nodes, median 17 ms and 95% under 54 ms, both ways.
- Closing Magenta during a look ends it in 0.06 s, also when the hidden page hangs. A page that hangs is ended after 10 s.

Two runs with the real Claude Code (2.1.357):
- **A sign-up card:** drawn in one call, then looked at. No findings, and none needed.
- **A card with a cut-off title, grey text on grey and a color that has a token:** one look, one edit that fixed all three, and a second look. It left three overlapping avatars alone, but their layer was called "overlapping on purpose", so that proves little.

For testing: a WebDriver session ends when Magenta ends the process of a page that hangs. The app itself goes on.

## Stage 5 results (2026-12-23)
Measured with the finished app, on the same laptop and in the same way as stage 4.

| Limit | Result |
|---|---|
| `magenta-mcp`: at most 5 MB, no processor use while it waits | 1 MB of its own, 3 MB with shared parts; none |
| At most 350 MB with 500 nodes | 316 MB |
| At most 100 MB more after 200 changes to 5,000 nodes | 111 MB right after, so slightly over, as in stage 4; 85 MB ten seconds later |
| Less than 1% of a core when idle | 0 when nothing happens. About 20% for three seconds after a design opens, and while the mouse moves over the window; both were there before this stage |
| One change by an agent to 500 nodes within 50 ms | Median 4 ms, worst 17 ms, saved on the real disk |
| At most 40,000 characters for one `read_design` | 38,008 for the 500-node design, which does not fit whole |

Two runs with the real Claude Code (2.1.356):
- **A landing page for a made-up product:** 141 operations in one call, all correct the first time. Magenta was no longer open when that call came, and the agent said so and what to do. The same call, sent again by hand, drew the whole page.
- **A property that does not exist (`cornerRadius`):** refused by name. The agent explained why, and the next call was right.

## Stage 4 results (2026-12-22)
Measured with the finished app (`npm start`) on the same laptop. Memory is the whole app: the window, WebKit's processes and shared parts counted once.

| Limit | Result |
|---|---|
| At most 350 MB with 500 nodes | 303 to 320 MB in three runs (267 to 285 MB on the start screen) |
| At most 100 MB more after 200 changes to 5,000 nodes | 98 to 105 MB right after, so slightly over in one of three runs; 72 to 83 MB ten seconds later |
| Less than 1% of a core when idle | 0.07% |
| 500 nodes on screen within 1 s of starting | 0.45 s: 0.36 s to the list, 0.09 s to open the design |
| 60 frames a second | Median 17 ms, worst 19 ms, for both pan and zoom |

- 5,000 nodes open in 0.4 s and take 421 to 446 MB. A change there is saved and drawn in 50 ms.
- A card with a stroke and two shadows matches Chrome, apart from the paragraph that sits 1 px lower.
- Building needs up to 2.4 GB of memory for `npm run dev` and 2.3 GB for `npm start`, with the 4 jobs set in `.cargo/config.toml`. With 2 jobs `npm start` needs 1.7 GB but takes 135 s instead of 78. The app file is 9 MB.
- Not tried: WebKit's cache model for one-page apps. It needs another direct dependency, and the limit is met without it.

## Stage 2 results (2026-12-22)
Measured with Tauri 2.13.1, WebKitGTK 2.54.5, GNOME on Wayland, 60 Hz, 1x display scale.

| Check | Result |
|---|---|
| Window | Opens on native Wayland without `WEBKIT_DISABLE_DMABUF_RENDERER`. No flicker seen |
| Card against Chrome | Same layout with the same font; one paragraph sits 1 px lower |
| Pan and zoom, 500 nodes | 60 frames a second; median 16.7 ms, 95% under 18 ms, about 3 to 4 ms of script per frame |
| Capture | Sharp; 3 to 40 ms, or 140 ms for 4992 x 6192 pixels |
| Covered or minimised | Works, and shows changes made while hidden |
| Strict input in Rust | Names the misspelled property, the valid ones and the operation's index |

Not tested: the NVIDIA GPU (WebKit chose the AMD one) and display scales above 1x.

Found on the way, to settle in later stages:
- Inter, the default font, is not installed here, and `system-ui` differs between WebKit and Chrome, which changes line breaks. The app should ship its default font.
- The document format has no shadow property (added in 14).
- In Rust, write shared fields out in each node type. With serde's `flatten`, the error no longer lists the valid names.
