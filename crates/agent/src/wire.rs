//! What `magenta-mcp` and the app say to each other: one line of JSON each way.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// A tool call that is ready for the app.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub enum Request {
    /// The whole design, or only the node `id` with what is in it.
    Read {
        id: Option<String>,
    },
    /// `design` is the name of the design the agent means. The user may have opened another one.
    Edit {
        design: String,
        ops: Value,
    },
    Undo {
        design: String,
    },
}

/// Text for the agent, or why it did not work and what to do about it.
pub type Reply = Result<String, String>;
