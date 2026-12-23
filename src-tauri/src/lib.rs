//! The desktop app: one window, and the commands it can call.

mod agents;
mod commands;
mod look;
mod state;

use agents::Agents;
use look::Look;
use state::State;
use std::{mem, sync::Mutex};
use tauri::{Manager, RunEvent, WindowEvent};

/// The window the user sees, as it is called in `tauri.conf.json`.
const MAIN: &str = "main";

/// Opens the window and runs until it is closed.
///
/// # Panics
/// When the system cannot open a window at all.
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::designs,
            commands::create_design,
            commands::open_design,
            commands::close_design,
            commands::current,
            commands::edit,
            commands::undo,
            commands::redo,
            commands::select,
            look::look_design,
            look::look_measured,
            look::look_ready,
            look::look_failed,
        ])
        .setup(|app| {
            let folder = magenta_store::designs_folder()?;
            app.manage(Agents::default());
            app.manage(Look::default());
            let mut state = State::new(folder);
            let handle = app.handle().clone();
            state.when_held(move |folder| handle.state::<Agents>().start(&handle, folder));
            app.manage(Mutex::new(state));
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event
                && window.label() == MAIN
            {
                // The app ends when its last window is gone, also a hidden one.
                look::close_all(window.app_handle());
            }
        })
        .build(tauri::generate_context!())
        .expect("the system can open a window")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Agents>().stop();
                finish_saving(&app.state::<Mutex<State>>());
            }
        });
}

/// Waits for a change that is being saved, because the process ends right after this.
/// The window is already gone, so nobody waits for it.
fn finish_saving(state: &Mutex<State>) {
    // Never given back, so that no other change starts and is cut off halfway.
    mem::forget(state.lock());
}
