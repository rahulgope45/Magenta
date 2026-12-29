//! Lets coding agents in, through the private socket. Their calls run as the window's own commands do.

use crate::{commands, look::Look, pictures, state::State};
use magenta_agent::{Answer, Listening, Request, listen, socket_path};
use magenta_store::Pictures;
use std::{
    io,
    path::Path,
    sync::{Arc, Mutex, PoisonError},
};
use tauri::{AppHandle, Manager};

/// Listens while this copy of Magenta holds the designs folder.
#[derive(Default)]
pub struct Agents(Mutex<Option<Listening>>);

impl Agents {
    /// Without agents, everything else still works, so a failure is only logged.
    pub fn start(&self, app: &AppHandle, folder: &Path) {
        self.stop();
        let handle = app.clone();
        let answer = move |request| {
            let state = handle.state::<Mutex<State>>();
            match request {
                Request::Look { design, ids } => {
                    // The state is free again before anything is drawn, so the user never waits for a picture.
                    let sight = commands::change(&handle, &state, |state| state.sight(&design, ids))?;
                    handle.state::<Look>().take(&handle, sight)
                }
                Request::Edit { design, mut ops } => {
                    // Before the edit, and without the state: a large photo takes half a second.
                    commands::change(&handle, &state, |state| state.is_open(&design))?;
                    pictures::keep_named(&handle.state::<Arc<Pictures>>(), &mut ops)?;
                    let edit = Request::Edit { design, ops };
                    commands::change(&handle, &state, |state| state.answer(edit)).map(Answer::from)
                }
                request => commands::change(&handle, &state, |state| state.answer(request)).map(Answer::from),
            }
        };
        let listening = socket_path(folder)
            .and_then(|path| listen(&path, answer).map_err(|e: io::Error| format!("{}: {e}", path.display())));
        match listening {
            Ok(listening) => self.set(Some(listening)),
            Err(error) => eprintln!("Agents cannot reach this Magenta. {error}"),
        }
    }

    pub fn stop(&self) {
        self.set(None);
    }

    fn set(&self, listening: Option<Listening>) {
        // A panic cannot leave an Option half changed.
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = listening;
    }
}
