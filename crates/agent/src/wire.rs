//! What `magenta-mcp` and the app say to each other: one line of JSON each way.

use magenta_core::Part;
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A tool call that is ready for the app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub enum Request {
    Read(Part),
    /// Shows a design, when none is open.
    Open {
        design: String,
        /// Makes a new one with this name.
        create: bool,
    },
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
#[serde(from = "Sent", into = "Sent")]
pub struct Answer {
    pub text: String,
    /// A PNG, as base64.
    pub picture: Option<String>,
}

/// An answer as it is sent. Only text is a plain string, as it was before there were pictures: a `magenta-mcp` from
/// before an update has to understand that a change was made, or the agent would make it again.
#[derive(Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Sent {
    Text(String),
    Picture { text: String, picture: String },
}

impl From<Answer> for Sent {
    fn from(Answer { text, picture }: Answer) -> Self {
        match picture {
            Some(picture) => Self::Picture { text, picture },
            None => Self::Text(text),
        }
    }
}

impl From<Sent> for Answer {
    fn from(sent: Sent) -> Self {
        match sent {
            Sent::Text(text) => text.into(),
            Sent::Picture { text, picture } => Self {
                text,
                picture: Some(picture),
            },
        }
    }
}

impl From<String> for Answer {
    fn from(text: String) -> Self {
        Self { text, picture: None }
    }
}

/// An answer, or why it did not work and what to do about it.
pub type Reply = Result<Answer, String>;
