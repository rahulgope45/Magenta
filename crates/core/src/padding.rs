//! The space between the sides of a frame and what is in it.

use crate::{
    json::located,
    value::{Measure, shown},
};
use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};
use serde_json::Value;

/// Written as short as it can be: one measure for all sides, `[vertical, horizontal]`, or each side by its name.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Padding {
    top: Measure,
    right: Measure,
    bottom: Measure,
    left: Measure,
}

impl Padding {
    /// Each measure in it once, under the name that it has in the format.
    pub(crate) fn measures(&self) -> Vec<(&'static str, &Measure)> {
        let Self {
            top,
            right,
            bottom,
            left,
        } = self;
        if top != bottom || left != right {
            vec![
                ("padding.top", top),
                ("padding.right", right),
                ("padding.bottom", bottom),
                ("padding.left", left),
            ]
        } else if top != left {
            vec![("padding[0]", top), ("padding[1]", left)]
        } else {
            vec![("padding", top)]
        }
    }
}

impl Serialize for Padding {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.measures().as_slice() {
            [(_, all)] => all.serialize(serializer),
            [(_, vertical), (_, horizontal)] => [vertical, horizontal].serialize(serializer),
            sides => {
                let name = |property: &'static str| property.trim_start_matches("padding.");
                serializer.collect_map(sides.iter().map(|(property, side)| (name(property), side)))
            }
        }
    }
}

impl<'de> Deserialize<'de> for Padding {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Default, Deserialize)]
        #[serde(deny_unknown_fields, default)]
        struct Sides {
            top: Measure,
            right: Measure,
            bottom: Measure,
            left: Measure,
        }
        let value = Value::deserialize(deserializer)?;
        match &value {
            Value::Object(_) => {
                let Sides {
                    top,
                    right,
                    bottom,
                    left,
                } = located(value)?;
                Ok(Self {
                    top,
                    right,
                    bottom,
                    left,
                })
            }
            Value::Array(list) if list.len() == 2 => {
                let [vertical, horizontal]: [Measure; 2] = located(value)?;
                Ok(Self {
                    top: vertical.clone(),
                    right: horizontal.clone(),
                    bottom: vertical,
                    left: horizontal,
                })
            }
            Value::Array(_) => Err(D::Error::custom(format!(
                "{} is not a padding; a list has two values, [vertical, horizontal]. For four, use top, right, bottom and left",
                shown(&value)
            ))),
            _ => Measure::deserialize(&value)
                .map(|all| Self {
                    top: all.clone(),
                    right: all.clone(),
                    bottom: all.clone(),
                    left: all,
                })
                .map_err(D::Error::custom),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn written(json: Value) -> Value {
        let padding: Padding = serde_json::from_value(json).expect("valid");
        serde_json::to_value(padding).expect("serializes")
    }

    #[test]
    fn is_written_as_short_as_it_can_be() {
        for same in [
            json!(12),
            json!("$space"),
            json!([96, "$margin"]),
            json!({ "top": 1, "right": "$margin", "bottom": 3, "left": 0 }),
        ] {
            assert_eq!(written(same.clone()), same);
        }
        assert_eq!(written(json!([8, 8])), json!(8));
        assert_eq!(
            written(json!({ "top": 8, "bottom": 8, "left": "$m", "right": "$m" })),
            json!([8, "$m"])
        );
        assert_eq!(
            written(json!({ "top": 8 })),
            json!({ "top": 8, "right": 0, "bottom": 0, "left": 0 })
        );
        assert_eq!(written(json!({})), json!(0));
    }

    #[test]
    fn errors_say_which_side_and_what_is_allowed() {
        for (wrong, wanted) in [
            (json!(-1), vec!["number from 0", "$space"]),
            (
                json!([1, 2, 3, 4]),
                vec!["[vertical, horizontal]", "top, right, bottom and left"],
            ),
            (json!([1, "big"]), vec!["[1]", "\"big\"", "number from 0"]),
            (json!({ "left": -2 }), vec!["left", "number from 0"]),
            (json!({ "start": 2 }), vec!["start", "`top`"]),
        ] {
            let error = serde_json::from_value::<Padding>(wrong.clone())
                .expect_err("invalid")
                .to_string();
            for text in wanted {
                assert!(error.contains(text), "{wrong}: {error:?} should mention {text:?}");
            }
        }
    }
}
