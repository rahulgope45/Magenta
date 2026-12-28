//! Exports a design as a file, in the place that the user chooses in the save window of the desktop.

use crate::{
    MAIN,
    commands::with,
    look::{Export, Look},
    state::State,
};
use gtk::{FileChooserAction, FileChooserNative, ResponseType, prelude::*};
use serde::Deserialize;
use std::{
    cell::RefCell,
    env,
    ffi::OsString,
    os::unix::ffi::OsStringExt,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError, mpsc},
};
use tauri::{AppHandle, Manager, async_runtime};
use webkit2gtk::{
    gio::{self, Cancellable, FileQueryInfoFlags},
    glib,
};

/// As the interface calls them.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    Png,
    Jpeg,
    Svg,
}

impl Format {
    /// How a file of this kind can end. The first one is added to a name without any.
    fn endings(self) -> &'static [&'static str] {
        match self {
            Self::Png => &["png"],
            Self::Jpeg => &["jpg", "jpeg"],
            Self::Svg => &["svg"],
        }
    }
}

/// The folder of the last export, where the next one starts.
#[derive(Default)]
pub struct LastFolder(Mutex<Option<PathBuf>>);

const MAX_SCALE: u8 = 4;

/// File systems allow 255 bytes, and the ending and a temporary name need some.
const MAX_NAME: usize = 100;

/// Draws a node, or everything, and saves it where the user wants it. The scale of an SVG makes no difference. Answers with that place, or with nothing if the user
/// changed their mind.
///
/// It is drawn first, so that whatever goes wrong is said before the user chooses a place. On a thread of its own: see
/// `draw_preview`.
#[tauri::command]
pub async fn export_design(
    app: AppHandle,
    id: Option<String>,
    format: Format,
    scale: u8,
) -> Result<Option<PathBuf>, String> {
    let export = move || {
        if !(1..=MAX_SCALE).contains(&scale) {
            return Err(format!("{scale}x is not a size here; use 1 to {MAX_SCALE}"));
        }
        let (sight, name) = with(&app.state::<Mutex<State>>(), |state| state.export(id))?;
        let kind = match format {
            Format::Png => Export::Png(scale),
            Format::Jpeg => Export::Jpeg(scale),
            Format::Svg => Export::Svg,
        };
        let bytes = app.state::<Look>().export(&app, sight, kind)?;
        let Some(path) = ask(&app, &name, format)? else {
            return Ok(None);
        };
        magenta_store::save_export(&path, &bytes).map_err(|e| e.to_string())?;
        Ok(Some(real_place(&path)))
    };
    async_runtime::spawn_blocking(export).await.map_err(|e| e.to_string())?
}

/// Asks for a place until it has the right ending, or the user gives up.
fn ask(app: &AppHandle, name: &str, format: Format) -> Result<Option<PathBuf>, String> {
    let last = app.state::<LastFolder>();
    let mut folder = last.0.lock().unwrap_or_else(PoisonError::into_inner).clone();
    let mut name = format!("{}.{}", file_name(name), format.endings()[0]);
    loop {
        let Some(path) = show(app, name, folder)? else {
            return Ok(None);
        };
        let whole = with_ending(&path, format);
        // The window asked about the name that was typed, and not about this one. A Flatpak may save only what was typed.
        let ask_again = whole != path && (whole.exists() || in_flatpak());
        folder = whole.parent().map(real_place);
        if !ask_again {
            last.0
                .lock()
                .unwrap_or_else(PoisonError::into_inner)
                .clone_from(&folder);
            return Ok(Some(whole));
        }
        name = whole.file_name().unwrap_or_default().to_string_lossy().into_owned();
    }
}

thread_local! {
    /// The save window that is open. GTK does not keep it. Only used on the main thread.
    static OPEN: RefCell<Option<FileChooserNative>> = const { RefCell::new(None) };
}

/// Opens the save window of the desktop, and waits for what the user does with it. It asks by itself before a file is replaced.
fn show(app: &AppHandle, name: String, folder: Option<PathBuf>) -> Result<Option<PathBuf>, String> {
    let (answer, chosen) = mpsc::channel();
    let handle = app.clone();
    let open = move || {
        let window = handle
            .get_webview_window(MAIN)
            .and_then(|window| window.gtk_window().ok());
        let (title, save, cancel) = (Some("Export"), Some("Save"), Some("Cancel"));
        let native = FileChooserNative::new(title, window.as_ref(), FileChooserAction::Save, save, cancel);
        native.set_modal(true);
        native.set_do_overwrite_confirmation(true);
        native.set_current_name(&name);
        if let Some(folder) = folder.or_else(|| glib::user_special_dir(glib::UserDirectory::Pictures)) {
            // One that is gone by now is no reason to stop: then the window starts somewhere else.
            native.set_current_folder(folder);
        }
        native.connect_response(move |native, response| {
            let path = native.filename().filter(|_| response == ResponseType::Accept);
            // Nobody waits any more when Magenta is closing.
            let _ = answer.send(path);
            native.destroy();
            OPEN.take();
        });
        native.show();
        OPEN.set(Some(native));
    };
    app.run_on_main_thread(open).map_err(|e| e.to_string())?;
    // Without an answer it was closed with Magenta.
    Ok(chosen.recv().unwrap_or_default())
}

