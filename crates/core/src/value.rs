//! The small values a node is made of. Parsing is the only way in, so a parsed value is always valid.

use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};
use serde_json::Value;
use std::{
    fmt::{self, Display},
    sync::Arc,
};

/// The most characters of a refused value that an error repeats.
const SHOWN: usize = 80;

/// A refused value for an error message, cut short so that a huge one does not fill the message.
pub(crate) fn shown(value: impl Display) -> String {
    let text = value.to_string();
    match text.char_indices().nth(SHOWN) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text,
    }
}

/// Whole numbers up to this size are exact, in Rust and in JavaScript.
const MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

/// Any finite number. Whole numbers are written without ".0", as JavaScript does.
#[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Default)]
pub struct Number(f64);

impl Number {
    pub(crate) const fn new(value: f64) -> Self {
        Self(value)
    }

    pub fn get(self) -> f64 {
        self.0
    }
}

impl Serialize for Number {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        if self.0.fract() == 0.0 && self.0.abs() <= MAX_SAFE_INTEGER {
            serializer.serialize_i64(self.0 as i64)
        } else {
            serializer.serialize_f64(self.0)
        }
    }
}

impl<'de> Deserialize<'de> for Number {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        value
            .as_f64()
            .map(Self)
            .ok_or_else(|| D::Error::custom(format!("{} is not a number", shown(&value))))
    }
}

fn from_zero(value: &Value) -> Option<Number> {
    value.as_f64().filter(|n| *n >= 0.0).map(Number)
}

fn is_name(text: &str) -> bool {
    !text.is_empty()
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_hex_color(text: &str) -> bool {
    text.strip_prefix('#')
        .is_some_and(|hex| matches!(hex.len(), 6 | 8) && hex.bytes().all(|b| b.is_ascii_hexdigit()))
}

fn token(value: &Value) -> Option<TokenName> {
    value.as_str()?.strip_prefix('$')?.to_owned().try_into().ok()
}

/// "#RRGGBB" or "#RRGGBBAA".
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HexColor(String);

impl HexColor {
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// The color of new text.
    pub(crate) fn ink() -> Self {
        Self("#1A1A1A".to_owned())
    }

    fn read(value: &Value) -> Option<Self> {
        value
            .as_str()
            .filter(|text| is_hex_color(text))
            .map(|text| Self(text.to_owned()))
    }
}

/// The id of a node. Shared, because every undo step holds every id.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Id(Arc<str>);

impl Id {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for Id {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        if is_name(&text) && text.len() <= 64 {
            Ok(Self(text.into()))
        } else {
            Err(format!(
                "{} is not an id; use 1 to 64 letters, digits, _ or -",
                shown(format_args!("{text:?}"))
            ))
        }
    }
}

impl Display for Id {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// The name of a token, without the "$" used to refer to it.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct TokenName(Arc<str>);

impl TokenName {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for TokenName {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        if is_name(&text) {
            Ok(Self(text.into()))
        } else {
            Err(format!(
                "{} is not a token name; use letters, digits, _ or -, without the $",
                shown(format_args!("{text:?}"))
            ))
        }
    }
}

impl Display for TokenName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// The name of a text style.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct StyleName(Arc<str>);

impl StyleName {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for StyleName {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        if is_name(&text) {
            Ok(Self(text.into()))
        } else {
            Err(format!(
                "{} is not a name for a text style; use letters, digits, _ or -",
                shown(format_args!("{text:?}"))
            ))
        }
    }
}

impl Display for StyleName {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// A color: "#RRGGBB", "#RRGGBBAA", or a token such as "$primary".
///
/// Hex text is checked first, so an invalid color cannot be made:
///
/// ```compile_fail,E0308
/// let color = magenta_core::Color::Hex("red".to_owned());
/// ```
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Color {
    Hex(HexColor),
    Token(TokenName),
}

impl Serialize for Color {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Hex(hex) => hex.serialize(serializer),
            Self::Token(name) => serializer.collect_str(&format_args!("${name}")),
        }
    }
}

impl<'de> Deserialize<'de> for Color {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        if let Some(name) = token(&value) {
            return Ok(Self::Token(name));
        }
        HexColor::read(&value).map(Self::Hex).ok_or_else(|| {
            D::Error::custom(format!(
                "{} is not a color; use #RRGGBB, #RRGGBBAA or a token such as $primary",
                shown(&value)
            ))
        })
    }
}

/// A distance in pixels, from 0, or a token such as "$space". Only a place can also be below 0.
#[derive(Debug, Clone, PartialEq)]
pub enum Measure {
    Px(Number),
    Token(TokenName),
}

impl Default for Measure {
    fn default() -> Self {
        Self::Px(Number::default())
    }
}

impl Serialize for Measure {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Px(number) => number.serialize(serializer),
            Self::Token(name) => serializer.collect_str(&format_args!("${name}")),
        }
    }
}

impl<'de> Deserialize<'de> for Measure {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        from_zero(&value)
            .map(Self::Px)
            .or_else(|| token(&value).map(Self::Token))
            .ok_or_else(|| {
                D::Error::custom(format!(
                    "{} is not allowed here; use a number from 0 or a token such as $space",
                    shown(&value)
                ))
            })
    }
}

/// A width or height: pixels from 0, a token, "hug" the content, or "fill" the parent.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Size {
    Measure(Measure),
    Word(SizeWord),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SizeWord {
    Hug,
    Fill,
}

impl Default for Size {
    fn default() -> Self {
        Self::Word(SizeWord::Hug)
    }
}

impl<'de> Deserialize<'de> for Size {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        match value.as_str() {
            Some("hug") => Ok(Self::Word(SizeWord::Hug)),
            Some("fill") => Ok(Self::Word(SizeWord::Fill)),
            _ => Measure::deserialize(&value).map(Self::Measure).map_err(|_| {
                D::Error::custom(format!(
                    "{} is not a size; use a number from 0, a token such as $width, \"hug\" or \"fill\"",
                    shown(&value)
                ))
            }),
        }
    }
}

/// What a token holds: a hex color, or a number from 0.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum TokenValue {
    Color(HexColor),
    Number(Number),
}

impl<'de> Deserialize<'de> for TokenValue {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        if let Some(number) = from_zero(&value) {
            return Ok(Self::Number(number));
        }
        HexColor::read(&value).map(Self::Color).ok_or_else(|| {
            D::Error::custom(format!(
                "{} is not a token value; use #RRGGBB, #RRGGBBAA or a number from 0",
                shown(&value)
            ))
        })
    }
}
