//! What the app holds in memory: the designs folder and the open design. Knows nothing about windows.

use magenta_agent::Request;
use magenta_core::{Doc, EditError, Id, Outline, Page, Part, count_ops, name_layers};
use magenta_store::{DesignInfo, DesignName, Folder, Session, StoreError};
use serde::Serialize;
use serde_json::Value;
use std::{
    path::{Path, PathBuf},
    time::SystemTime,
};

/// The most characters an agent gets at once. Claude Code writes more than 50,000 to a file, and refuses 25,000 tokens.
const MAX_READ: usize = 40_000;

/// Room in that for the name of the design and the selection.
const MAX_READ_HEAD: usize = 1_000;

/// How much of that the selection can take. A box can select every layer there is.
const MAX_SELECTED: usize = 600;

/// The most operations an agent can send at once: enough for a whole screen, and small enough to answer quickly.
const MAX_OPS: usize = 500;

/// How many characters of an answer give the ids of new layers. That is about a hundred.
const MAX_NEW_IDS: usize = 1_500;

/// The most designs an agent hears of. With names of any length, they fit in one answer.
const MAX_DESIGNS: usize = 150;

/// One folder, and at most one open design. Errors are messages for the user.
pub struct State {
    path: PathBuf,
    /// Opened on first use, and tried again after a failure, such as another Magenta holding it.
    folder: Option<Folder>,
    session: Option<Session>,
    /// The page of it that is shown, once the user chose one. It may be deleted since: see [`page_of`].
    page: Option<Id>,
    /// Goes up with every change, also when a design is opened or closed.
    revision: u64,
    /// The nodes the user selected. They may be deleted since, and can come back with undo.
    selected: Vec<String>,
    when_held: Option<WhenHeld>,
}

type WhenHeld = Box<dyn Fn(&Path) + Send>;

/// What an agent reads.
#[derive(Serialize)]
struct Reading<'a> {
    design: &'a DesignName,
    #[serde(rename = "openPage")]
    open_page: &'a Id,
    /// Only what is on that page.
    selected: Vec<&'a str>,
    /// How many more are selected.
    #[serde(rename = "selectedNotShown", skip_serializing_if = "is_zero")]
    not_shown: usize,
    #[serde(flatten)]
    outline: Outline<'a>,
}

/// What an agent reads when no design is open.
#[derive(Serialize)]
struct Choice {
    /// Always null, where a reading has the name of the open one.
    design: (),
    /// The last changed first.
    designs: Vec<DesignName>,
    #[serde(rename = "designsNotShown", skip_serializing_if = "is_zero")]
    not_shown: usize,
}

#[expect(clippy::trivially_copy_pass_by_ref, reason = "serde asks for a reference")]
fn is_zero(count: &usize) -> bool {
    *count == 0
}

/// What an agent wants to see: a copy, so that the user can go on while it is drawn.
#[derive(Debug)]
pub struct Sight {
    pub design: DesignName,
    /// With only the page that is seen.
    pub doc: Doc,
    /// Only these nodes and what is in them, or everything when there are none.
    pub ids: Vec<String>,
}

/// A design whose small picture is out of date.
#[derive(Debug)]
pub struct Undrawn {
    name: DesignName,
    /// With only the page that is drawn.
    pub doc: Doc,
    /// When it last changed before it was read.
    modified: SystemTime,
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
    /// The page that is shown.
    pub page: Id,
}

