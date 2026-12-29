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
    /// A picture of each of these nodes in its place, or one of everything, with the likely mistakes in them.
    Look {
        design: String,
        #[serde(rename = "id", with = "none_one_or_more")]
        ids: Vec<String>,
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
    /// PNGs, as base64.
    pub pictures: Vec<String>,
}

/// An answer as it is sent. Only text is a plain string, as it was before there were pictures: a `magenta-mcp` from
/// before an update has to understand that a change was made, or the agent would make it again.
#[derive(Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Sent {
    Text(String),
    Picture { text: String, picture: String },
    Pictures { text: String, pictures: Vec<String> },
}

impl From<Answer> for Sent {
    fn from(Answer { text, mut pictures }: Answer) -> Self {
        match (pictures.pop(), pictures.is_empty()) {
            (None, _) => Self::Text(text),
            (Some(picture), true) => Self::Picture { text, picture },
            (Some(last), false) => {
                pictures.push(last);
                Self::Pictures { text, pictures }
            }
        }
    }
}

impl From<Sent> for Answer {
    fn from(sent: Sent) -> Self {
        match sent {
            Sent::Text(text) => text.into(),
            Sent::Picture { text, picture } => Self {
                text,
                pictures: vec![picture],
            },
            Sent::Pictures { text, pictures } => Self { text, pictures },
        }
    }
}

impl From<String> for Answer {
    fn from(text: String) -> Self {
        Self {
            text,
            pictures: Vec::new(),
        }
    }
}

/// An answer, or why it did not work and what to do about it.
pub type Reply = Result<Answer, String>;

/// As it was when there could be only one: null, or a text. More than one is a list.
mod none_one_or_more {
    use serde::{Deserialize, Deserializer, Serialize, Serializer};

    #[derive(Serialize, Deserialize)]
    #[serde(untagged)]
    enum Ids {
        None(()),
        One(String),
        More(Vec<String>),
    }

    pub(super) fn serialize<S: Serializer>(ids: &[String], serializer: S) -> Result<S::Ok, S::Error> {
        match ids {
            [] => Ids::None(()),
            [id] => Ids::One(id.clone()),
            ids => Ids::More(ids.to_vec()),
        }
        .serialize(serializer)
    }

    pub(super) fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<String>, D::Error> {
        Ok(match Ids::deserialize(deserializer)? {
            Ids::None(()) => Vec::new(),
            Ids::One(id) => vec![id],
            Ids::More(ids) => ids,
        })
    }
}
