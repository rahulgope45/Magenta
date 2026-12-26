//! The name of a design, which is also the name of its file.

use crate::error::StoreError;
use serde::Serialize;
use std::fmt;

/// Short enough that the file name always fits, even with four bytes for each character.
pub(crate) const MAX_CHARS: usize = 60;

/// A name that is safe to use as a file name. It can never point outside the designs folder.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct DesignName(String);

impl DesignName {
    pub fn as_str(&self) -> &str {
        &self.0
    }

    pub(crate) fn file_name(&self) -> String {
        format!("{}.json", self.0)
    }
}

impl TryFrom<String> for DesignName {
    type Error = StoreError;

    fn try_from(text: String) -> Result<Self, StoreError> {
        let problem = if text.is_empty() {
            "cannot be empty"
        } else if text.chars().count() > MAX_CHARS {
            "can have at most 60 characters"
        } else if text.contains('/') {
            "cannot contain \"/\""
        } else if text.chars().any(char::is_control) {
            "cannot contain line breaks or other control characters"
        } else if text.starts_with('.') {
            "cannot start with a dot"
        } else if text.trim() != text {
            "cannot start or end with a space"
        } else {
            return Ok(Self(text));
        };
        Err(StoreError::Name(format!("A design name {problem}.")))
    }
}

impl fmt::Display for DesignName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}
