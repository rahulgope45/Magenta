# Stage 9E: the agent as a designer

**Goal:** a short request gives a page that the user would show to others.

**State:** done on 2026-12-26. Results in [decision 30](../decisions.md).

## Parts
1. **Before:** three pages with the instructions as they were: a calm page with glass cards, a product page with a photo, a dark dashboard. Done, and the user judged them superb. See [decision 30](../decisions.md).
2. **Quieter checks:** no findings about artwork and charts that are as they should be. Done.
3. **What was not tried yet:** following a reference picture, two or three versions side by side, and the same three pages with a smaller model. Done: only the smaller model needed help.
4. **Instructions only for what goes wrong** in part 3. Then the same runs again, to compare. Done: two instructions, and the user keeps them.

## Limits
- No new agent tool, and at most 1,200 characters of instructions, or a reason for more. It became 1,470, for the reason in decision 30.
- The three pages must not get worse. Rules can make good work dull.

## How a run is done
`claude -p` with `--setting-sources project`, `--strict-mcp-config` and only Magenta's tools, in a scratch folder with `MAGENTA_DIR` of its own. One request of one or two sentences, as a person would type it.
