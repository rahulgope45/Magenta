# Screenshot and checks

**Goal:** Let the agent see its work and catch mistakes before the person does.

## Works now
- Nothing yet

## To do
- Screenshot of a node or the page, returned as an image
- Checks: overlap, overflow, contrast, fixed values where a token exists, a single word on the last line

## Done when
The agent draws a card, looks at it, and fixes a planted mistake without help.

## Notes
Capture uses WebKit's own `snapshot` function if stage 2 proves it works. It only captures what the window has drawn, so the app must be open.
