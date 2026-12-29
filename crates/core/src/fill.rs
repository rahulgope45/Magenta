//! What a shape, a line or letters are filled with: one color, or a gradient.

use crate::{
    json::{Object, located},
    node::{number_where, present},
    value::{Color, Number, shown},
};
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::Value;
use std::slice;

const MIN_STOPS: usize = 2;
const MAX_STOPS: usize = 8;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(untagged)]
pub enum Fill {
    Color(Color),
    Gradient(Gradient),
}

/// Colors that go over into each other. Its measures are parts of the box, because only the window knows how large
/// a box is that hugs or fills.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Gradient {
    Linear(Linear),
    Radial(Radial),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Linear {
    /// Where it goes, in degrees as in CSS: 0 is up, 90 to the right, 180 down. Always there without the two points.
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) angle: Option<Number>,
    /// Where it starts, as parts of the width and the height. It can be outside the box.
    #[serde(default, deserialize_with = "point", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) from: Option<[Number; 2]>,
    /// Where it ends.
    #[serde(default, deserialize_with = "point", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) to: Option<[Number; 2]>,
    #[serde(deserialize_with = "stops")]
    pub(crate) stops: Vec<Stop>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Radial {
    /// The middle, as a part of the width.
    #[serde(default = "half")]
    pub(crate) x: Number,
    /// The middle, as a part of the height.
    #[serde(default = "half")]
    pub(crate) y: Number,
    /// A part of the width and of the height, so it is as round as the box is square.
    #[serde(default = "half", deserialize_with = "radius")]
    pub(crate) radius: Number,
    #[serde(deserialize_with = "stops")]
    pub(crate) stops: Vec<Stop>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stop {
    /// From 0, where the gradient starts, to 1, where it ends.
    #[serde(deserialize_with = "part")]
    pub(crate) at: Number,
    pub(crate) color: Color,
}

impl Linear {
    /// It goes along an angle, down without one, or from one point to another.
    fn directed(mut self) -> Result<Self, &'static str> {
        match (self.angle, self.from, self.to) {
            (_, None, None) => {
                self.angle.get_or_insert(Number::new(180.0));
                Ok(self)
            }
            (Some(_), _, _) => Err("use an angle, or from and to, but not both"),
            (None, Some(from), Some(to)) if from == to => {
                Err("from and to are the same point; the gradient goes from one to the other")
            }
            (None, Some(_), Some(_)) => Ok(self),
            _ => Err("from and to go together; use both, or an angle"),
        }
    }
}

impl Fill {
    pub(crate) fn stops(&self) -> &[Stop] {
        match self {
            Self::Color(_) => &[],
            Self::Gradient(Gradient::Linear(Linear { stops, .. }) | Gradient::Radial(Radial { stops, .. })) => stops,
        }
    }

    /// Its one color, or that of each stop.
    pub(crate) fn colors(&self) -> impl Iterator<Item = &Color> {
        let one = match self {
            Self::Color(color) => slice::from_ref(color),
            Self::Gradient(_) => &[],
        };
        one.iter().chain(self.stops().iter().map(|stop| &stop.color))
    }
}

impl<'de> Deserialize<'de> for Fill {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match Value::deserialize(deserializer)? {
            Value::Object(mut map) => {
                let kind = map.remove("type").unwrap_or(Value::Null);
                let rest = Value::Object(map);
                match kind.as_str() {
                    Some("linear") => located(rest)
                        .and_then(|linear: Linear| linear.directed().map(Gradient::Linear).map_err(D::Error::custom)),
                    Some("radial") => located(rest).map(Gradient::Radial),
                    _ => Err(D::Error::custom(format!(
                        "{} is not a type of gradient; use linear or radial",
                        shown(&kind)
                    ))),
                }
                .map(Self::Gradient)
            }
            color => Color::deserialize(color).map(Self::Color).map_err(D::Error::custom),
        }
    }
}

fn half() -> Number {
    Number::new(0.5)
}

fn point<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<[Number; 2]>, D::Error> {
    let point = <[Number; 2]>::deserialize(Value::deserialize(deserializer)?);
    point
        .map(Some)
        .map_err(|_| D::Error::custom("use x and y as parts of the box, such as [0, 0.5]"))
}
fn radius<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "above 0", |n| n > 0.0)
}
fn part<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 1", |n| (0.0..=1.0).contains(&n))
}

fn stops<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<Stop>, D::Error> {
    let stops = Vec::<Object<Stop>>::deserialize(deserializer)?;
    if !(MIN_STOPS..=MAX_STOPS).contains(&stops.len()) {
        return Err(D::Error::custom(format!(
            "a gradient has {MIN_STOPS} to {MAX_STOPS} stops; got {}",
            stops.len()
        )));
    }
    let stops: Vec<Stop> = stops.into_iter().map(|Object(stop)| stop).collect();
    match stops.windows(2).find(|pair| pair[0].at > pair[1].at) {
        Some(pair) => Err(D::Error::custom(format!(
            "the stops go from the lowest at to the highest; {} comes after {}",
            pair[1].at.get(),
            pair[0].at.get()
        ))),
        None => Ok(stops),
    }
}
