//! What `magenta-mcp` and the app say to each other: one line of JSON each way.

use magenta_core::Part;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A tool call that is ready for the app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub enum Request {
    Read(Part),
    /// `design` is the name of the design the agent means. The user may have opened another one.
    Edit {
        design: String,
        ops: Value,
    },
    /// A picture of one node in its place, or of everything, with the likely mistakes in it.
    Look {
        design: String,
        id: Option<String>,
    },
    Undo {
        design: String,
    },
}

/// What an agent gets.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Answer {
    pub text: String,
    /// A PNG, as base64.
    pub picture: Option<String>,
}

impl From<String> for Answer {
    fn from(text: String) -> Self {
        Self { text, picture: None }
    }
}

/// An answer, or why it did not work and what to do about it.
pub type Reply = Result<Answer, String>;
