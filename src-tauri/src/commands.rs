//! What the window can ask for. All of it runs off the main thread, so saving never freezes the window.

use crate::{
    Closing, MAIN,
    look::Look,
    pictures,
    state::{Current, State},
    watch,
};
use magenta_store::{DesignInfo, Pictures};
use serde_json::Value;
use std::{
    panic::{self, AssertUnwindSafe},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{
    AppHandle, Emitter, Manager, State as Managed, async_runtime,
    ipc::{InvokeBody, Request},
};
use webkit2gtk::gio::{self, Cancellable, prelude::FileExt};

/// Tells the window to ask for the design again. Carries no data: Tauri's events are for small messages.
const CHANGED: &str = "design-changed";

/// How long the list waits until its folder is watched. The main thread does that at once, unless it is busy.
const WATCHED_WITHIN: Duration = Duration::from_secs(1);

type Shared<'a> = Managed<'a, Mutex<State>>;

/// Runs something on the state, and always gives an answer. The window sends its next action only after one,
/// and Tauri sends nothing back when a command panics.
///
/// After a panic the lock stays unusable, so everything later is refused too. Every saved change is on disk by then.
pub(crate) fn with<T>(state: &Mutex<State>, run: impl FnOnce(&mut State) -> Result<T, String>) -> Result<T, String> {
    let answer = panic::catch_unwind(AssertUnwindSafe(|| state.lock().ok().map(|mut state| run(&mut state))));
    answer.ok().flatten().unwrap_or_else(|| {
        Err("Something went wrong in Magenta. Close it and start it again; your work is saved.".to_owned())
    })
}

/// Runs an action. If it changed anything, tells the window and updates the title.
pub(crate) fn change<T>(
    app: &AppHandle,
    state: &Mutex<State>,
    run: impl FnOnce(&mut State) -> Result<T, String>,
) -> Result<T, String> {
    let (answer, changed) = with(state, |state| {
        let (before, was_showing) = (state.revision(), state.is_showing());
        let answer = run(state)?;
        if state.is_showing() && !was_showing {
            watch::stop(app);
        }
        Ok((answer, (state.revision() != before).then(|| state.title())))
    })?;
    let Some(title) = changed else {
        return Ok(answer);
    };
    app.emit(CHANGED, ()).map_err(|e| e.to_string())?;
    if let Some(window) = app.get_webview_window(MAIN) {
        // The change is saved and shown. An old title is not worth an error.
        let _ = window.set_title(&title);
    }
    Ok(answer)
}

/// The list of designs. From then on, the window hears when it changes, until a design is open. With `follow`, the window
/// asks because it heard so, and gets nothing when the folder is gone. Otherwise a new one is made.
#[tauri::command(async)]
pub fn designs(app: AppHandle, state: Shared<'_>, follow: bool) -> Result<Option<Vec<DesignInfo>>, String> {
    // Started while nothing else can open a design, or it could go on after that.
    let watching = with(&state, |state| {
        if !follow {
            state.hold()?;
        }
        Ok(state.watched().map(|folder| watch::start(&app, folder)))
    })?;
    // Before the list is read, so that no change falls in between.
    if let Some(started) = watching {
        let _ = started.recv_timeout(WATCHED_WITHIN);
    }
    with(&state, |state| {
        if follow {
            state.followed()
        } else {
            state.designs().map(Some)
        }
    })
}

#[tauri::command(async)]
pub fn create_design(app: AppHandle, state: Shared<'_>, name: String) -> Result<(), String> {
    change(&app, &state, |state| state.create(&name))
}

#[tauri::command(async)]
pub fn open_design(app: AppHandle, state: Shared<'_>, name: String) -> Result<(), String> {
    change(&app, &state, |state| state.open(&name))
}

#[tauri::command(async)]
pub fn rename_design(state: Shared<'_>, name: String, to: String) -> Result<(), String> {
    with(&state, |state| state.rename(&name, &to))
}

#[tauri::command(async)]
pub fn duplicate_design(state: Shared<'_>, name: String) -> Result<(), String> {
    with(&state, |state| state.duplicate(&name))
}

#[tauri::command(async)]
pub fn delete_design(state: Shared<'_>, name: String) -> Result<(), String> {
    with(&state, |state| state.delete(&name, to_the_trash))
}

/// The trash of the desktop, where the user can also put it back.
fn to_the_trash(file: &Path) -> Result<(), String> {
    let moved = gio::File::for_path(file).trash(None::<&Cancellable>);
    moved.map_err(|error| error.message().to_owned())
}

/// Draws the small picture of a design in the list again. False if there is nothing to draw.
///
/// On a thread of its own, because it waits for the commands of the hidden window. The threads for commands are as many
/// as the computer has processors, so with one of them it would wait for itself.
#[tauri::command]
pub async fn draw_preview(app: AppHandle, name: String) -> Result<bool, String> {
    let draw = move || {
        let state = app.state::<Mutex<State>>();
        let Some(design) = with(&state, |state| state.draw(&name))? else {
            return Ok(false);
        };
        // The user can go on meanwhile.
        let png = app.state::<Look>().card(&app, design.doc.clone())?;
        with(&state, |state| state.drawn(&design, &png))?;
        Ok(true)
    };
    async_runtime::spawn_blocking(draw).await.map_err(|e| e.to_string())?
}

#[tauri::command(async)]
pub fn close_design(app: AppHandle, state: Shared<'_>) -> Result<(), String> {
    change(&app, &state, |state| {
        state.close();
        Ok(())
    })
}

#[tauri::command(async)]
pub fn current(state: Shared<'_>) -> Result<Current, String> {
    with(&state, |state| Ok(state.current()))
}

/// Shows another page of the open design. Not saved: a design opens on its first page.
#[tauri::command(async)]
pub fn show_page(app: AppHandle, state: Shared<'_>, id: String) -> Result<(), String> {
    change(&app, &state, |state| state.show_page(&id))
}

#[tauri::command(async)]
pub fn edit(app: AppHandle, state: Shared<'_>, ops: Value) -> Result<u64, String> {
    change(&app, &state, |state| state.edit_by_hand(ops))
}

#[tauri::command(async)]
pub fn undo(app: AppHandle, state: Shared<'_>) -> Result<(), String> {
    change(&app, &state, State::undo)
}

#[tauri::command(async)]
pub fn redo(app: AppHandle, state: Shared<'_>) -> Result<(), String> {
    change(&app, &state, State::redo)
}

/// Keeps a photo that was dropped on the window. A large one takes half a second, and edits go on meanwhile.
#[tauri::command(async)]
pub fn keep_picture(pictures: Managed<'_, Arc<Pictures>>, path: PathBuf) -> Result<String, String> {
    pictures::keep_file(&pictures, &path)
}

/// Keeps a photo from the clipboard, which comes as it is and not as JSON.
#[tauri::command(async)]
pub fn keep_pasted(pictures: Managed<'_, Arc<Pictures>>, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Send the picture itself.".to_owned());
    };
    pictures
        .keep("image", bytes, pictures::shrink)
        .map_err(|e| e.to_string())
}

/// The window has saved what was being typed, so now it can go.
#[tauri::command(async)]
pub fn leave(app: AppHandle) -> Result<(), String> {
    app.get_webview_window(MAIN)
        .map_or(Ok(()), |window| window.destroy().map_err(|e| e.to_string()))
}

/// Something could not be saved, so the window stays open to say so.
#[tauri::command(async)]
pub fn stay(closing: Managed<'_, Closing>) {
    closing.call_off();
}

#[tauri::command(async)]
pub fn select(state: Shared<'_>, ids: Vec<String>) -> Result<(), String> {
    with(&state, |state| {
        state.select(ids);
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The window sends the next action only after an answer to the last one.
    #[test]
    fn a_panic_is_answered_with_an_error_and_so_is_everything_after_it() {
        let state = Mutex::new(State::new(PathBuf::new()));
        let answers: [Result<(), String>; 2] = [
            with(&state, |_| panic!("on purpose, for this test")),
            with(&state, |_| Ok(())),
        ];
        for answer in answers {
            assert!(answer.expect_err("the state may be broken").contains("start it again"));
        }
    }
}
