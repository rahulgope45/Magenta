//! The desktop app: one window, and the commands it can call.

mod commands;
mod state;

use state::State;
use std::{mem, sync::Mutex};
use tauri::{Manager, RunEvent};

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
        ])
        .setup(|app| {
            let folder = magenta_store::designs_folder()?;
            app.manage(Mutex::new(State::new(folder)));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the system can open a window")
        .run(|app, event| {
            if let RunEvent::Exit = event {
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