/// Then Magenta reaches only `~/Magenta` and what the user chooses in the windows of the desktop.
pub fn in_flatpak() -> bool {
    env::var_os("FLATPAK_ID").is_some_and(|id| !id.is_empty())
}

/// Where a file or folder is for the user. In a Flatpak, the save window answers with a path that only Magenta knows.
fn real_place(path: &Path) -> PathBuf {
    const REAL: &str = "xattr::document-portal.host-path";
    gio::File::for_path(path)
        .query_info(REAL, FileQueryInfoFlags::NONE, None::<&Cancellable>)
        .ok()
        .and_then(|info| info.attribute_string(REAL))
        .map_or_else(|| path.to_owned(), |real| unescape(&real))
}

/// GIO writes all but plain letters in such a value as `\xc3`.
fn unescape(value: &str) -> PathBuf {
    let mut parts = value.split("\\x");
    let mut bytes = parts.next().unwrap_or_default().as_bytes().to_vec();
    for part in parts {
        let code = part.get(..2).and_then(|code| u8::from_str_radix(code, 16).ok());
        match code {
            Some(byte) => {
                bytes.push(byte);
                bytes.extend(&part.as_bytes()[2..]);
            }
            None => {
                bytes.extend(b"\\x");
                bytes.extend(part.as_bytes());
            }
        }
    }
    OsString::from_vec(bytes).into()
}

/// The name of a layer as that of a file.
fn file_name(name: &str) -> String {
    let plain = |c: char| {
        if c.is_control() || r#"/\:*?"<>|"#.contains(c) {
            '-'
        } else {
            c
        }
    };
    let name: String = name.chars().map(plain).collect();
    // With a dot in front it would be hidden.
    let name = name.trim().trim_start_matches('.');
    let end = name
        .char_indices()
        .map(|(at, c)| at + c.len_utf8())
        .take_while(|end| *end <= MAX_NAME)
        .last();
    let name = name[..end.unwrap_or(0)].trim_end();
    if name.is_empty() { "Design" } else { name }.to_owned()
}

fn with_ending(path: &Path, format: Format) -> PathBuf {
    let ending = path.extension().and_then(|ending| ending.to_str()).unwrap_or_default();
    if format.endings().iter().any(|right| right.eq_ignore_ascii_case(ending)) {
        return path.to_owned();
    }
    // Added, because a dot can also be in the middle of a name.
    let mut whole = path.as_os_str().to_owned();
    whole.push(".");
    whole.push(format.endings()[0]);
    whole.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_is_called_as_its_layer_as_far_as_a_file_can_be() {
        for (name, wanted) in [
            ("Home page", "Home page"),
            ("Sign in / Sign up", "Sign in - Sign up"),
            ("../../secret", "-..-secret"),
            ("  ", "Design"),
            ("Café ☕", "Café ☕"),
        ] {
            assert_eq!(file_name(name), wanted);
        }
        let long = file_name(&"é".repeat(300));
        assert_eq!(long, "é".repeat(MAX_NAME / 2));
    }

    #[test]
    fn the_real_place_can_have_any_letters() {
        for (value, wanted) in [
            ("/home/me/Pictures/Page.png", "/home/me/Pictures/Page.png"),
            (r"/home/me/Caf\xc3\xa9 1.png", "/home/me/Café 1.png"),
            (r"/a\x5cx41", r"/a\x41"),
            (r"\xc3\xa9", "é"),
        ] {
            assert_eq!(unescape(value), Path::new(wanted), "{value}");
        }
        assert_eq!(real_place(Path::new("/nowhere/a.png")), Path::new("/nowhere/a.png"));
    }

    #[test]
    fn a_name_without_the_right_ending_gets_it() {
        let of = |name: &str, format| with_ending(Path::new(name), format).display().to_string();
        assert_eq!(of("/a/Page.png", Format::Png), "/a/Page.png");
        assert_eq!(of("/a/Page.JPEG", Format::Jpeg), "/a/Page.JPEG");
        assert_eq!(of("/a/Page", Format::Jpeg), "/a/Page.jpg");
        assert_eq!(of("/a/v1.2", Format::Png), "/a/v1.2.png");
        assert_eq!(of("/a/Logo", Format::Svg), "/a/Logo.svg");
        assert_eq!(of("/a/Page.png", Format::Jpeg), "/a/Page.png.jpg");
    }
}
