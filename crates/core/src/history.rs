//! The open document and its undo history.

use crate::{
    doc::Doc,
    error::EditError,
    op::{Op, apply_ops},
};
use std::{collections::VecDeque, mem};

/// How many changes can be undone.
const LIMIT: usize = 200;

/// One document with undo and redo.
///
/// Every change is handed to `save` before it takes effect, so the document in memory is always
/// the one on disk. If `save` fails, nothing has changed.
#[derive(Debug)]
pub struct History {
    doc: Doc,
    past: VecDeque<Doc>,
    future: Vec<Doc>,
}

impl History {
    pub fn new(doc: Doc) -> Self {
        Self {
            doc,
            past: VecDeque::new(),
            future: Vec::new(),
        }
    }

    pub fn doc(&self) -> &Doc {
        &self.doc
    }

    /// Applies a batch as one undo step. Returns false when it changes nothing, and then there is no step.
    ///
    /// # Errors
    /// Returns why the batch was refused, or the error from `save`.
    pub fn apply<E: From<EditError>>(
        &mut self,
        ops: &[Op],
        save: impl FnOnce(&Doc) -> Result<(), E>,
    ) -> Result<bool, E> {
        let next = apply_ops(&self.doc, ops)?;
        if next == self.doc {
            return Ok(false);
        }
        save(&next)?;
        if self.past.len() == LIMIT {
            self.past.pop_front();
        }
        self.past.push_back(mem::replace(&mut self.doc, next));
        self.future.clear();
        Ok(true)
    }

    /// Goes one change back. Returns false when there is nothing to undo.
    ///
    /// # Errors
    /// Returns the error from `save`.
    pub fn undo<E>(&mut self, save: impl FnOnce(&Doc) -> Result<(), E>) -> Result<bool, E> {
        let Some(previous) = self.past.back() else {
            return Ok(false);
        };
        save(previous)?;
        if let Some(previous) = self.past.pop_back() {
            self.future.push(mem::replace(&mut self.doc, previous));
        }
        Ok(true)
    }

    /// Goes one undone change forward again. Returns false when there is nothing to redo.
    ///
    /// # Errors
    /// Returns the error from `save`.
    pub fn redo<E>(&mut self, save: impl FnOnce(&Doc) -> Result<(), E>) -> Result<bool, E> {
        let Some(next) = self.future.last() else {
            return Ok(false);
        };
        save(next)?;
        if let Some(next) = self.future.pop() {
            self.past.push_back(mem::replace(&mut self.doc, next));
        }
        Ok(true)
    }
}
