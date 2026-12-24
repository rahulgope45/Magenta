//! What a frame shows of the nodes in it.

use crate::{
    json::located,
    node::view_box,
    value::{Number, shown},
};
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::Value;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(untagged)]
pub enum Clip {
    /// Everything, or only what is inside its box.
    Box(bool),
    /// Only what is inside this shape, its own fill included.
    Shape(Shape),
}

/// An outline that is stretched to the box of a frame.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Shape {
    /// SVG path data.
    #[serde(deserialize_with = "path")]
    pub(crate) path: String,
    /// The part of the path's own space that becomes the box: left, top, width and height.
    #[serde(deserialize_with = "view_box")]
    pub(crate) view_box: [Number; 4],
}

impl Default for Clip {
    fn default() -> Self {
        Self::Box(false)
    }
}

impl Clip {
    /// Something in the frame can be cut off.
    pub(crate) fn cuts(&self) -> bool {
        *self != Self::Box(false)
    }
}

impl<'de> Deserialize<'de> for Clip {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match Value::deserialize(deserializer)? {
            Value::Bool(clips) => Ok(Self::Box(clips)),
            shape @ Value::Object(_) => located(shape).map(Self::Shape),
            other => Err(D::Error::custom(format!(
                "{} is not a way to clip; use true, false or a shape with path and viewBox",
                shown(&other)
            ))),
        }
    }
}

/// A browser draws nothing for a path that starts with anything else, and the whole frame would be gone.
fn path<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let path = String::deserialize(deserializer)?;
    if path.trim_start().starts_with(['M', 'm']) {
        Ok(path)
    } else {
        Err(D::Error::custom("SVG path data starts with M"))
    }
}
