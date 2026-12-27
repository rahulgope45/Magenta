//! The ends of the stroke of a vector.

use magenta_core::{Doc, apply_ops, parse_ops};
use serde_json::{Value, json};

fn file(version: u64, more: &Value) -> Value {
    let mut line = json!({ "id": "l", "name": "Line", "type": "vector", "viewBox": [0, 0, 10, 10], "path": "M1 1L9 9", "stroke": "#000000" });
    for (key, value) in more.as_object().expect("an object") {
        line[key] = value.clone();
    }
    json!({ "version": version, "name": "T", "tokens": {}, "pages": [{ "id": "p", "name": "P", "roots": ["l"] }], "nodes": { "l": line } })
}

fn cap(doc: &Doc) -> Value {
    serde_json::to_value(doc).expect("can be written")["nodes"]["l"]["strokeCap"].clone()
}

#[test]
fn an_older_design_keeps_its_flat_ends_and_a_new_one_can_have_round_ones() {
    let old = Doc::from_json(&file(9, &json!({})).to_string()).expect("opens");
    assert_eq!(cap(&old), "butt");
    let round = Doc::from_json(&file(10, &json!({ "strokeCap": "round" })).to_string()).expect("opens");
    assert_eq!(cap(&round), "round");
}

#[test]
fn an_operation_changes_the_ends_and_refuses_what_is_none() {
    let doc = Doc::from_json(&file(10, &json!({})).to_string()).expect("opens");
    let edit = |value: Value| {
        let ops = parse_ops(json!([{ "op": "update", "id": "l", "props": { "strokeCap": value } }]))
            .map_err(|e| e.to_string())?;
        apply_ops(&doc, &ops).map_err(|e| e.to_string())
    };
    assert_eq!(cap(&edit(json!("round")).expect("is an end")), "round");
    assert_eq!(cap(&edit(Value::Null).expect("goes back to the default")), "butt");
    let refused = edit(json!("square")).expect_err("is none");
    assert!(refused.contains("butt") && refused.contains("round"), "{refused}");
}
