//! The desktop app: one window, and the commands it can call.

mod agents;
mod commands;
mod look;
mod state;

use agents::Agents;
use look::Look;
use state::State;
use std::{
    mem,
    sync::{
        Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Duration,
};
use tauri::{Emitter, Manager, RunEvent, Window, WindowEvent};

/// The window the user sees, as it is called in `tauri.conf.json`.
const MAIN: &str = "main";

/// Tells the window that the user is closing it.
const CLOSING: &str = "closing";

/// How long the window can take to save what is being typed. A frozen page never answers.
const CLOSE_WITHIN: Duration = Duration::from_secs(1);

/// Whether the user has already asked for the window to close.
#[derive(Default)]
struct Closing(AtomicBool);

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
            commands::leave,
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
            app.manage(Closing::default());
            let mut state = State::new(folder);
            let handle = app.handle().clone();
            state.when_held(move |folder| handle.state::<Agents>().start(&handle, folder));
            app.manage(Mutex::new(state));
            Ok(())
        })
        .on_window_event(|window, event| match event {
            _ if window.label() != MAIN => {}
            WindowEvent::CloseRequested { api, .. } if asked_to_save(window) => api.prevent_close(),
            // The app ends when its last window is gone, also a hidden one.
            WindowEvent::Destroyed => look::close_all(window.app_handle()),
            _ => {}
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

/// Lets the window save what is being typed before it closes. Says no if it was asked before, and then it closes at once.
fn asked_to_save(window: &Window) -> bool {
    if window.state::<Closing>().0.swap(true, Ordering::Relaxed) || window.emit(CLOSING, ()).is_err() {
        return false;
    }
    let window = window.clone();
    thread::spawn(move || {
        thread::sleep(CLOSE_WITHIN);
        // Fails if the window is already gone, as it should be.
        let _ = window.destroy();
    });
    true
}

/// Waits for a change that is being saved, because the process ends right after this.
/// The window is already gone, so nobody waits for it.
fn finish_saving(state: &Mutex<State>) {
    // Never given back, so that no other change starts and is cut off halfway.
    mem::forget(state.lock());
}
