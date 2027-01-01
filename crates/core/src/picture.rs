//! The picture a frame shows. The file itself is kept beside the designs; only its name is in the format.

use crate::{
    clip::Shape,
    json::located,
    node::number_where,
    value::{Number, shown},
};
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::Value;

/// Fills the frame. What does not fit is cut off.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Picture {
    /// Its name in the pictures folder.
    #[serde(deserialize_with = "file")]
    pub(crate) file: String,
    /// The part that is shown: 0 is the left end, 1 the right.
    #[serde(default = "middle", deserialize_with = "part")]
    pub(crate) x: Number,
    /// The part that is shown: 0 is the top, 1 the bottom.
    #[serde(default = "middle", deserialize_with = "part")]
    pub(crate) y: Number,
    /// 1 is as small as fills the frame.
    #[serde(default = "whole", deserialize_with = "zoom")]
    pub(crate) zoom: Number,
    /// How many times as light. The contrast is changed after that, and then the gray.
    #[serde(default = "whole", deserialize_with = "times")]
    pub(crate) brightness: Number,
    /// How many times as far from the middle gray.
    #[serde(default = "whole", deserialize_with = "times")]
    pub(crate) contrast: Number,
    /// 1 has no color left.
    #[serde(default, deserialize_with = "part")]
    pub(crate) grayscale: Number,
    /// The part of the photo that lies over what is in the frame. The view box is the whole photo, however it is cropped.
    #[serde(default, deserialize_with = "front", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) front: Option<Shape>,
}

fn middle() -> Number {
    Number::new(0.5)
}
fn whole() -> Number {
    Number::new(1.0)
}
fn part<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 1", |n| (0.0..=1.0).contains(&n))
}
fn zoom<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 1 to 10", |n| (1.0..=10.0).contains(&n))
}
fn times<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 4", |n| (0.0..=4.0).contains(&n))
}

fn front<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Shape>, D::Error> {
    match Value::deserialize(deserializer)? {
        shape @ Value::Object(_) => located(shape).map(Some),
        other => Err(D::Error::custom(format!(
            "{} is not a part of a photo; use an outline with path and viewBox, or leave it out",
            shown(&other)
        ))),
    }
}

fn file<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let file = String::deserialize(deserializer)?;
    if is_picture_name(&file) {
        Ok(file)
    } else {
        Err(D::Error::custom(format!(
            "{} is not a picture; use the whole path of a file on this computer, or the name of one in a design",
            shown(format_args!("{file:?}"))
        )))
    }
}

/// The longest file name that Linux allows, in bytes.
const LONGEST: usize = 255;

/// Whether a file in the pictures folder can have this name. It never leads out of that folder.
pub fn is_picture_name(name: &str) -> bool {
    let known = name
        .rsplit_once('.')
        .is_some_and(|(stem, kind)| !stem.is_empty() && matches!(kind, "jpg" | "png" | "webp"));
    known && name.len() <= LONGEST && !name.starts_with('.') && !name.contains(|c: char| c == '/' || c.is_control())
}