impl State {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            folder: None,
            session: None,
            page: None,
            revision: 0,
            selected: Vec::new(),
            when_held: None,
        }
    }

    /// `run` gets the designs folder each time this copy takes hold of it. Until then, another copy may have it.
    pub fn when_held(&mut self, run: impl Fn(&Path) + Send + 'static) {
        self.when_held = Some(Box::new(run));
    }

    /// Takes the designs folder, and makes it if it is not there.
    pub fn hold(&mut self) -> Result<(), String> {
        self.folder().map(|_| ())
    }

    /// The folder to watch while the list is shown. None when a design is open, or when it is not there now.
    pub fn watched(&self) -> Option<PathBuf> {
        (self.held().is_some() && !self.is_showing()).then(|| self.path.clone())
    }

    /// The designs, after something changed in the folder. None when it was moved or deleted: a new one would be in the
    /// way of whoever is doing that.
    pub fn followed(&self) -> Result<Option<Vec<DesignInfo>>, String> {
        self.held().map(|folder| folder.list().map_err(message)).transpose()
    }

    /// The folder, if it is still there. For what goes on in the background, which must not make a new one.
    fn held(&self) -> Option<&Folder> {
        self.folder.as_ref().filter(|folder| folder.is_current())
    }

    /// Whether a design is open.
    pub fn is_showing(&self) -> bool {
        self.session.is_some()
    }

    pub fn designs(&mut self) -> Result<Vec<DesignInfo>, String> {
        self.folder()?.list().map_err(message)
    }

    /// Makes a design and opens it.
    pub fn create(&mut self, name: &str) -> Result<(), String> {
        self.start(name.trim(), Folder::create_design, message).map(|_| ())
    }

    pub fn open(&mut self, name: &str) -> Result<(), String> {
        self.start(name, Folder::open_design, message).map(|_| ())
    }

    /// Opens what `run` gives, and returns its name. `refusal` words what went wrong.
    fn start(
        &mut self,
        name: &str,
        run: fn(&Folder, DesignName) -> Result<Session, StoreError>,
        refusal: fn(StoreError) -> String,
    ) -> Result<DesignName, String> {
        let name = DesignName::try_from(name.to_owned()).map_err(refusal)?;
        let session = run(self.folder()?, name.clone()).map_err(refusal)?;
        self.show(Some(session));
        Ok(name)
    }

    /// Opens a design for an agent, or makes one. Only when none is open: see [`Self::answer`].
    fn start_for_an_agent(&mut self, design: &str, create: bool) -> Result<String, String> {
        if create {
            let name = self.start(design.trim(), Folder::create_design, message_for_an_agent)?;
            Ok(format!("Created \"{name}\" and opened it. It is empty."))
        } else {
            let name = self.start(design, Folder::open_design, message_for_an_agent)?;
            Ok(format!("Opened \"{name}\". Read it before you change it."))
        }
    }

    /// The names of the designs, for an agent to choose from.
    fn choice(&mut self) -> Result<String, String> {
        let mut designs: Vec<_> = self.designs()?.into_iter().map(|design| design.name).collect();
        let count = designs.len();
        designs.truncate(MAX_DESIGNS);
        let choice = Choice {
            design: (),
            not_shown: count - designs.len(),
            designs,
        };
        serde_json::to_string(&choice).map_err(|e| e.to_string())
    }

    pub fn rename(&mut self, name: &str, to: &str) -> Result<(), String> {
        let to = DesignName::try_from(to.trim().to_owned()).map_err(message)?;
        let name = self.closed(name)?;
        self.folder()?.rename_design(&name, &to).map_err(message)
    }

    pub fn duplicate(&mut self, name: &str) -> Result<(), String> {
        let name = DesignName::try_from(name.to_owned()).map_err(message)?;
        self.folder()?.duplicate_design(&name).map(|_| ()).map_err(message)
    }

    /// `trash` moves a file to where the user can still get it back.
    pub fn delete(&mut self, name: &str, trash: impl FnOnce(&Path) -> Result<(), String>) -> Result<(), String> {
        let name = self.closed(name)?;
        self.folder()?.delete_design(&name, trash).map_err(message)
    }

    /// Refuses the open design, because the next change would bring its file back.
    fn closed(&self, name: &str) -> Result<DesignName, String> {
        if self.session.as_ref().is_some_and(|open| open.name().as_str() == name) {
            return Err(format!("\"{name}\" is open. Go back to the list first."));
        }
        DesignName::try_from(name.to_owned()).map_err(message)
    }

    /// Reads a design for its small picture, without opening it. None if it is empty or damaged: opening it says more.
    pub fn draw(&self, name: &str) -> Result<Option<Undrawn>, String> {
        let name = DesignName::try_from(name.to_owned()).map_err(message)?;
        let folder = self.held().ok_or(FOLDER_GONE)?;
        let modified = folder.modified(&name).map_err(message)?;
        let doc = match folder.open_design(name.clone()) {
            Ok(session) => Some(session.doc().clone()),
            Err(StoreError::Damaged { .. }) => None,
            Err(error) => return Err(message(error)),
        };
        // An empty page in front would hide that there is something in the design.
        let first = |doc: &Doc| {
            let page = doc.pages().iter().find(|page| !page.is_empty())?;
            Some(doc.only(page.id()))
        };
        let Some(doc) = doc.as_ref().and_then(first) else {
            folder.forget_preview(&name);
            return Ok(None);
        };
        Ok(Some(Undrawn { name, doc, modified }))
    }

    pub fn drawn(&self, design: &Undrawn, png: &[u8]) -> Result<(), String> {
        let folder = self.held().ok_or(FOLDER_GONE)?;
        // Renamed or deleted meanwhile.
        folder.modified(&design.name).map_err(message)?;
        folder.save_preview(&design.name, png, design.modified).map_err(message)
    }

    pub fn preview(&self, name: &str) -> Result<Vec<u8>, String> {
        let name = DesignName::try_from(name.to_owned()).map_err(message)?;
        self.held().ok_or(FOLDER_GONE)?.preview(&name).map_err(message)
    }

    /// Back to the list. Nothing to save: every change already is.
    pub fn close(&mut self) {
        self.show(None);
    }

    fn show(&mut self, session: Option<Session>) {
        self.session = session;
        self.page = None;
        self.selected.clear();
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
            page: page_of(session.doc(), self.page.as_ref()).id().clone(),
        };
        Current {
            revision: self.revision,
            design: self.session.as_ref().map(design),
        }
    }

    /// Shows another page. New layers go there from now on, also those of an agent that does not name one.
    pub fn show_page(&mut self, id: &str) -> Result<(), String> {
        let doc = self.session.as_ref().ok_or(NONE_OPEN)?.doc();
        let page = doc.page(id).ok_or_else(|| format!("No page \"{id}\""))?.id().clone();
        if page != *page_of(doc, self.page.as_ref()).id() {
            self.page = Some(page);
            self.revision += 1;
        }
        Ok(())
    }

    pub fn edit(&mut self, ops: Value) -> Result<(), String> {
        self.change(|session, page| session.edit_on(page, ops), message)
    }

    /// An edit from the window. The answer is the revision that has it, which is the current one if nothing changed.
    /// A refusal is worded for a person.
    pub fn edit_by_hand(&mut self, ops: Value) -> Result<u64, String> {
        self.change(|session, page| session.edit_on(page, ops), message_for_a_person)?;
        Ok(self.revision)
    }

    pub fn undo(&mut self) -> Result<(), String> {
        self.go_back(Session::undo)
    }

    pub fn redo(&mut self) -> Result<(), String> {
        self.go_back(Session::redo)
    }

    /// Undoes or redoes a change, and opens the page that it was on, so that the user sees what happened.
    fn go_back(&mut self, run: fn(&mut Session) -> Result<bool, StoreError>) -> Result<(), String> {
        let before = self.session.as_ref().map(|session| session.doc().clone());
        self.change(|session, _| run(session), message)?;
        if let (Some(before), Some(session)) = (before, &self.session) {
            let open = page_of(session.doc(), self.page.as_ref()).id();
            if let Some(changed) = session.doc().page_changed(&before, open) {
                self.page = Some(changed.clone());
            }
        }
        Ok(())
    }

    /// Remembers what the user selected, for agents. Not a change: it is not saved or drawn.
    pub fn select(&mut self, ids: Vec<String>) {
        self.selected = if self.session.is_some() { ids } else { Vec::new() };
    }

    /// Says so when the design that an agent means is not the open one.
    pub fn is_open(&self, design: &str) -> Result<(), String> {
        let name = self.session.as_ref().ok_or(NO_DESIGN)?.name();
        if design == name.as_str() {
            Ok(())
        } else {
            Err(another_is_open(design, name))
        }
    }

    /// What an agent looks at. Drawing it takes a window, so that happens elsewhere.
    pub fn sight(&self, design: &str, ids: Vec<String>) -> Result<Sight, String> {
        let session = self.session.as_ref().ok_or(NO_DESIGN)?;
        self.is_open(design)?;
        let (name, doc) = (session.name(), session.doc());
        let of = |id: &String| doc.page_of(id).ok_or_else(|| format!("No node \"{id}\""));
        let page = match ids.first() {
            Some(id) => of(id)?,
            None => page_of(doc, self.page.as_ref()),
        };
        if ids.len() > 1 {
            for id in &ids {
                let own = of(id)?;
                if own.id().as_str() == id {
                    return Err(format!("\"{id}\" is a page. Look at it in a call of its own."));
                }
                if own.id() != page.id() {
                    let (one, other) = (page.name(), own.name());
                    return Err(format!(
                        "Look at one page at a time: \"{}\" is on \"{one}\", and \"{id}\" on \"{other}\".",
                        ids[0]
                    ));
                }
            }
        }
        if page.is_empty() {
            let what = if doc.pages().len() == 1 {
                format!("\"{name}\"")
            } else {
                format!("The page \"{}\"", page.name())
            };
            return Err(format!("{what} is empty, so there is nothing to see."));
        }
        Ok(Sight {
            design: name.clone(),
            doc: doc.only(page.id()),
            // All of the page, when that is what was asked for.
            ids: ids.into_iter().filter(|id| id != page.id().as_str()).collect(),
        })
    }

    /// What the user exports, as it is now, and what to call the file: one node, or the open page.
    pub fn export(&self, id: Option<String>) -> Result<(Sight, String), String> {
        let design = self.session.as_ref().ok_or(NONE_OPEN)?.name().to_string();
        let sight = self.sight(&design, id.into_iter().collect())?;
        let node = sight.ids.first().and_then(|id| sight.doc.name_of(id));
        let all = || match self.session.as_ref().map(|session| session.doc()) {
            Some(doc) if doc.pages().len() > 1 => {
                format!("{design} - {}", page_of(doc, self.page.as_ref()).name())
            }
            _ => design.clone(),
        };
        let name = node.map_or_else(all, str::to_owned);
        Ok((sight, name))
    }

    /// Does what an agent asks, except looking: see [`Self::sight`]. Its changes are the same as the user's.
    pub fn answer(&mut self, request: Request) -> Result<String, String> {
        let Some(session) = &self.session else {
            return match request {
                Request::Open { design, create } => self.start_for_an_agent(&design, create),
                Request::Read(Part::All) => self.choice(),
                _ => Err(NO_DESIGN.to_owned()),
            };
        };
        let name = session.name().clone();
        match request {
            Request::Read(part) => {
                let doc = session.doc();
                let open = page_of(doc, self.page.as_ref()).id();
                let part = match part {
                    Part::All => Part::Node(open.to_string()),
                    part => part,
                };
                let outline = doc.outline(part, MAX_READ - MAX_READ_HEAD);
                let shown = doc.only(open);
                let mut selected: Vec<_> = self
                    .selected
                    .iter()
                    .map(String::as_str)
                    .filter(|id| shown.contains(id))
                    .collect();
                let count = selected.len();
                let mut length = 0;
                let fits = selected.iter().take_while(|id| {
                    length += id.len() + 3;
                    length <= MAX_SELECTED
                });
                let first = fits.count().max(1);
                selected.truncate(first);
                let reading = Reading {
                    design: &name,
                    open_page: open,
                    not_shown: count - selected.len(),
                    selected,
                    outline: outline.map_err(|e| e.to_string())?,
                };
                serde_json::to_string(&reading).map_err(|e| e.to_string())
            }
            Request::Edit { design, .. } | Request::Undo { design } if design != name.as_str() => {
                Err(another_is_open(&design, &name))
            }
            Request::Edit { mut ops, .. } => {
                let count = count_ops(&ops);
                if count > MAX_OPS {
                    return Err(format!(
                        "Send at most {MAX_OPS} operations per batch, counting each new node; got {count}"
                    ));
                }
                let made = new_ids(&name_layers(session.doc(), &mut ops).map_err(|e| e.to_string())?);
                self.edit(ops)?;
                let doc = self.session.as_ref().ok_or(NO_DESIGN)?.doc();
                let count = doc.node_count();
                let nodes = if count == 1 { "node" } else { "nodes" };
                // The user can open another page while an agent works, and new layers go there.
                let open = match page_of(doc, self.page.as_ref()) {
                    page if doc.pages().len() > 1 => {
                        format!(" The open page is {} ({}).", page.id(), page.name())
                    }
                    _ => String::new(),
                };
                Ok(format!("Saved. \"{name}\" has {count} {nodes}.{open}{made}"))
            }
            Request::Open { design, create: false } if design == name.as_str() => {
                Ok(format!("\"{name}\" is open already."))
            }
            // The user may be working in it, and would lose what can be undone.
            Request::Open { .. } => Err(format!(
                "\"{name}\" is open, and only the user can leave it. Ask them to press \"All designs\" first, or work in \"{name}\"."
            )),
            Request::Look { .. } => Err("Magenta could not draw this: no window".to_owned()),
            Request::Undo { .. } => {
                let before = self.revision;
                // Not `undo`, which would open another page while the user works on this one.
                self.change(|session, _| session.undo(), message)?;
                let undone = self.revision != before;
                Ok(if undone { "Undone." } else { "There is nothing to undo." }.to_owned())
            }
        }
    }

    /// `run` gets the open page too, and returns whether anything changed. `refusal` words what went wrong.
    fn change(
        &mut self,
        run: impl FnOnce(&mut Session, &Id) -> Result<bool, StoreError>,
        refusal: fn(StoreError) -> String,
    ) -> Result<(), String> {
        self.folder()?;
        let session = self.session.as_mut().ok_or(NONE_OPEN)?;
        let open = page_of(session.doc(), self.page.as_ref()).id().clone();
        let place = session.doc().pages().iter().position(|page| *page.id() == open);
        let changed = run(session, &open).map_err(refusal)?;
        self.revision += u64::from(changed);
        // When the open page is gone, the one before it is shown.
        let pages = session.doc().pages();
        self.page = if pages.iter().any(|page| *page.id() == open) {
            Some(open)
        } else {
            let before = place.unwrap_or(0).saturating_sub(1);
            pages.get(before).map(|page| page.id().clone())
        };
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
            None => {
                let folder = Folder::open(self.path.clone()).map_err(message)?;
                if let Some(run) = &self.when_held {
                    run(&self.path);
                }
                folder
            }
        };
        Ok(self.folder.insert(folder))
    }
}

