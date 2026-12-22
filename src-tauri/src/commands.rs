//! What the window can ask for. All of it runs off the main thread, so saving never freezes the window.

use crate::state::{Current, State};
use magenta_store::DesignInfo;
use serde_json::Value;
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State as Managed};

/// Tells the window to ask for the design again. Carries no data: Tauri's events are for small messages.
const CHANGED: &str = "design-changed";

type Shared<'a> = Managed<'a, Mutex<State>>;

/// Fails only after a panic in another command. Every saved change is on disk by then.
fn lock(state: &Mutex<State>) -> Result<MutexGuard<'_, State>, String> {
    state
        .lock()
        .map_err(|_| "Something went wrong in Magenta. Close it and start it again; your work is saved.".to_owned())
}

/// Runs an action. If it changed anything, tells the window and updates the title.
fn change(
    app: &AppHandle,
    state: &Mutex<State>,
    run: impl FnOnce(&mut State) -> Result<(), String>,
) -> Result<(), String> {
    let title = {
        let mut state = lock(state)?;
        let before = state.revision();
        run(&mut state)?;
        if state.revision() == before {
            return Ok(());
        }
        state.title()
    };
    app.emit(CHANGED, ()).map_err(|e| e.to_string())?;
    if let Some(window) = app.get_webview_window("main") {
        // The change is saved and shown. An old title is not worth an error.
        let _ = window.set_title(&title);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn designs(state: Shared<'_>) -> Result<Vec<DesignInfo>, String> {
    lock(&state)?.designs()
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
pub fn close_design(app: AppHandle, state: Shared<'_>) -> Result<(), String> {
    change(&app, &state, |state| {
        state.close();
        Ok(())
    })
}

#[tauri::command(async)]
pub fn current(state: Shared<'_>) -> Result<Current, String> {
    Ok(lock(&state)?.current())
}

#[tauri::command(async)]
pub fn edit(app: AppHandle, state: Shared<'_>, ops: Value) -> Result<(), String> {
    change(&app, &state, |state| state.edit(ops))
}

#[tauri::command(async)]
pub fn undo(app: AppHandle, state: Shared<'_>) -> Result<(), String> {
    change(&app, &state, State::undo)
}

#[tauri::command(async)]
pub fn redo(app: AppHandle, state: Shared<'_>) -> Result<(), String> {
    change(&app, &state, State::redo)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{panic, path::PathBuf};

    #[test]
    fn after_a_panic_commands_answer_with_an_error() {
        let state = Mutex::new(State::new(PathBuf::new()));
        let _ = panic::catch_unwind(panic::AssertUnwindSafe(|| {
            let _held = state.lock();
            panic!("on purpose, for this test");
        }));
        assert!(
            lock(&state)
                .err()
                .expect("no answer would freeze the window")
                .contains("start it again")
        );
    }
}
