//! The desktop app: one window, and the commands it can call.

mod commands;
mod state;

use state::State;
use std::{env, mem, path::PathBuf, sync::Mutex};
use tauri::{App, Manager, RunEvent};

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
            let folder = designs_folder(app)?;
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

/// `~/Magenta`, or the folder in `MAGENTA_DIR`, for trying things out without touching real designs.
fn designs_folder(app: &App) -> tauri::Result<PathBuf> {
    match env::var_os("MAGENTA_DIR") {
        Some(folder) if !folder.is_empty() => Ok(PathBuf::from(folder)),
        _ => Ok(app.path().home_dir()?.join("Magenta")),
    }
}