/// The page that is shown: the one the user chose, or the first.
fn page_of<'doc>(doc: &'doc Doc, chosen: Option<&Id>) -> &'doc Page {
    let chosen = chosen.and_then(|id| doc.page(id.as_str()));
    chosen
        .or_else(|| doc.pages().first())
        .expect("a design has at least one page")
}

/// For an agent.
const NO_DESIGN: &str = "No design is open in Magenta. Open or create one with open_design.";

/// For a person.
const NONE_OPEN: &str = "Open a design first.";
const FOLDER_GONE: &str = "The designs folder was moved or deleted.";

/// The user can open another design while an agent works.
fn another_is_open(design: &str, name: &DesignName) -> String {
    format!("\"{design}\" is not open; \"{name}\" is. Read it first.")
}

fn message(error: StoreError) -> String {
    error.to_string()
}

/// Says which ids the app made, in the order of the layers, as far as there is room.
fn new_ids(ids: &[Id]) -> String {
    let mut length = 0;
    let fits = ids.iter().take_while(|id| {
        length += id.as_str().len() + 2;
        length <= MAX_NEW_IDS
    });
    let shown: Vec<_> = fits.map(Id::as_str).collect();
    let more = match ids.len() - shown.len() {
        0 => String::new(),
        more => format!(" and {more} more, which read_design gives"),
    };
    if ids.is_empty() {
        String::new()
    } else {
        format!(" New ids, in the order of the nodes: {}{more}.", shown.join(", "))
    }
}

