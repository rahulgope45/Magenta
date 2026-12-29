//! Rectangles, ellipses, lines and arrows: layers that hold nothing.

use magenta_core::{Doc, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn edit(doc: &Doc, ops: Value) -> Result<Doc, String> {
    let ops = parse_ops(ops).map_err(|e| e.to_string())?;
    apply_ops(doc, &ops).map_err(|e| e.to_string())
}

fn build(ops: Value) -> Doc {
    edit(&Doc::empty("T").expect("has a name"), ops).expect("applies")
}

fn shape(id: &str) -> Value {
    json!({ "op": "create", "node": { "id": id, "name": id, "type": "shape" } })
}

#[test]
fn nothing_goes_into_a_shape_or_a_line() {
    let line = json!({ "op": "create", "node": { "id": "line", "name": "line", "type": "line" } });
    let doc = build(json!([shape("box"), line, shape("other")]));
    for (id, kind) in [("box", "shape"), ("line", "line")] {
        let error = edit(&doc, json!([{ "op": "move", "id": "other", "parent": id }])).expect_err("holds nothing");
        assert!(
            error.contains(&format!("\"{id}\" is a {kind}; only frames and groups have children")),
            "{error}"
        );
    }
}

#[test]
fn colors_and_measures_can_be_tokens_of_the_right_kind() {
    let tokens = json!([
        { "op": "set_token", "name": "brand", "value": "#D6006C" },
        { "op": "set_token", "name": "thin", "value": 2 },
        shape("box"),
        { "op": "create", "node": { "id": "line", "name": "line", "type": "line" } },
    ]);
    let doc = build(tokens);
    let props = |id, props| edit(&doc, json!([{ "op": "update", "id": id, "props": props }]));
    let shadow = json!([{ "color": "$brand" }]);
    props(
        "box",
        json!({ "fill": "$brand", "stroke": "$brand", "strokeWidth": "$thin", "radius": "$thin", "shadows": shadow }),
    )
    .expect("fit");
    let line = props("line", json!({ "stroke": "$brand", "strokeWidth": "$thin" })).expect("fit");
    for (id, wrong) in [
        ("box", json!({ "fill": "$thin" })),
        ("box", json!({ "radius": "$brand" })),
        ("box", json!({ "shadows": [{ "color": "$thin" }] })),
        ("line", json!({ "stroke": "$thin" })),
        ("line", json!({ "strokeWidth": "$brand" })),
    ] {
        assert!(props(id, wrong.clone()).is_err(), "{id} with {wrong}");
    }
    let gone = json!([{ "op": "set_token", "name": "thin", "value": null }]);
    assert!(edit(&line, gone).is_err(), "the line still uses it");
}

#[test]
fn an_agent_reads_only_what_is_not_the_default() {
    let doc = build(json!([
        { "op": "create", "node": { "id": "sun", "name": "Sun", "type": "shape", "kind": "ellipse", "fill": "#FFCC00" } },
        { "op": "create", "node": { "id": "line", "name": "Line", "type": "line", "w": 40, "end": "arrow" } },
    ]));
    let read = serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes");
    assert_eq!(
        read["nodes"],
        json!([
            { "id": "sun", "name": "Sun", "type": "shape", "kind": "ellipse", "fill": "#FFCC00" },
            { "id": "line", "name": "Line", "type": "line", "w": 40, "end": "arrow" },
        ])
    );
}

/// Written by the version before shapes.
#[test]
fn a_design_of_version_6_still_opens() {
    let old = r##"{ "version": 6, "name": "T", "tokens": {}, "textStyles": {}, "roots": ["a"], "nodes": { "a": { "type": "frame", "id": "a", "name": "A" } } }"##;
    let doc = Doc::from_json(old).expect("opens");
    assert!(doc.contains("a"));
    assert_eq!(serde_json::to_value(doc).expect("serializes")["version"], 12);
}

#[test]
fn places_and_sizes_can_be_tokens() {
    let at = |id: &str, more: Value| -> Value {
        let mut node = json!({ "id": id, "name": id, "type": "frame", "x": "$margin", "y": -5, "w": "$margin" });
        node.as_object_mut()
            .expect("is an object")
            .extend(more.as_object().expect("is an object").clone());
        json!({ "op": "create", "parent": null, "node": node })
    };
    let margin = json!({ "op": "set_token", "name": "margin", "value": 48 });
    let doc = build(json!([margin, at("a", json!({}))]));
    let node = &serde_json::to_value(&doc).expect("serializes")["nodes"]["a"];
    assert_eq!(
        [&node["x"], &node["y"], &node["w"], &node["h"]],
        [&json!("$margin"), &json!(-5), &json!("$margin"), &json!("hug")]
    );

    let refused = |op: Value| edit(&doc, json!([op])).expect_err("refused");
    assert!(
        refused(json!({ "op": "set_token", "name": "margin", "value": null })).contains("x"),
        "it is in use"
    );
    assert!(refused(at("b", json!({ "h": "$gone" }))).contains("$gone"));
    let ink = json!([{ "op": "set_token", "name": "ink", "value": "#111111" }, at("b", json!({ "x": "$ink" }))]);
    assert!(edit(&doc, ink).expect_err("refused").contains("number"));
    let place = refused(at("b", json!({ "x": "left" })));
    assert!(
        place.contains("x: \"left\" is not a place; use a number or a token such as $margin"),
        "{place}"
    );
    assert!(refused(at("b", json!({ "w": -1 }))).contains("is not a size"));
    let group = refused(at("b", json!({ "type": "group", "w": 1, "h": 1 })));
    assert!(group.contains("x: "), "the box of a group is measured: {group}");
}
