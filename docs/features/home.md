# Home page

**Goal:** Find a design by how it looks, and keep the list tidy.

## Works now
- A card for each design, the last changed first: a small picture, the name and when it changed. A press on the picture opens it.
- The picture shows the first page that has something on it, but of a long screen only the top. An empty design, or one that cannot be read, shows its first letter.
- A design that is copied into the folder, changed there or taken out shows at once, also while another window has the focus.
- The menu on a card: open, rename, duplicate, delete. A double-click on the name renames it too.
- **Rename:** Enter or a click elsewhere saves, Escape leaves it as it was. A name that is taken stays in the field, with a message.
- **Duplicate** makes "Brand copy", then "Brand copy 2".
- **Delete** asks first, and moves the file to the trash of the desktop. Its photos stay, because other designs can use them. If there is no trash, the design stays, and the message says why.

## To do
- Search or folders, once there are many designs

## Done when
Someone finds, copies and deletes designs without the file manager.

## Notes
- Code: `StartScreen.tsx`, `Card.tsx` and `previews.ts` in `src/web`, `crates/store/src/manage.rs`, and `Doc::card` for what a picture shows.
- The pictures are in `.previews` in the designs folder, and can all be made again. Each has the date of the design it was made of, so another date means that it is out of date.
- They are drawn by the hidden window that also draws for agents, one at a time, and only while the home page is open. One that failed is tried again when the list is loaded again. See decision 32.
- `src-tauri/src/watch.rs` watches the folder through GTK, which asks the system and has no timer. It starts when the list is read and stops when a design opens, so saving never wakes it. The list is also read again when the window gets the focus, for folders that cannot be watched.
- What the watch tells never makes the folder again: the user can be moving it, or putting a link in its place. Only an action of the user or an agent does, or coming back to the window. Pictures also wait until then, because each takes a hidden window. Pictures that were still to be drawn are left out then.
- Keep the styles of a card under `.card` or `.start`: the lists in the side panel also use the class `more`.
