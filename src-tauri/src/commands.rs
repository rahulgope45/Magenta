//! What the window can ask for. All of it runs off the main thread, so saving never freezes the window.

use crate::state::{Current, State};
use magenta_store::DesignInfo;
use serde_json::Value;
use std::sync::{Mutex, MutexGuard};
use tauri::{AppHandle, Emitter, Manager, State as Managed};

/// Tells the window to ask for the design again. Carries no data: Tauri's events are for small messages.
const CHANGED: &str = "design-changed";

type Shared<'a> = Managed<'a, Mutex<State>>;

fn lock<'a>(state: &'a Shared<'_>) -> MutexGuard<'a, State> {
    state.lock().expect("no command panics while it holds the state")
}

/// Runs a change, then updates the title and tells the window.
fn change(
    app: &AppHandle,
    state: &Shared<'_>,
    run: impl FnOnce(&mut State) -> Result<(), String>,
) -> Result<(), String> {
    let title = {
        let mut state = lock(state);
        run(&mut state)?;
        state.title()
    };
    if let Some(window) = app.get_webview_window("main") {
        window.set_title(&title).map_err(|e| e.to_string())?;
    }
    app.emit(CHANGED, ()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn designs(state: Shared<'_>) -> Result<Vec<DesignInfo>, String> {
    lock(&state).designs()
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
pub fn current(state: Shared<'_>) -> Current {
    lock(&state).current()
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
