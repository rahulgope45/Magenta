//! What can go wrong. The messages are read by people and by agents, so they say how to fix it.

use thiserror::Error;

/// Why a document or a change was refused. Nothing is changed when this is returned.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum EditError {
    #[error("This is not a valid Magenta document: {0}")]
    Document(String),
    /// The batch as a whole, not one operation in it.
    #[error("{0}")]
    Batch(String),
    #[error("Operation {index} ({op}): {message}")]
    Operation {
        index: usize,
        op: &'static str,
        message: String,
    },
    /// A token or text style that is missing or does not fit where it is used.
    #[error("{0}")]
    Shared(String),
}
