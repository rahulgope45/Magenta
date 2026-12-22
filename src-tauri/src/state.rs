//! What the app holds in memory: the designs folder and the open design. Knows nothing about windows.

use magenta_core::Doc;
use magenta_store::{DesignInfo, DesignName, Folder, Session, StoreError};
use serde::Serialize;
use serde_json::Value;
use std::path::PathBuf;

/// One folder, and at most one open design. Errors are messages for the user.
pub struct State {
    path: PathBuf,
    /// Opened on first use, and tried again after a failure, such as another Magenta holding it.
    folder: Option<Folder>,
    session: Option<Session>,
    /// Goes up with every change, also when a design is opened or closed.
    revision: u64,
}

/// What the window shows.
#[derive(Debug, Serialize)]
pub struct Current {
    /// An answer with a lower revision than one already seen is out of date.
    pub revision: u64,
    pub design: Option<Design>,
}

#[derive(Debug, Serialize)]
pub struct Design {
    pub name: DesignName,
    /// A cheap copy: the nodes are shared.
    pub doc: Doc,
}

impl State {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            folder: None,
            session: None,
            revision: 0,
        }
    }

    pub fn designs(&mut self) -> Result<Vec<DesignInfo>, String> {
        self.folder()?.list().map_err(message)
    }

    /// Makes a design and opens it.
    pub fn create(&mut self, name: &str) -> Result<(), String> {
        let name = DesignName::try_from(name.trim().to_owned()).map_err(message)?;
        let session = self.folder()?.create_design(name).map_err(message)?;
        self.show(Some(session));
        Ok(())
    }

    pub fn open(&mut self, name: &str) -> Result<(), String> {
        let name = DesignName::try_from(name.to_owned()).map_err(message)?;
        let session = self.folder()?.open_design(name).map_err(message)?;
        self.show(Some(session));
        Ok(())
    }

    /// Back to the list. Nothing to save: every change already is.
    pub fn close(&mut self) {
        self.show(None);
    }

    fn show(&mut self, session: Option<Session>) {
        self.session = session;
        self.revision += 1;
    }

    /// Goes up with every change, and never down.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    pub fn current(&self) -> Current {
        let design = |session: &Session| Design {
            name: session.name().clone(),
            doc: session.doc().clone(),
        };
        Current {
            revision: self.revision,
            design: self.session.as_ref().map(design),
        }
    }

    pub fn edit(&mut self, ops: Value) -> Result<(), String> {
        self.change(|session| session.edit(ops).map(|()| true))
    }

    pub fn undo(&mut self) -> Result<(), String> {
        self.change(|session| session.undo())
    }

    pub fn redo(&mut self) -> Result<(), String> {
        self.change(|session| session.redo())
    }

    /// `run` returns whether anything changed.
    fn change(&mut self, run: impl FnOnce(&mut Session) -> Result<bool, StoreError>) -> Result<(), String> {
        self.folder()?;
        let session = self.session.as_mut().ok_or("Open a design first.")?;
        let changed = run(session).map_err(message)?;
        self.revision += u64::from(changed);
        Ok(())
    }

    /// The window's title.
    pub fn title(&self) -> String {
        match &self.session {
            Some(session) => format!("{} - Magenta", session.name()),
            None => "Magenta".to_owned(),
        }
    }

    /// Holds the folder, and takes it again if it was moved or deleted while Magenta was open.
    fn folder(&mut self) -> Result<&Folder, String> {
        let folder = match self.folder.take().filter(Folder::is_current) {
            Some(folder) => folder,
            None => Folder::open(self.path.clone()).map_err(message)?,
        };
        Ok(self.folder.insert(folder))
    }
}

