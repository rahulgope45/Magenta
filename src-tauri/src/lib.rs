//! The desktop app: one window, and the commands it can call.

mod agents;
mod commands;
mod export;
mod look;
mod memory;
mod pictures;
mod state;
mod watch;

use agents::Agents;
use export::LastFolder;
use look::Look;
use magenta_store::Pictures;
use state::State;
use std::{
    mem,
    sync::{
        Arc, Mutex, PoisonError,
        mpsc::{self, Receiver, RecvTimeoutError, Sender},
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

/// Holds something while the window saves what is being typed before it closes. Dropping that calls the closing off.
#[derive(Default)]
struct Closing(Mutex<Option<Sender<()>>>);

impl Closing {
    /// Starts to wait for the window. None if that was already going on.
    fn start(&self) -> Option<Receiver<()>> {
        let mut waiting = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if waiting.is_some() {
            return None;
        }
        let (sender, called_off) = mpsc::channel();
        *waiting = Some(sender);
        Some(called_off)
    }

    /// The window stays open, and is asked again the next time the user closes it.
    fn call_off(&self) {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take();
    }
}

/// Opens the window and runs until it is closed.
///
/// # Panics
/// When the system cannot open a window at all.
pub fn run() {
    memory::keep_low();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::designs,
            commands::create_design,
            commands::open_design,
            commands::rename_design,
            commands::duplicate_design,
            commands::delete_design,
            commands::draw_preview,
            commands::close_design,
            commands::current,
            commands::show_page,
            commands::edit,
            commands::undo,
            commands::redo,
            commands::keep_picture,
            commands::keep_pasted,
            commands::leave,
            commands::stay,
            commands::select,
            export::export_design,
            look::look_design,
            look::look_measured,
            look::look_behind,
            look::look_words,
            look::look_ready,
            look::look_vector,
            look::look_over_white,
            look::look_photo,
            look::look_failed,
        ])
        .register_asynchronous_uri_scheme_protocol("picture", |context, request, responder| {
            let pictures = context.app_handle().state::<Arc<Pictures>>();
            pictures::answer(Arc::clone(&pictures), &request, responder);
        })
        .register_asynchronous_uri_scheme_protocol("preview", |context, request, responder| {
            pictures::answer_preview(context.app_handle().clone(), &request, responder);
        })
        .setup(|app| {
            let folder = magenta_store::designs_folder()?;
            app.manage(Arc::new(Pictures::new(&folder)));
            app.manage(Agents::default());
            app.manage(Look::default());
            app.manage(LastFolder::default());
            app.manage(Closing::default());
            let mut state = State::new(folder);
            let handle = app.handle().clone();
            state.when_held(move |folder| {
                handle.state::<Agents>().start(&handle, folder);
                // It can be another folder than the one watched before, at the same place.
                watch::stop(&handle);
            });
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

/// Lets the window save what is being typed before it closes. Says no if it has not answered yet, and then it closes at once.
fn asked_to_save(window: &Window) -> bool {
    let Some(called_off) = window.state::<Closing>().start() else {
        return false;
    };
    if window.emit(CLOSING, ()).is_err() {
        return false;
    }
    let window = window.clone();
    thread::spawn(move || {
        if called_off.recv_timeout(CLOSE_WITHIN) == Err(RecvTimeoutError::Timeout) {
            // Fails if the window is already gone, as it should be.
            let _ = window.destroy();
        }
    });
    true
}

/// Waits for a change that is being saved, because the process ends right after this.
/// The window is already gone, so nobody waits for it.
fn finish_saving(state: &Mutex<State>) {
    // Never given back, so that no other change starts and is cut off halfway.
    mem::forget(state.lock());
}

/// Keeps two kinds of tests apart. `gdk-pixbuf` can start a program of its own to read a picture, and until that runs it
/// has a copy of every open file, also of the lock on a designs folder.
#[cfg(test)]
mod turns {
    use std::sync::{PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};

    static TURNS: RwLock<()> = RwLock::new(());

    pub(crate) type Holds = RwLockReadGuard<'static, ()>;

    pub(crate) fn holds_a_lock() -> Holds {
        TURNS.read().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn starts_programs() -> RwLockWriteGuard<'static, ()> {
        TURNS.write().unwrap_or_else(PoisonError::into_inner)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_that_stays_open_is_asked_again_the_next_time() {
        let closing = Closing::default();
        let called_off = closing.start().expect("asks the window");
        assert!(closing.start().is_none(), "no answer yet, so it closes at once");
        closing.call_off();
        assert_eq!(called_off.try_recv(), Err(mpsc::TryRecvError::Disconnected));
        assert!(closing.start().is_some());
    }
}
