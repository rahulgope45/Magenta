//! The small values a node is made of. Parsing is the only way in, so a parsed value is always valid.

use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};
use serde_json::Value;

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
            .ok_or_else(|| D::Error::custom(format!("{value} is not a number")))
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

/// The id of a node.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct Id(String);

impl Id {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for Id {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        if is_name(&text) && text.len() <= 64 {
            Ok(Self(text))
        } else {
            Err(format!("{text:?} is not an id; use 1 to 64 letters, digits, _ or -"))
        }
    }
}

impl std::fmt::Display for Id {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// The name of a token, without the "$" used to refer to it.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(try_from = "String")]
pub struct TokenName(String);

impl TokenName {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for TokenName {
    type Error = String;

    fn try_from(text: String) -> Result<Self, String> {
        if is_name(&text) {
            Ok(Self(text))
        } else {
            Err(format!(
                "{text:?} is not a token name; use letters, digits, _ or -, without the $"
            ))
        }
    }
}

impl std::fmt::Display for TokenName {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

/// A color: "#RRGGBB", "#RRGGBBAA", or a token such as "$primary".
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Color {
    Hex(String),
    Token(TokenName),
}

impl Serialize for Color {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Hex(hex) => serializer.serialize_str(hex),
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
        match value {
            Value::String(hex) if is_hex_color(&hex) => Ok(Self::Hex(hex)),
            _ => Err(D::Error::custom(format!(
                "{value} is not a color; use #RRGGBB, #RRGGBBAA or a token such as $primary"
            ))),
        }
    }
}

/// A distance in pixels, from 0, or a token such as "$space".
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
                    "{value} is not allowed here; use a number from 0 or a token such as $space"
                ))
            })
    }
}

/// A width or height: pixels from 0, "hug" the content, or "fill" the parent.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(untagged)]
pub enum Size {
    Px(Number),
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
            _ => from_zero(&value).map(Self::Px).ok_or_else(|| {
                D::Error::custom(format!(
                    "{value} is not a size; use a number from 0, \"hug\" or \"fill\""
                ))
            }),
        }
    }
}

/// What a token holds: a hex color, or a number from 0.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum TokenValue {
    Color(String),
    Number(Number),
}

impl<'de> Deserialize<'de> for TokenValue {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        if let Some(number) = from_zero(&value) {
            return Ok(Self::Number(number));
        }
        match value {
            Value::String(hex) if is_hex_color(&hex) => Ok(Self::Color(hex)),
            _ => Err(D::Error::custom(format!(
                "{value} is not a token value; use #RRGGBB, #RRGGBBAA or a number from 0"
            ))),
        }
    }
}
