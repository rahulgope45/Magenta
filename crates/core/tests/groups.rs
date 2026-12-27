//! Groups: layers that are held together, without a look of their own.

use magenta_core::{Doc, Drawing, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn edit(doc: &Doc, ops: Value) -> Result<Doc, String> {
    let ops = parse_ops(ops).map_err(|e| e.to_string())?;
    apply_ops(doc, &ops).map_err(|e| e.to_string())
}

fn node(kind: &str, id: &str, parent: Option<&str>, more: Value) -> Value {
    let mut node = json!({ "id": id, "name": id, "type": kind });
    let Value::Object(more) = more else {
        panic!("not an object: {more}")
    };
    node.as_object_mut().expect("is an object").extend(more);
    json!({ "op": "create", "parent": parent, "node": node })
}

fn group(id: &str, parent: Option<&str>) -> Value {
    node("group", id, parent, json!({ "w": 100, "h": 40 }))
}

/// A button: a label on a rectangle, held together in a page.
fn button() -> Doc {
    let ops = json!([
        node("frame", "page", None, json!({ "w": 400, "h": 300, "fill": "#FFFFFF" })),
        group("button", Some("page")),
        node(
            "shape",
            "box",
            Some("button"),
            json!({ "w": 100, "h": 40, "fill": "#D6006C" })
        ),
        node(
            "text",
            "label",
            Some("button"),
            json!({ "x": 20, "y": 9, "text": "Buy", "color": "#FFFFFF" })
        ),
    ]);
    edit(&Doc::empty("T").expect("has a name"), ops).expect("applies")
}

fn outline(doc: &Doc) -> Value {
    serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes")["nodes"].clone()
}

#[test]
fn a_group_holds_layers_and_moves_with_them() {
    let doc = edit(&button(), json!([{ "op": "move", "id": "button", "parent": null }])).expect("moves");
    let nodes = outline(&doc);
    assert_eq!(nodes[1]["id"], "button");
    assert_eq!(nodes[1]["children"][1]["id"], "label");
    let inside = json!([{ "op": "move", "id": "button", "parent": "button" }]);
    assert!(edit(&doc, inside).is_err());
}

#[test]
fn an_agent_reads_a_group_without_defaults() {
    let inside = outline(&button())[0]["children"][0].clone();
    let names: Vec<&String> = inside.as_object().expect("an object").keys().collect();
    assert_eq!(names.len(), 6, "id, name, type, w, h and children, not {names:?}");
}

#[test]
fn a_group_has_no_look_of_its_own() {
    for (name, value) in [
        ("fill", json!("#FFFFFF")),
        ("layout", json!("row")),
        ("clip", json!(true)),
        ("w", json!("hug")),
        ("h", json!(-1)),
    ] {
        let mut props = json!({});
        props[name] = value;
        let error = edit(&button(), json!([{ "op": "update", "id": "button", "props": props }])).expect_err(name);
        assert!(error.contains(name), "{error}");
    }
    let without_a_size = json!([node("group", "g", None, json!({}))]);
    let error = edit(&button(), without_a_size).expect_err("needs a size");
    assert!(error.contains('w'), "{error}");
}

#[test]
fn a_group_goes_with_the_last_layer_in_it() {
    let doc = button();
    let one = edit(&doc, json!([{ "op": "delete", "id": "box" }])).expect("deletes");
    assert!(one.contains("button"));
    let none = edit(&one, json!([{ "op": "move", "id": "label", "parent": "page" }])).expect("moves");
    assert!(!none.contains("button") && none.contains("label"));
}

#[test]
fn a_group_in_a_group_goes_with_it() {
    let doc = button();
    let around = json!([group("outer", Some("page")), { "op": "move", "id": "button", "parent": "outer" }]);
    let doc = edit(&doc, around).expect("groups");
    let none = json!([{ "op": "delete", "id": "box" }, { "op": "delete", "id": "label" }]);
    let doc = edit(&doc, none).expect("deletes");
    assert!(!doc.contains("button") && !doc.contains("outer") && doc.contains("page"));
}

#[test]
fn a_group_can_be_filled_later_and_emptied_for_a_moment() {
    let doc = edit(&button(), json!([group("new", None)])).expect("creates");
    assert!(doc.contains("new"), "an agent fills it in its next call");
    let other = json!([
        { "op": "delete", "id": "box" },
        { "op": "delete", "id": "label" },
        node("shape", "other", Some("button"), json!({})),
    ]);
    assert!(edit(&doc, other).expect("replaces").contains("button"));
}

fn drawn(boxes: &[(&str, [f64; 4])], words: &[(&str, f64, f64)]) -> Drawing {
    let mut all = serde_json::Map::new();
    for (id, [x, y, w, h]) in boxes {
        let text = words.iter().find(|(of, ..)| of == id);
        let text = text.map(|(_, x, w)| json!({ "x": x, "w": w, "lines": 1, "lastWordAlone": false }));
        all.insert(
            (*id).to_owned(),
            json!({ "x": x, "y": y, "w": w, "h": h, "text": text }),
        );
    }
    serde_json::from_value(Value::Object(all)).expect("a drawing")
}

fn found(doc: &Doc, drawing: &Drawing) -> (Vec<String>, Value) {
    let findings = serde_json::to_value(doc.check(None, drawing).expect("checks")).expect("serializes");
    let list = findings["findings"].as_array().expect("a list").iter();
    let kinds = list
        .map(|f| format!("{} {}", f["check"], f["id"]).replace('"', ""))
        .collect();
    (kinds, findings["contrastNotChecked"].clone())
}

const PAGE: (&str, [f64; 4]) = ("page", [0.0, 0.0, 400.0, 300.0]);
const GROUP: (&str, [f64; 4]) = ("button", [0.0, 0.0, 100.0, 40.0]);
const BOX: (&str, [f64; 4]) = ("box", [0.0, 0.0, 100.0, 40.0]);
const LABEL: (&str, [f64; 4]) = ("label", [20.0, 9.0, 30.0, 22.0]);

#[test]
fn the_checks_look_into_a_group() {
    let good = drawn(&[PAGE, GROUP, BOX, LABEL], &[("label", 20.0, 30.0)]);
    assert_eq!(found(&button(), &good), (vec![], json!([])));

    let pale = json!([{ "op": "update", "id": "box", "props": { "fill": "#FFCCDD" } }]);
    let pale = edit(&button(), pale).expect("applies");
    assert_eq!(found(&pale, &good).0, ["contrast label"]);

    let wide = ("button", [0.0, 0.0, 160.0, 40.0]);
    let long = drawn(
        &[PAGE, wide, BOX, ("label", [20.0, 9.0, 140.0, 22.0])],
        &[("label", 20.0, 140.0)],
    );
    assert!(found(&button(), &long).0.contains(&"overlap label".to_owned()));
}

#[test]
fn what_is_behind_a_group_is_behind_its_texts() {
    let without = edit(&button(), json!([{ "op": "delete", "id": "box" }])).expect("deletes");
    let drawing = drawn(
        &[PAGE, LABEL, ("button", [20.0, 9.0, 30.0, 22.0])],
        &[("label", 20.0, 30.0)],
    );
    assert_eq!(
        found(&without, &drawing).0,
        ["contrast label"],
        "white on the white page"
    );
    let faint = json!([{ "op": "update", "id": "button", "props": { "opacity": 0.3 } }]);
    let faint = edit(&button(), faint).expect("applies");
    let drawing = drawn(&[PAGE, GROUP, BOX, LABEL], &[("label", 20.0, 30.0)]);
    assert_eq!(found(&faint, &drawing).0, ["contrast label"], "the group fades both");
}

/// Written by the version before groups.
#[test]
fn a_design_of_version_7_still_opens() {
    let old = r##"{ "version": 7, "name": "T", "tokens": {}, "textStyles": {}, "roots": ["a"], "nodes": { "a": { "type": "shape", "id": "a", "name": "A" } } }"##;
    let doc = Doc::from_json(old).expect("opens");
    assert_eq!(serde_json::to_value(doc).expect("serializes")["version"], 8);
}