fn message(error: StoreError) -> String {
    error.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::{env, fs, process};

    /// The app's state on a folder of its own, removed when the test ends.
    struct Scratch(PathBuf, State);

    impl Scratch {
        fn new(test: &str) -> Self {
            let path = env::temp_dir().join(format!("magenta-test-{}-{test}", process::id()));
            Self(path.clone(), State::new(path))
        }
    }

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn frame() -> serde_json::Value {
        json!([{ "op": "create", "node": { "id": "a", "name": "A", "type": "frame" } }])
    }

    #[test]
    fn starts_with_no_design_open() {
        let mut scratch = Scratch::new("start");
        let state = &mut scratch.1;
        assert!(state.current().design.is_none());
        assert!(state.designs().expect("lists").is_empty());
        for error in [state.edit(frame()), state.undo(), state.redo()] {
            assert_eq!(error, Err("Open a design first.".to_owned()));
        }
    }

    #[test]
    fn current_follows_every_change() {
        let mut scratch = Scratch::new("follow");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let shown = |state: &State| serde_json::to_value(state.current()).expect("serializes");
        assert_eq!(shown(state)["design"]["name"], json!("Brand"));
        assert_eq!(shown(state)["design"]["doc"]["roots"], json!([]));
        assert_eq!(state.title(), "Brand - Magenta");
        state.edit(frame()).expect("edits");
        assert_eq!(shown(state)["design"]["doc"]["roots"], json!(["a"]));
        state.undo().expect("undoes");
        assert_eq!(shown(state)["design"]["doc"]["roots"], json!([]));
        state.redo().expect("redoes");
        assert_eq!(shown(state)["design"]["doc"]["roots"], json!(["a"]));
        state.close();
        assert!(state.current().design.is_none());
        assert_eq!(state.title(), "Magenta");
        assert_eq!(state.designs().expect("lists").len(), 1);
    }

    /// Answers can reach the window out of order. The highest revision is always the latest state.
    #[test]
    fn the_revision_never_goes_back() {
        let mut scratch = Scratch::new("revision");
        let state = &mut scratch.1;
        let mut seen = vec![state.current().revision];
        let mut after = |state: &State| seen.push(state.current().revision);
        state.create("Brand").expect("creates");
        after(state);
        state.edit(frame()).expect("edits");
        after(state);
        state.undo().expect("undoes");
        after(state);
        state.close();
        after(state);
        state.open("Brand").expect("opens again");
        after(state);
        assert!(seen.is_sorted_by(|a, b| a < b), "{seen:?}");
    }

    /// The window fetches the whole design again whenever the revision changes.
    #[test]
    fn nothing_to_undo_or_redo_is_not_a_change() {
        let mut scratch = Scratch::new("nothing");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let before = state.current().revision;
        state.undo().expect("nothing to undo");
        state.redo().expect("nothing to redo");
        assert_eq!(state.current().revision, before);
    }

    #[test]
    fn a_design_that_cannot_open_leaves_the_open_one_alone() {
        let mut scratch = Scratch::new("keep");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        assert!(state.open("Other").expect_err("missing").contains("Other"));
        assert!(state.create("Brand").expect_err("exists").contains("already"));
        assert!(state.create("../x").expect_err("bad name").contains("name"));
        assert_eq!(state.current().design.expect("still open").name.as_str(), "Brand");
    }

    /// Names typed by hand often end in a space.
    #[test]
    fn spaces_around_a_new_name_are_dropped() {
        let mut scratch = Scratch::new("trim");
        scratch.1.create("  Brand page ").expect("creates");
        assert_eq!(scratch.1.current().design.expect("open").name.as_str(), "Brand page");
    }

    #[test]
    fn a_second_magenta_says_so_and_works_once_the_first_is_closed() {
        let mut first = Scratch::new("second");
        first.1.designs().expect("takes the folder");
        let mut second = State::new(first.0.clone());
        for error in [second.designs().map(|_| ()), second.create("A"), second.open("A")] {
            assert!(error.expect_err("in use").contains("already open"));
        }
        first.1 = State::new(first.0.clone());
        assert!(second.designs().is_ok(), "no restart needed");
    }

    /// The open design may be the only copy, as with a deleted file.
    #[test]
    fn work_goes_on_after_the_folder_is_moved_away() {
        let mut scratch = Scratch::new("moved");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let old = scratch.0.with_extension("old");
        fs::rename(&scratch.0, &old).expect("moves the folder");
        let edited = state.edit(frame());
        let listed = state.designs().map(|designs| designs.len());
        fs::remove_dir_all(old).expect("cleans up");
        assert_eq!(edited, Ok(()));
        assert_eq!(listed, Ok(1));
    }

    /// `git clean` can delete the lock file. Without a new lock, two copies would share the folder.
    #[test]
    fn takes_the_lock_again_when_its_file_is_gone() {
        let mut first = Scratch::new("relock");
        first.1.create("Brand").expect("creates");
        fs::remove_file(first.0.join(".lock")).expect("deletes");
        first.1.edit(frame()).expect("edits");
        let mut second = State::new(first.0.clone());
        assert!(second.designs().expect_err("in use").contains("already open"));

        fs::remove_file(first.0.join(".lock")).expect("deletes");
        second.designs().expect("takes the free lock");
        assert!(
            first
                .1
                .undo()
                .expect_err("the second copy has it now")
                .contains("already open")
        );
    }
}
