# Status

Update this when a stage or feature changes state.

## Desktop app stages

| Stage | State |
|---|---|
| 1 Setup | Done: git, license, docs, system packages, Rust 1.100 |
| 2 Risk test: window, sample card, screenshot | Passed: [results](decisions.md#stage-2-results-2026-12-22) |
| 3 Core in Rust | Done: [plan](plans/03-core-rust.md) |
| 4 App: window, canvas, files, autosave | Done: [results](decisions.md#stage-4-results-2026-12-22), [plan](plans/04-app.md) |
| 5 Agent tools | Done: [results](decisions.md#stage-5-results-2026-12-23), [plan](plans/05-agent-tools.md) |
| 6 Look, picture and checks: first daily-use version | Done: [results](decisions.md#stage-6-results-2026-12-23), [plan](plans/06-look.md) |
| 7 Editing by hand | Done: [results](decisions.md#stage-7-results-2026-12-23), [plan](plans/07-hand-editing.md) |
| 8A Text styles and a token panel | Done: [results](decisions.md#stage-8a-results-2026-12-24), [plan](plans/08-text-styles.md) |
| 9A Layer list: folding, renaming, deleting | Done: [plan](plans/09-striking-designs.md) |
| 9B Light and shape: gradients, glass, glow, blending, rotation, clipping | Built: [results](decisions.md#27-light-and-shape-2026-12-24), the user still compares the petals, [plan](plans/09b-light-and-shape.md) |
| 9C Pictures | Built: [results](decisions.md#28-pictures-2026-12-25), the user still tries it, [plan](plans/09c-pictures.md) |
| 9D Type: letter spacing, italics, accents, five more fonts | Built: [results](decisions.md#29-type-2026-12-26), the user still tries it, [plan](plans/09d-type.md) |
| 9E The agent as a designer | Done: [results](decisions.md#30-fewer-instructions-quieter-checks-2026-12-26), [plan](plans/09e-designer.md) |
| 10 Version 1 for people: [plan](plans/10-v1-for-people.md) | Started |
| 10A Home page: pictures, rename, duplicate, delete | Done: [results](decisions.md#32-pictures-of-designs-on-the-home-page-2026-12-27) |
| 10B Toolbar: frames, shapes, text, images | Built: [results](decisions.md#33-shapes-lines-and-a-toolbar-2026-12-27), the user still tries it, [plan](plans/10b-toolbar.md) |
| 10C Selecting several layers and grouping them | Built: [results](decisions.md#34-groups-and-selecting-several-layers-2026-12-27), the user still tries it, [plan](plans/10c-grouping.md) |
| 10D Export: PNG, JPEG and SVG | Built: [results](decisions.md#35-export-2026-12-27), the user still tries it, [plan](plans/10d-export.md) |
| 10F Pages, and moving layers between frames and pages | Built: [results](decisions.md#36-pages-2026-12-28), the user still tries it, [plan](plans/10f-pages.md) |
| 10G Drawing and handling: arrow keys, copying, snapping, pencil and brush | Built: [results](decisions.md#37-drawing-and-handling-2026-12-28), the user still tries it, [plan](plans/10g-handling.md) |
| 10H Sharing Magenta: a Dockerfile for contributors, and packages | Built: [results](decisions.md#38-packages-2026-12-28), a real Ubuntu or Mint is still to try, [plan](plans/10h-sharing.md) |
| 10I Zoom, rulers and scale | Built: [results](decisions.md#39-zoom-and-scale-2026-12-28), the user still tries it, [plan](plans/10i-zoom-and-scale.md) |
| 10J Flatpak and AppImage | Built: [results](decisions.md#40-flatpak-and-appimage-2026-12-28), a real Fedora is still to try, [plan](plans/10j-flatpak.md) |
| 10K Layout: padding by side, free layers, tokens for places and sizes | Built: [results](decisions.md#42-layout-padding-by-side-free-layers-tokens-for-places-2026-12-29), the user still tries it |
| 10L What `look` tells an agent: where layers are, fewer false findings, several parts | Built: [results](decisions.md#43-what-look-tells-an-agent-2026-12-29), the user still tries it |
| 10M A layer is created with what is in it, and ids are made from names | Built: [results](decisions.md#44-a-layer-with-what-is-in-it-2026-12-29), the user still tries it |
| 10N Brightness, contrast and grayscale of a picture, and film grain | Built: [results](decisions.md#45-changed-photos-and-film-grain-2026-12-29), the user still tries it |
| 10O Gradients between two points, and text from top to bottom | Built: [results](decisions.md#46-gradients-between-two-points-and-text-that-runs-down-2026-12-29), the user still tries it |
| 10P A part of a photo in front of what is in its frame | Built: [results](decisions.md#47-a-part-of-a-photo-in-front-2026-12-29), the user still tries it |
| 11 Components (was 8B) | Planned |
| 12 Export and install | Started: Magenta installs into the app menu of this computer, exports (10D), and has packages (10H) |

## Features

| Feature | State |
|---|---|
| [Home page](features/home.md) | Works |
| [Canvas](features/canvas.md) | Works: pages, a toolbar to draw with, also by hand, groups, copying, snapping, and editing by hand, also photos |
| [Agent tools](features/agent-tools.md) | Started: create, open, read, edit, look and undo from Claude Code |
| [Storage](features/storage.md) | Started: many designs, autosave, undo |
| [Tokens and text styles](features/tokens.md) | Works: color and number tokens, text styles, and a panel for them |
| [Look: picture and checks](features/checks.md) | Works |
| [Components](features/components.md) | Planned |
| [Export](features/export.md) | Works: PNG, JPEG and SVG |
| [Install](features/install.md) | Works on this computer: app menu, icon, update and removal. Packages for Ubuntu, Mint and Arch, tried in containers but not on a real Ubuntu yet |
| [Landing page](features/site.md) | Built: one HTML page in `site/`, goes on GitHub Pages once that is turned on |

After version 1: video, import a website, variations board, comments on the canvas, React and Tailwind export.
