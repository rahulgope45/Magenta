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
| 8B Components | **Next** |
| 9 Images, adding layers by hand, dragging into another frame | Planned |
| 10 Export and install | Planned |

## Features

| Feature | State |
|---|---|
| [Canvas](features/canvas.md) | Works: draws, pans, zooms, and edits by hand |
| [Agent tools](features/agent-tools.md) | Started: read, edit, look and undo from Claude Code |
| [Storage](features/storage.md) | Started: many designs, autosave, undo |
| [Tokens and text styles](features/tokens.md) | Works: color and number tokens, text styles, and a panel for them |
| [Look: picture and checks](features/checks.md) | Works |
| [Components](features/components.md) | Planned |
| [Export](features/export.md) | Planned |

After version 1: import a website, variations board, comments on the canvas, React and Tailwind export.
