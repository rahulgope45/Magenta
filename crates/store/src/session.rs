//! The open design: every change is on disk before it is shown.

use crate::{
    error::StoreError,
    folder::{Folder, save, save_new},
    name::DesignName,
};
use magenta_core::{Doc, History, Id, parse_ops};
use serde_json::Value;
use std::{fs, io, path::PathBuf};

/// One open design with its undo history.
#[derive(Debug)]
pub struct Session {
    name: DesignName,
    history: History,
    file: DesignFile,
}

/// The design's file, and what it held when we last read or wrote it.
#[derive(Debug)]
struct DesignFile {
    path: PathBuf,
    text: String,
}

impl Folder {
    /// Makes an empty design and opens it.
    ///
    /// # Errors
    /// Fails when the name is taken, or when the file cannot be written.
    pub fn create_design(&self, name: DesignName) -> Result<Session, StoreError> {
        let doc = Doc::empty(name.as_str())?;
        let path = self.path_of(&name);
        let text = doc.to_json();
        save_new(&path, &text).map_err(|source| match source.kind() {
            io::ErrorKind::AlreadyExists => StoreError::Exists(name.clone()),
            _ => StoreError::Io {
                doing: format!("create \"{name}\""),
                source,
            },
        })?;
        self.forget_preview(&name);
        let file = DesignFile { path, text };
        Ok(Session::new(name, doc, file))
    }

    /// Opens a design that exists.
    ///
    /// # Errors
    /// Fails when it is missing, cannot be read, or is damaged. The file is never written to.
    pub fn open_design(&self, name: DesignName) -> Result<Session, StoreError> {
        // Follows a link once, here, so that saving replaces the real file and not the link.
        let read = |path: PathBuf| {
            let path = fs::canonicalize(path)?;
            fs::read_to_string(&path).map(|text| DesignFile { path, text })
        };
        match read(self.path_of(&name)) {
            Ok(file) => match Doc::from_json(&file.text) {
                Ok(doc) => Ok(Session::new(name, doc, file)),
                Err(source) => Err(StoreError::Damaged { name, source }),
            },
            Err(error) if error.kind() == io::ErrorKind::NotFound => Err(StoreError::NotFound(name)),
            Err(source) => Err(StoreError::Io {
                doing: format!("open \"{name}\""),
                source,
            }),
        }
    }
}

impl DesignFile {
    fn write(&mut self, name: &DesignName, doc: &Doc) -> Result<(), StoreError> {
        let text = doc.to_json();
        save(&self.path, &text, || self.check(name))?;
        self.text = text;
        Ok(())
    }

    /// Refuses when another program changed the file.
    fn check(&self, name: &DesignName) -> Result<(), StoreError> {
        match fs::read(&self.path) {
            Ok(bytes) if bytes != self.text.as_bytes() => Err(StoreError::ChangedOutside(name.clone())),
            Ok(_) => Ok(()),
            // Deleted by someone. What is on screen may be the only copy, so write it again.
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(source) => Err(StoreError::Io {
                doing: format!("check \"{name}\" before saving"),
                source,
            }),
        }
    }
}

impl Session {
    fn new(name: DesignName, doc: Doc, file: DesignFile) -> Self {
        Self {
            name,
            history: History::new(doc),
            file,
        }
    }

    pub fn name(&self) -> &DesignName {
        &self.name
    }

    pub fn doc(&self) -> &Doc {
        self.history.doc()
    }

    /// Applies a batch of operations and saves it, as one undo step. Returns false when it changes nothing.
    ///
    /// # Errors
    /// Says why the batch was refused or could not be saved. Then nothing has changed.
    pub fn edit(&mut self, ops: Value) -> Result<bool, StoreError> {
        let ops = parse_ops(ops)?;
        self.history.apply(&ops, |doc| self.file.write(&self.name, doc))
    }

    /// The same, with what would go to the top level on this page. In a design with several pages it has to be named.
    ///
    /// # Errors
    /// As [`Session::edit`].
    pub fn edit_on(&mut self, page: &Id, ops: Value) -> Result<bool, StoreError> {
        let mut ops = parse_ops(ops)?;
        for op in &mut ops {
            op.put_on(page);
        }
        self.history.apply(&ops, |doc| self.file.write(&self.name, doc))
    }

    /// Undoes the latest change, whoever made it. Returns false when there is nothing to undo.
    ///
    /// # Errors
    /// Fails when the result cannot be saved. Then nothing has changed.
    pub fn undo(&mut self) -> Result<bool, StoreError> {
        self.history.undo(|doc| self.file.write(&self.name, doc))
    }

    /// Redoes the latest undone change. Returns false when there is none.
    ///
    /// # Errors
    /// Fails when the result cannot be saved. Then nothing has changed.
    pub fn redo(&mut self) -> Result<bool, StoreError> {
        self.history.redo(|doc| self.file.write(&self.name, doc))
    }
}
