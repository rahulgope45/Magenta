# Storage

**Goal:** Never lose work.

## Works now
- Opens one file, set by `MAGENTA_FILE`
- Saves after every change through a temporary file
- Refuses to open a damaged file rather than overwrite it

## To do
- List, create and switch documents in `~/Magenta` (decision 10)
- Recent designs on the start screen
- Pages

## Done when
Several designs can be managed without restarting.

## Notes
Code: `src/server/store.ts`. Opening files by name must stay inside the designs folder. Test a crash while saving, a damaged file, and two copies of the app open.