/// With what to do about a name that is wrong.
fn message_for_an_agent(error: StoreError) -> String {
    match error {
        StoreError::NotFound(_) => {
            format!("{error} read_design lists the names, and open_design with create makes a new one.")
        }
        StoreError::Exists(_) => format!("{error} Open it without create, or choose another name."),
        error => message(error),
    }
}

/// Without the number of the operation: a person made one change, and never saw a list.
fn message_for_a_person(error: StoreError) -> String {
    match error {
        StoreError::Edit(EditError::Operation { message, .. }) => message,
        error => message(error),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::turns;
    use magenta_store::Preview;
    use serde_json::json;
    use std::{
        env, fs, process,
        sync::{
            Arc,
            atomic::{AtomicUsize, Ordering},
        },
    };

    /// The app's state on a folder of its own, removed when the test ends.
    struct Scratch(
        PathBuf,
        State,
        #[expect(dead_code, reason = "held until the test ends")] turns::Holds,
    );

    impl Scratch {
        fn new(test: &str) -> Self {
            let path = env::temp_dir().join(format!("magenta-test-{}-{test}", process::id()));
            Self(path.clone(), State::new(path), turns::holds_a_lock())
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

    /// Saving the open design would bring back a file that was renamed or deleted under it.
    #[test]
    fn the_open_design_is_not_renamed_or_deleted() {
        let mut scratch = Scratch::new("open-one");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        for refused in [
            state.rename("Brand", "New"),
            state.delete("Brand", |_| panic!("not to the trash")),
        ] {
            assert!(refused.expect_err("is open").contains("open"));
        }
        state.close();
        state
            .rename("Brand", " New ")
            .expect("renames, without the spaces around it");
        state.duplicate("New").expect("copies");
        state
            .delete("New", |path| fs::remove_file(path).map_err(|e| e.to_string()))
            .expect("deletes");
        let left: Vec<_> = state
            .designs()
            .expect("lists")
            .into_iter()
            .map(|d| d.name.to_string())
            .collect();
        assert_eq!(left, ["New copy"]);
        assert!(state.rename("New copy", "a/b").expect_err("is refused").contains('/'));
    }

    /// A design that is open is watched when it is saved, and the list is not shown.
    #[test]
    fn the_folder_is_only_watched_when_no_design_is_open() {
        let mut scratch = Scratch::new("watched");
        assert_eq!(scratch.1.watched(), None, "not held yet");
        scratch.1.hold().expect("takes it");
        assert_eq!(scratch.1.watched(), Some(scratch.0.clone()));
        scratch.1.create("Brand").expect("creates");
        assert_eq!(scratch.1.watched(), None);
        scratch.1.close();
        assert_eq!(scratch.1.watched(), Some(scratch.0.clone()));
    }

    /// The user can be moving it, or putting a link in its place. A new one would be in the way.
    #[test]
    fn following_the_folder_never_makes_it_again() {
        let mut scratch = Scratch::new("follows");
        let state = &mut scratch.1;
        assert_eq!(state.followed(), Ok(None), "not held yet");
        state.create("Brand").expect("creates");
        state.close();
        let names = |list: Vec<DesignInfo>| list.into_iter().map(|one| one.name.to_string()).collect::<Vec<_>>();
        assert_eq!(
            state.followed().expect("lists").map(names),
            Some(vec!["Brand".to_owned()])
        );

        // Halfway through deleting it, the lock can be gone and the folder not.
        fs::remove_file(scratch.0.join(".lock")).expect("deletes");
        assert_eq!((state.followed(), state.watched()), (Ok(None), None));
        assert!(!scratch.0.join(".lock").exists());
        fs::remove_dir_all(&scratch.0).expect("deletes");
        assert_eq!(state.followed(), Ok(None));
        assert!(!scratch.0.exists());
        assert_eq!(state.designs().expect("makes a new one").len(), 0);
    }

    /// Pictures are drawn one after another, so the user can move the folder before the last one.
    #[test]
    fn drawing_for_the_list_never_makes_the_folder_again() {
        let mut scratch = Scratch::new("drawing-gone");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        state.edit(frame()).expect("edits");
        state.close();
        let undrawn = state.draw("Brand").expect("reads").expect("has something in it");
        fs::remove_dir_all(&scratch.0).expect("deletes");
        assert!(state.draw("Brand").is_err());
        assert!(state.drawn(&undrawn, b"png").is_err());
        assert!(state.preview("Brand").is_err());
        assert!(!scratch.0.exists());
    }

    #[test]
    fn a_design_is_drawn_for_the_list_without_opening_it() {
        let mut scratch = Scratch::new("drawn");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        state.edit(frame()).expect("edits");
        state.close();
        let revision = state.revision();
        let undrawn = state.draw("Brand").expect("reads").expect("has something in it");
        assert_eq!(undrawn.doc.node_count(), 1);
        state.drawn(&undrawn, b"png").expect("saves");
        assert_eq!(state.preview("Brand"), Ok(b"png".to_vec()));
        assert_eq!(state.designs().expect("lists")[0].preview, Preview::New);
        assert_eq!(state.revision(), revision, "nothing changed in a design");

        state.open("Brand").expect("opens");
        state.undo().expect("nothing to undo");
        state.edit(json!([{ "op": "delete", "id": "a" }])).expect("edits");
        assert!(state.draw("Brand").expect("reads").is_none(), "empty");
        assert!(state.preview("Brand").is_err(), "and its old picture is gone");

        state.drawn(&undrawn, b"png").expect("saves");
        fs::write(scratch.0.join("Brand.json"), "{ nope").expect("damages it");
        let state = &mut scratch.1;
        assert!(state.draw("Brand").expect("reads").is_none(), "damaged");
        assert!(state.preview("Brand").is_err());
    }

    #[test]
    fn an_edit_by_hand_says_which_revision_has_it() {
        let mut scratch = Scratch::new("by-hand");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let before = state.revision();
        let saved = state.edit_by_hand(frame()).expect("edits");
        assert_eq!((saved, state.revision()), (before + 1, before + 1));
    }

    /// The window keeps its preview until this revision is shown, so it must be one that comes.
    #[test]
    fn an_edit_by_hand_that_changes_nothing_is_already_shown() {
        let mut scratch = Scratch::new("same");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        state.edit(frame()).expect("edits");
        let before = state.revision();
        let cleared = json!([{ "op": "update", "id": "a", "props": { "opacity": null } }]);
        assert_eq!(state.edit_by_hand(cleared), Ok(before));
        assert_eq!(state.revision(), before);
        state.undo().expect("undoes");
        assert_eq!(state.current().design.expect("open").doc.node_count(), 0, "one step");
    }

    /// A person made one change and never saw a list of operations.
    #[test]
    fn a_refused_edit_by_hand_does_not_speak_of_operations() {
        let mut scratch = Scratch::new("refused");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        state.edit(frame()).expect("edits");
        let color = |color: &str| json!([{ "op": "update", "id": "a", "props": { "fill": color } }]);
        let refused = |answer: Result<u64, String>| answer.expect_err("is refused");
        let red = refused(state.edit_by_hand(color("red")));
        assert!(red.starts_with("fill: \"red\" is not a color; use #RRGGBB"), "{red}");
        let missing = refused(state.edit_by_hand(color("$nope")));
        assert!(missing.contains("missing token $nope"), "{missing}");
        let design = "Brand".to_owned();
        let agent = state.answer(Request::Edit {
            design,
            ops: color("red"),
        });
        assert!(agent.expect_err("is refused").starts_with("Operation 0 (update): fill"));
    }

    #[test]
    fn current_follows_every_change() {
        let mut scratch = Scratch::new("follow");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let shown = |state: &State| serde_json::to_value(state.current()).expect("serializes");
        assert_eq!(shown(state)["design"]["name"], json!("Brand"));
        assert_eq!(shown(state)["design"]["doc"]["pages"][0]["roots"], json!([]));
        assert_eq!(state.title(), "Brand - Magenta");
        state.edit(frame()).expect("edits");
        assert_eq!(shown(state)["design"]["doc"]["pages"][0]["roots"], json!(["a"]));
        state.undo().expect("undoes");
        assert_eq!(shown(state)["design"]["doc"]["pages"][0]["roots"], json!([]));
        state.redo().expect("redoes");
        assert_eq!(shown(state)["design"]["doc"]["pages"][0]["roots"], json!(["a"]));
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

    fn read(id: Option<&str>) -> Request {
        Request::Read(id.map_or(Part::All, |id| Part::Node(id.to_owned())))
    }

    fn agent_edit(design: &str, ops: serde_json::Value) -> Request {
        Request::Edit {
            design: design.to_owned(),
            ops,
        }
    }

    fn agent_undo(design: &str) -> Request {
        Request::Undo {
            design: design.to_owned(),
        }
    }

    fn agent_open(design: &str, create: bool) -> Request {
        Request::Open {
            design: design.to_owned(),
            create,
        }
    }

    #[test]
    fn an_agent_hears_when_no_design_is_open() {
        let mut scratch = Scratch::new("agent-none");
        for request in [read(Some("a")), agent_edit("Brand", frame()), agent_undo("Brand")] {
            let error = scratch.1.answer(request).expect_err("nothing is open");
            assert_eq!(
                error,
                "No design is open in Magenta. Open or create one with open_design."
            );
        }
    }

    #[test]
    fn an_agent_reads_which_designs_there_are_when_none_is_open() {
        let mut scratch = Scratch::new("agent-list");
        let state = &mut scratch.1;
        assert_eq!(
            state.answer(read(None)),
            Ok(r#"{"design":null,"designs":[]}"#.to_owned())
        );
        state.create("Brand").expect("creates");
        state.close();
        let before = state.revision();
        assert_eq!(
            state.answer(read(None)),
            Ok(r#"{"design":null,"designs":["Brand"]}"#.to_owned())
        );
        assert_eq!(state.revision(), before, "reading is not a change");

        for n in 0..MAX_DESIGNS {
            fs::write(scratch.0.join(format!("Copy {n}.json")), "{}").expect("writes");
        }
        let text = scratch.1.answer(read(None)).expect("reads");
        let answer: serde_json::Value = serde_json::from_str(&text).expect("JSON");
        assert_eq!(answer["designs"].as_array().map(Vec::len), Some(MAX_DESIGNS));
        assert_eq!(answer["designsNotShown"], 1);
    }

    #[test]
    fn an_agent_creates_and_opens_a_design_from_the_list() {
        let mut scratch = Scratch::new("agent-open");
        let state = &mut scratch.1;
        let before = state.revision();
        assert_eq!(
            state.answer(agent_open(" Brand ", true)),
            Ok("Created \"Brand\" and opened it. It is empty.".to_owned())
        );
        assert!(state.revision() > before, "the window is told");
        state.answer(agent_edit("Brand", frame())).expect("draws in it at once");
        state.close();
        assert_eq!(
            state.answer(agent_open("Brand", false)),
            Ok("Opened \"Brand\". Read it before you change it.".to_owned())
        );
        assert_eq!(state.current().design.expect("is open").doc.node_count(), 1);
    }

    #[test]
    fn an_agent_hears_how_to_name_a_design_that_it_opens() {
        let mut scratch = Scratch::new("agent-names");
        let state = &mut scratch.1;
        let missing = state.answer(agent_open("Brand", false)).expect_err("is not there");
        assert!(
            missing.contains("no design called \"Brand\"") && missing.contains("create"),
            "{missing}"
        );
        assert!(state.designs().expect("lists").is_empty(), "a wrong name makes nothing");
        state.create("Brand").expect("creates");
        state.close();
        let taken = state.answer(agent_open("Brand", true)).expect_err("is taken");
        assert!(taken.contains("already") && taken.contains("without create"), "{taken}");
        assert!(state.current().design.is_none());
        let wrong = state.answer(agent_open("a/b", true)).expect_err("is refused");
        assert_eq!(wrong, "A design name cannot contain \"/\".");
    }

    /// The user can be working in it, and leaving it forgets what can be undone.
    #[test]
    fn an_agent_never_takes_an_open_design_away() {
        let mut scratch = Scratch::new("agent-stays");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        state.close();
        state.create("Shop").expect("creates");
        state.edit(frame()).expect("edits");
        let before = state.revision();
        for request in [agent_open("Brand", false), agent_open("New", true)] {
            let error = state.answer(request).expect_err("another one is open");
            assert!(
                error.contains("\"Shop\" is open") && error.contains("All designs"),
                "{error}"
            );
        }
        assert_eq!(state.designs().expect("lists").len(), 2, "nothing was made");
        assert_eq!(
            state.answer(agent_open("Shop", false)),
            Ok("\"Shop\" is open already.".to_owned())
        );
        assert_eq!(state.revision(), before);
        state.undo().expect("can still be undone");
        assert_eq!(state.current().design.expect("is open").doc.node_count(), 0);
    }

    #[test]
    fn an_agent_reads_edits_and_undoes_in_the_same_history_as_the_user() {
        let mut scratch = Scratch::new("agent");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let before = state.revision();
        assert_eq!(
            state.answer(agent_edit("Brand", frame())),
            Ok("Saved. \"Brand\" has 1 node.".to_owned())
        );
        assert!(state.revision() > before, "the window is told");
        let row = json!([{ "op": "create", "node": { "name": "A", "type": "frame", "children": [{ "name": "Total", "type": "text", "text": "T" }] } }]);
        assert_eq!(
            state.answer(agent_edit("Brand", row)),
            Ok("Saved. \"Brand\" has 3 nodes. New ids, in the order of the nodes: a-2, total.".to_owned())
        );
        let texts = vec![json!({ "name": "Some long name", "type": "text", "text": "T" }); 499];
        let many = |children: &[serde_json::Value]| json!([{ "op": "create", "node": { "id": "many", "name": "M", "type": "frame", "children": children } }]);
        let answer = state.answer(agent_edit("Brand", many(&texts))).expect("500 fit");
        assert!(
            answer.len() < 1_700
                && answer.contains("some-long-name-2, ")
                && answer.ends_with(" more, which read_design gives."),
            "{answer}"
        );
        state.undo().expect("undoes");
        let one_too_many = vec![texts[0].clone(); 500];
        assert!(
            state
                .answer(agent_edit("Brand", many(&one_too_many)))
                .expect_err("too many")
                .ends_with("got 501")
        );
        state.undo().expect("undoes");
        let text = state.answer(read(None)).expect("reads");
        assert_eq!(
            text,
            r#"{"design":"Brand","openPage":"page-1","selected":[],"tokens":{},"textStyles":{},"pages":[{"id":"page-1","name":"Page 1"}],"nodes":[{"id":"a","name":"A","type":"frame"}]}"#
        );
        assert!(
            state
                .answer(read(Some("b")))
                .expect_err("no such node")
                .contains("\"b\"")
        );

        // The user can undo what the agent did, and the other way around.
        state.undo().expect("undoes");
        let shown = serde_json::to_value(state.current()).expect("serializes");
        assert_eq!(shown["design"]["doc"]["pages"][0]["roots"], json!([]));
        assert_eq!(
            state.answer(agent_undo("Brand")),
            Ok("There is nothing to undo.".to_owned())
        );
        state.redo().expect("redoes");
        assert_eq!(state.answer(agent_undo("Brand")), Ok("Undone.".to_owned()));
    }

    /// The user can open another design while an agent works.
    #[test]
    fn an_agent_cannot_change_a_design_it_does_not_mean() {
        let mut scratch = Scratch::new("agent-other");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        state.create("Shop").expect("creates");
        state.edit(frame()).expect("edits");
        let before = state.revision();
        for request in [agent_edit("Brand", frame()), agent_undo("Brand")] {
            assert_eq!(
                state.answer(request),
                Err("\"Brand\" is not open; \"Shop\" is. Read it first.".to_owned())
            );
        }
        assert_eq!(state.revision(), before);
        assert!(
            state
                .answer(agent_edit("Shop", json!([])))
                .expect_err("empty")
                .contains("at least one")
        );
        assert_eq!(state.revision(), before);
    }

    #[test]
    fn an_agent_knows_what_is_selected() {
        let mut scratch = Scratch::new("agent-selected");
        let state = &mut scratch.1;
        let selected = |state: &mut State| {
            let text = state.answer(read(None)).expect("reads");
            serde_json::from_str::<serde_json::Value>(&text).expect("JSON")["selected"].clone()
        };
        // Arrives late when the user closes the design right after a click.
        state.select(vec!["a".to_owned()]);
        state.create("Brand").expect("creates");
        assert_eq!(selected(state), json!([]));
        state.edit(frame()).expect("edits");
        let before = state.revision();
        state.select(vec!["a".to_owned()]);
        assert_eq!(selected(state), json!(["a"]));
        assert_eq!(state.revision(), before, "nothing to draw again");

        state.edit(json!([{ "op": "delete", "id": "a" }])).expect("deletes");
        assert_eq!(selected(state), json!([]), "it is gone");
        state.undo().expect("brings it back, still selected in the window");
        assert_eq!(selected(state), json!(["a"]));
        state.select(Vec::new());
        assert_eq!(selected(state), json!([]));
        state.select(vec!["a".to_owned()]);
        state.open("Brand").expect("opens again");
        assert_eq!(selected(state), json!([]));
    }

    /// A person can group every layer of a page at once.
    #[test]
    fn only_an_agent_has_a_limit_for_one_batch() {
        let mut scratch = Scratch::new("agent-batch");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let ops = |count: usize| {
            let node = |n| json!({ "op": "create", "node": { "id": format!("n{n}"), "name": "A", "type": "shape" } });
            json!((0..count).map(node).collect::<Vec<_>>())
        };
        assert_eq!(
            state.answer(agent_edit("Brand", ops(501))),
            Err("Send at most 500 operations per batch, counting each new node; got 501".to_owned())
        );
        state.answer(agent_edit("Brand", ops(500))).expect("fits");
        state.undo().expect("undoes");
        state.edit_by_hand(ops(1_200)).expect("a person has no limit");
    }

    /// A box can select every layer, and the answer has to stay small enough for the design itself.
    #[test]
    fn an_agent_gets_the_first_of_very_many_selected() {
        let mut scratch = Scratch::new("agent-many");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        let ids: Vec<String> = (0..500).map(|n| format!("layer-{n}")).collect();
        let ops: Vec<_> = ids
            .iter()
            .map(|id| json!({ "op": "create", "parent": null, "node": { "id": id, "name": "A", "type": "shape" } }))
            .collect();
        state.edit(json!(ops)).expect("edits");
        state.select(ids);
        let text = state.answer(read(None)).expect("reads");
        assert!(text.len() < MAX_READ, "{}", text.len());
        let answer: serde_json::Value = serde_json::from_str(&text).expect("JSON");
        let shown = answer["selected"].as_array().expect("a list").len();
        assert!(shown > 20, "{shown}");
        assert_eq!(answer["selectedNotShown"], json!(500 - shown));
        state.select(vec!["layer-3".to_owned(), "layer-1".to_owned()]);
        let text = state.answer(read(None)).expect("reads");
        assert!(text.contains(r#""selected":["layer-3","layer-1"],"tokens""#), "{text}");
    }

    #[test]
    fn a_large_design_is_cut_to_what_an_agent_can_take_in() {
        let mut scratch = Scratch::new("agent-large");
        let state = &mut scratch.1;
        state.create("Brand").expect("creates");
        for batch in 0..4 {
            let node = |i| json!({ "op": "create", "node": { "id": format!("n{batch}-{i}"), "name": "“N”".repeat(20), "type": "frame" } });
            state.edit((0..500).map(node).collect()).expect("edits");
        }
        let text = state.answer(read(None)).expect("reads");
        let length = text.chars().count();
        assert!(
            (35_000..=40_000).contains(&length) && text.contains("notShown"),
            "{length}"
        );
    }

    fn sight(state: &State, design: &str, id: Option<&str>) -> Result<Sight, String> {
        state.sight(design, id.map(str::to_owned).into_iter().collect())
    }

    #[test]
    fn an_agent_looks_at_a_copy_of_the_design_it_means() {
        let mut scratch = Scratch::new("agent-look");
        let state = &mut scratch.1;
        let none = "No design is open in Magenta. Open or create one with open_design.";
        assert_eq!(sight(state, "Brand", None).expect_err("nothing is open"), none);
        state.create("Shop").expect("creates");
        let empty = "\"Shop\" is empty, so there is nothing to see.";
        assert_eq!(sight(state, "Shop", None).expect_err("empty"), empty);
        state.edit(frame()).expect("edits");
        let other = "\"Brand\" is not open; \"Shop\" is. Read it first.";
        assert_eq!(sight(state, "Brand", None).expect_err("another one is open"), other);
        assert!(
            sight(state, "Shop", Some("b"))
                .expect_err("no such node")
                .contains("\"b\"")
        );

        let before = state.revision();
        let seen = sight(state, "Shop", Some("a")).expect("can be seen");
        assert_eq!((seen.design.as_str(), seen.ids), ("Shop", vec!["a".to_owned()]));
        assert_eq!(state.revision(), before, "looking is not a change");
        // The user goes on while the picture is made.
        state.edit(json!([{ "op": "delete", "id": "a" }])).expect("deletes");
        assert_eq!(seen.doc.node_count(), 1);
    }

    #[test]
    fn an_export_is_called_as_its_layer_or_as_the_design() {
        let mut scratch = Scratch::new("export");
        let state = &mut scratch.1;
        let none = state.export(None).map(|(_, name)| name);
        assert_eq!(none, Err("Open a design first.".to_owned()), "worded for a person");
        state.create("Shop").expect("creates");
        assert!(state.export(None).expect_err("empty").contains("is empty"));
        state
            .edit(json!([{ "op": "create", "node": { "id": "a", "name": "Home", "type": "frame" } }]))
            .expect("edits");
        let name = |id: Option<&str>| state.export(id.map(str::to_owned)).map(|(_, name)| name);
        assert_eq!(name(None), Ok("Shop".to_owned()));
        assert_eq!(name(Some("a")), Ok("Home".to_owned()));
        assert!(name(Some("b")).expect_err("no such node").contains("\"b\""));
    }

    fn page(id: &str, page: serde_json::Value) -> serde_json::Value {
        json!({ "op": "set_page", "id": id, "page": page })
    }

    fn layer(id: &str, parent: Option<&str>) -> serde_json::Value {
        json!({ "op": "create", "parent": parent, "node": { "id": id, "name": id, "type": "frame" } })
    }

    /// "home" on the first page, "cart" on the second, and nothing on the third.
    fn shop(scratch: &mut Scratch) -> &mut State {
        let state = &mut scratch.1;
        state.create("Shop").expect("creates");
        let ops = json!([
            layer("home", None),
            page("checkout", json!({ "name": "Checkout" })),
            page("help", json!({ "name": "Help" })),
            layer("cart", Some("checkout")),
        ]);
        state.edit(ops).expect("edits");
        state
    }

    fn open_page(state: &State) -> String {
        state.current().design.expect("is open").page.to_string()
    }

    #[test]
    fn new_layers_go_to_the_page_that_is_open() {
        let mut scratch = Scratch::new("pages-open");
        let state = shop(&mut scratch);
        assert_eq!(open_page(state), "page-1");
        let before = state.revision();
        state.show_page("checkout").expect("is there");
        assert!(state.revision() > before, "the window draws it");
        assert_eq!(open_page(state), "checkout");
        assert!(state.show_page("gone").expect_err("no such page").contains("\"gone\""));

        let answer = state.answer(agent_edit("Shop", json!([layer("new", None)])));
        assert_eq!(
            answer,
            Ok("Saved. \"Shop\" has 3 nodes. The open page is checkout (Checkout).".to_owned())
        );
        let answer = state.answer(read(None)).expect("reads");
        let answer: serde_json::Value = serde_json::from_str(&answer).expect("JSON");
        assert_eq!(
            (&answer["openPage"], &answer["nodes"][1]["id"]),
            (&json!("checkout"), &json!("new"))
        );
        // Another one when it is named. The user stays where they are.
        state
            .answer(agent_edit("Shop", json!([layer("faq", Some("help"))])))
            .expect("edits");
        assert!(state.answer(read(Some("help"))).expect("reads").contains("\"faq\""));
        assert_eq!(open_page(state), "checkout");
        state.open("Shop").expect("opens again");
        assert_eq!(open_page(state), "page-1");
    }

    #[test]
    fn undo_opens_the_page_that_it_changes() {
        let mut scratch = Scratch::new("pages-undo");
        let state = shop(&mut scratch);
        state.show_page("checkout").expect("is there");
        state.edit(json!([{ "op": "delete", "id": "cart" }])).expect("deletes");
        state.show_page("page-1").expect("is there");
        state.undo().expect("undoes");
        assert_eq!(open_page(state), "checkout");
        state.show_page("page-1").expect("is there");
        state.redo().expect("redoes");
        assert_eq!(open_page(state), "checkout");
        // One that is open and changes too stays open.
        state
            .edit(json!([{ "op": "move", "id": "home", "parent": "help" }]))
            .expect("moves");
        state.show_page("help").expect("is there");
        state.undo().expect("undoes");
        assert_eq!(open_page(state), "help", "the layer has just left it");
    }

    #[test]
    fn undo_by_an_agent_does_not_change_the_page_that_the_user_sees() {
        let mut scratch = Scratch::new("pages-agent-undo");
        let state = shop(&mut scratch);
        state.show_page("checkout").expect("is there");
        state.edit(json!([{ "op": "delete", "id": "cart" }])).expect("deletes");
        state.show_page("page-1").expect("is there");
        assert_eq!(state.answer(agent_undo("Shop")), Ok("Undone.".to_owned()));
        assert_eq!(open_page(state), "page-1");
        let doc = state.current().design.expect("is open").doc;
        assert!(!doc.pages()[1].is_empty(), "it is undone all the same");
    }

    #[test]
    fn the_page_before_it_opens_when_the_open_one_goes_away() {
        let mut scratch = Scratch::new("pages-gone");
        let state = shop(&mut scratch);
        for (open, next) in [("help", "checkout"), ("page-1", "checkout")] {
            state.show_page(open).expect("is there");
            state.edit(json!([page(open, json!(null))])).expect("deletes");
            assert_eq!(open_page(state), next, "after {open}");
        }
        state.undo().expect("undoes");
        assert_eq!(open_page(state), "page-1", "it comes back, and is shown");
    }

    #[test]
    fn an_agent_knows_what_is_selected_on_the_open_page() {
        let mut scratch = Scratch::new("pages-selected");
        let state = shop(&mut scratch);
        state.select(vec!["home".to_owned()]);
        state.show_page("checkout").expect("is there");
        let text = state.answer(read(None)).expect("reads");
        assert!(text.contains(r#""selected":[],"#), "{text}");
    }

    #[test]
    fn one_page_is_seen_and_exported_at_a_time() {
        let mut scratch = Scratch::new("pages-sight");
        let state = shop(&mut scratch);
        let seen = |state: &State, id: Option<&str>| {
            let seen = sight(state, "Shop", id)?;
            Ok::<_, String>((seen.doc.contains("home"), seen.doc.contains("cart"), seen.ids))
        };
        assert_eq!(seen(state, None), Ok((true, false, vec![])));
        assert_eq!(
            seen(state, Some("checkout")),
            Ok((false, true, vec![])),
            "all of that page"
        );
        assert_eq!(seen(state, Some("cart")), Ok((false, true, vec!["cart".to_owned()])));
        let empty = "The page \"Help\" is empty, so there is nothing to see.";
        assert_eq!(seen(state, Some("help")), Err(empty.to_owned()));

        state.show_page("checkout").expect("is there");
        assert_eq!(seen(state, None), Ok((false, true, vec![])));
        let name = |id: Option<&str>| state.export(id.map(str::to_owned)).map(|(_, name)| name);
        assert_eq!(name(None), Ok("Shop - Checkout".to_owned()));
        assert_eq!(name(Some("cart")), Ok("cart".to_owned()));
    }

    #[test]
    fn several_parts_are_seen_together_when_they_are_on_one_page() {
        let mut scratch = Scratch::new("parts-sight");
        let state = shop(&mut scratch);
        state.edit(json!([layer("bar", Some("home"))])).expect("edits");
        let seen = |ids: &[&str]| {
            let sight = state.sight("Shop", ids.iter().map(|id| (*id).to_owned()).collect());
            sight.map(|sight| sight.ids)
        };
        assert_eq!(seen(&["home", "bar"]), Ok(vec!["home".to_owned(), "bar".to_owned()]));
        let error = seen(&["home", "cart"]).expect_err("two pages");
        assert!(
            error.contains("\"cart\"") && error.contains("one page at a time"),
            "{error}"
        );
        let error = seen(&["cart", "checkout"]).expect_err("a page and a part");
        assert!(error.contains("\"checkout\" is a page"), "{error}");
        assert!(seen(&["home", "none"]).expect_err("no such node").contains("\"none\""));
    }

    #[test]
    fn the_list_shows_the_first_page_with_something_on_it() {
        let mut scratch = Scratch::new("pages-drawn");
        let state = shop(&mut scratch);
        let drawn = |state: &mut State| {
            let doc = state.draw("Shop").expect("reads").expect("has something in it").doc;
            (doc.contains("home"), doc.contains("cart"))
        };
        assert_eq!(drawn(state), (true, false));
        state.edit(json!([{ "op": "delete", "id": "home" }])).expect("deletes");
        assert_eq!(drawn(state), (false, true));
    }

    /// Only one copy may answer agents: the one that can save.
    #[test]
    fn agents_go_to_the_copy_that_holds_the_folder() {
        let mut first = Scratch::new("agent-copies");
        let counting = |state: &mut State| {
            let count = Arc::new(AtomicUsize::new(0));
            let counted = Arc::clone(&count);
            state.when_held(move |_| {
                counted.fetch_add(1, Ordering::Relaxed);
            });
            count
        };
        let mut second = State::new(first.0.clone());
        let (one, two) = (counting(&mut first.1), counting(&mut second));
        let counts = || (one.load(Ordering::Relaxed), two.load(Ordering::Relaxed));
        assert_eq!(counts(), (0, 0));
        first.1.create("Brand").expect("creates");
        first.1.edit(frame()).expect("edits");
        second.designs().expect_err("in use");
        assert_eq!(counts(), (1, 0), "once, not on every use");
        first.1 = State::new(first.0.clone());
        second.designs().expect("takes the folder");
        assert_eq!(counts(), (1, 1));
        fs::remove_file(first.0.join(".lock")).expect("deletes");
        second.designs().expect("takes it again");
        assert_eq!(counts(), (1, 2), "another copy could have been there in between");
    }
}
