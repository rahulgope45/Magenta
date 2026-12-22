//! The open design: every change is on disk before it is shown.

use crate::{
    error::StoreError,
    folder::{Folder, save},
    name::DesignName,
};
use magenta_core::{Doc, History, parse_ops};
use serde_json::Value;
use std::{fs, io, path::PathBuf};

/// One open design with its undo history.
#[derive(Debug)]
pub struct Session {
    name: DesignName,
    history: History,
    file: DesignFile,
    revision: u64,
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
        let path = self.path_of(&name);
        // Looks at the name itself, so that a link that leads nowhere counts too.
        if fs::symlink_metadata(&path).is_ok() {
            return Err(StoreError::Exists(name));
        }
        let doc = Doc::empty(name.as_str())?;
        let text = doc.to_json();
        save(&path, &text)?;
        Ok(Session::new(name, doc, DesignFile { path, text }))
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
            Ok(file) => Ok(Session::new(name, Doc::from_json(&file.text)?, file)),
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
        match fs::read(&self.path) {
            Ok(bytes) if bytes != self.text.as_bytes() => return Err(StoreError::ChangedOutside(name.clone())),
            Ok(_) => {}
            // Deleted by someone. What is on screen may be the only copy, so write it again.
            Err(error) if error.kind() == io::ErrorKind::NotFound => {}
            Err(source) => {
                return Err(StoreError::Io {
                    doing: format!("check \"{name}\" before saving"),
                    source,
                });
            }
        }
        let text = doc.to_json();
        save(&self.path, &text)?;
        self.text = text;
        Ok(())
    }
}

impl Session {
    fn new(name: DesignName, doc: Doc, file: DesignFile) -> Self {
        Self {
            name,
            history: History::new(doc),
            file,
            revision: 0,
        }
    }

    pub fn name(&self) -> &DesignName {
        &self.name
    }

    pub fn doc(&self) -> &Doc {
        self.history.doc()
    }

    /// Goes up by one with every change, so that an older answer can be told from a newer one.
    pub fn revision(&self) -> u64 {
        self.revision
    }

    /// Applies a batch of operations and saves it, as one undo step.
    ///
    /// # Errors
    /// Says why the batch was refused or could not be saved. Then nothing has changed.
    pub fn edit(&mut self, ops: Value) -> Result<(), StoreError> {
        let ops = parse_ops(ops)?;
        self.history.apply(&ops, |doc| self.file.write(&self.name, doc))?;
        self.revision += 1;
        Ok(())
    }

    /// Undoes the latest change, whoever made it. Returns false when there is nothing to undo.
    ///
    /// # Errors
    /// Fails when the result cannot be saved. Then nothing has changed.
    pub fn undo(&mut self) -> Result<bool, StoreError> {
        let changed = self.history.undo(|doc| self.file.write(&self.name, doc))?;
        self.revision += u64::from(changed);
        Ok(changed)
    }

    /// Redoes the latest undone change. Returns false when there is none.
    ///
    /// # Errors
    /// Fails when the result cannot be saved. Then nothing has changed.
    pub fn redo(&mut self) -> Result<bool, StoreError> {
        let changed = self.history.redo(|doc| self.file.write(&self.name, doc))?;
        self.revision += u64::from(changed);
        Ok(changed)
    }
}
