/** Where the window gets a picture from, at most 2,000 px large. src-tauri/src/pictures.rs answers it. */
export const address = (file: string) => `picture://localhost/${encodeURIComponent(file)}`
