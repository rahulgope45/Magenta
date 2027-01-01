//! The JSON Schema of the operations, for agents. Written by hand, and held to the Rust types by the tests.

/// A list of operations, as JSON Schema.
pub const OPS_SCHEMA: &str = include_str!("ops.schema.json");

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        json::parse,
        node::{Node, TextStyle},
        op::parse_ops,
    };
    use serde_json::{Map, Value, json};
    use std::collections::BTreeSet;

    fn schema() -> Value {
        parse(OPS_SCHEMA).expect("valid JSON, with nothing twice")
    }

    fn keys(object: &Value) -> BTreeSet<&str> {
        object
            .as_object()
            .expect("an object")
            .keys()
            .map(String::as_str)
            .collect()
    }

    fn words(list: &Value) -> BTreeSet<&str> {
        list.as_array()
            .expect("a list")
            .iter()
            .filter_map(Value::as_str)
            .collect()
    }

    /// The smallest node of a type that Rust accepts.
    fn smallest(kind: &str) -> Map<String, Value> {
        let mut node = json!({ "id": "n", "name": "N", "type": kind });
        match kind {
            "text" => node["text"] = json!("T"),
            "vector" => {
                node["viewBox"] = json!([0, 0, 1, 1]);
                node["path"] = json!("M0 0");
            }
            "group" => {
                node["w"] = json!(10);
                node["h"] = json!(10);
            }
            _ => {}
        }
        node.as_object().expect("an object").clone()
    }

    /// What Rust says about a property it does not know: "expected one of `a`, `b`".
    fn expected(message: &str) -> BTreeSet<&str> {
        let list = message.split_once("expected").expect("lists what is expected").1;
        list.split('`').skip(1).step_by(2).collect()
    }

    #[test]
    fn nodes_have_the_properties_defaults_and_words_of_the_format() {
        let schema = schema();
        for kind in ["frame", "group", "shape", "line", "text", "vector"] {
            let described = &schema["$defs"][kind];
            let node: Node = serde_json::from_value(Value::Object(smallest(kind))).expect("valid");
            let names: BTreeSet<_> = node.property_names().iter().copied().collect();
            assert_eq!(keys(&described["properties"]), names, "{kind}");
            assert_eq!(
                words(&described["required"]),
                // The app makes an id when there is none.
                smallest(kind)
                    .keys()
                    .map(String::as_str)
                    .filter(|key| *key != "id")
                    .collect(),
                "{kind}"
            );
            assert_eq!(described["additionalProperties"], false, "{kind}");
            assert_eq!(described["properties"]["type"]["const"], kind);

            let written = serde_json::to_value(&node).expect("serializes");
            for (name, property) in described["properties"].as_object().expect("an object") {
                if !smallest(kind).contains_key(name) {
                    assert_eq!(
                        property.get("default"),
                        written.get(name),
                        "the default of {kind}.{name}"
                    );
                }
                if let Some(allowed) = property.get("enum") {
                    let mut wrong = smallest(kind);
                    wrong.insert(name.clone(), json!("nope"));
                    let error = serde_json::from_value::<Node>(Value::Object(wrong))
                        .expect_err("not a word")
                        .to_string();
                    assert_eq!(words(allowed), expected(&error), "{kind}.{name}");
                }
            }
        }
        let mut wrong = smallest("frame");
        wrong.insert("blend".to_owned(), json!("nope"));
        let error = serde_json::from_value::<Node>(Value::Object(wrong))
            .expect_err("not a word")
            .to_string();
        assert_eq!(words(&schema["$defs"]["blend"]["enum"]), expected(&error));
        let shadow = &schema["$defs"]["shadow"];
        let mut wrong = smallest("frame");
        wrong.insert("shadows".to_owned(), json!([{ "color": "#000000", "nope": 1 }]));
        let error = serde_json::from_value::<Node>(Value::Object(wrong))
            .expect_err("unknown")
            .to_string();
        assert_eq!(keys(&shadow["properties"]), expected(&error));
        assert_eq!(
            (&shadow["required"], &shadow["additionalProperties"]),
            (&json!(["color"]), &json!(false))
        );
    }

    #[test]
    fn padding_has_the_sides_of_the_format() {
        let sides = &schema()["$defs"]["padding"]["anyOf"][2];
        let mut wrong = smallest("frame");
        wrong.insert("padding".to_owned(), json!({ "nope": 1 }));
        let error = serde_json::from_value::<Node>(Value::Object(wrong))
            .expect_err("unknown")
            .to_string();
        assert_eq!(keys(&sides["properties"]), expected(&error));
        assert_eq!(sides["additionalProperties"], false);
    }

    #[test]
    fn pictures_have_the_properties_and_defaults_of_the_format() {
        let described = &schema()["$defs"]["picture"];
        let mut frame = smallest("frame");
        frame.insert(
            "picture".to_owned(),
            json!({ "file": "a.jpg", "front": { "path": "M0 0h1v1z", "viewBox": [0, 0, 1, 1] } }),
        );
        let node: Node = serde_json::from_value(Value::Object(frame)).expect("valid");
        let written = &serde_json::to_value(node).expect("serializes")["picture"];
        assert_eq!(keys(&described["properties"]), keys(written));
        for name in ["x", "y", "zoom", "brightness", "contrast", "grayscale"] {
            assert_eq!(described["properties"][name]["default"], written[name], "{name}");
        }
        assert_eq!(
            (&described["required"], &described["additionalProperties"]),
            (&json!(["file"]), &json!(false))
        );
        let front = &described["properties"]["front"];
        assert_eq!(keys(&front["properties"]), keys(&written["front"]));
        assert_eq!(
            (&front["required"], &front["additionalProperties"]),
            (&json!(["path", "viewBox"]), &json!(false))
        );
    }

    #[test]
    fn accents_have_the_properties_and_defaults_of_the_format() {
        let described = &schema()["$defs"]["accent"];
        let mut text = smallest("text");
        text.insert("accents".to_owned(), json!([{ "words": "T", "nope": 1 }]));
        let error = serde_json::from_value::<Node>(Value::Object(text))
            .expect_err("unknown")
            .to_string();
        assert_eq!(keys(&described["properties"]), expected(&error));
        assert_eq!(described["properties"]["nth"]["default"], 1);
        assert_eq!(
            (&described["required"], &described["additionalProperties"]),
            (&json!(["words"]), &json!(false))
        );
    }

    #[test]
    fn text_styles_have_the_properties_and_defaults_of_the_format() {
        let described = &schema()["$defs"]["textStyle"];
        let written = serde_json::to_value(TextStyle::default()).expect("serializes");
        assert_eq!(keys(&described["properties"]), keys(&written));
        for (name, property) in described["properties"].as_object().expect("an object") {
            assert_eq!(property.get("default"), written.get(name), "the default of {name}");
        }
        assert_eq!(described["additionalProperties"], false);
    }

    #[test]
    fn operations_have_the_properties_of_the_format() {
        let schema = schema();
        assert_eq!(
            (&schema["type"], &schema["minItems"], &schema["maxItems"]),
            (&json!("array"), &json!(1), &json!(500))
        );
        let kinds = schema["$defs"].as_object().expect("an object").iter();
        let kinds = kinds.filter(|(_, described)| described["properties"]["type"].get("const").is_some());
        assert_eq!(
            schema["items"]["anyOf"][0]["properties"]["node"]["$ref"],
            "#/$defs/node"
        );
        assert_eq!(schema["$defs"]["children"]["items"]["$ref"], "#/$defs/node");
        let created: BTreeSet<_> = schema["$defs"]["node"]["anyOf"]
            .as_array()
            .expect("a list")
            .iter()
            .map(|one| one["$ref"].as_str().expect("a reference").to_owned())
            .collect();
        assert_eq!(created, kinds.map(|(kind, _)| format!("#/$defs/{kind}")).collect());
        let mut seen = BTreeSet::new();
        for op in schema["items"]["anyOf"].as_array().expect("a list") {
            let name = op["properties"]["op"]["const"].as_str().expect("a name");
            seen.insert(name.to_owned());
            assert_eq!(op["additionalProperties"], false, "{name}");
            let error = parse_ops(json!([{ "op": name, "nope": 1 }]))
                .expect_err("unknown")
                .to_string();
            let mut described = keys(&op["properties"]);
            described.remove("op");
            assert_eq!(described, expected(&error), "{name}");

            // Leaving any required property out is refused, and nothing else is required.
            let mut full = json!({ "op": name, "id": "a", "name": "a", "value": 1, "style": {}, "page": { "name": "a" }, "parent": null, "node": smallest("frame"), "props": { "x": 1 } });
            let required = words(&op["required"]);
            full.as_object_mut()
                .expect("an object")
                .retain(|key, _| required.contains(key.as_str()));
            assert!(parse_ops(json!([full])).is_ok(), "{name} with only what is required");
            for key in required {
                let mut short = full.clone();
                short.as_object_mut().expect("an object").remove(key);
                assert!(parse_ops(json!([short])).is_err(), "{name} without {key}");
            }
        }
        assert_eq!(
            seen,
            [
                "create",
                "update",
                "move",
                "delete",
                "set_token",
                "set_text_style",
                "set_page"
            ]
            .map(str::to_owned)
            .into()
        );
    }

    /// Agents gave a text with a style its own size, and a whole edit was refused for it.
    #[test]
    fn says_what_a_text_with_a_style_leaves_out() {
        let schema = schema();
        let style = schema["$defs"]["text"]["properties"]["style"]["description"]
            .as_str()
            .expect("is described");
        for property in crate::node::LETTERS {
            assert!(style.contains(property), "{property} is not in {style:?}");
        }
    }

    /// A phone keeps most photos on their side, and Magenta turns them upright before anything is drawn on them.
    #[test]
    fn says_that_an_outline_is_on_the_upright_photo() {
        let schema = schema();
        let front = &schema["$defs"]["picture"]["properties"]["front"]["description"];
        assert!(front.as_str().expect("is described").contains("upright"), "{front}");
    }

    /// The agent pays for it in every session that uses Magenta.
    #[test]
    fn is_short() {
        let length = schema().to_string().len();
        assert!(length < 17_500, "{length} characters");
    }
}
