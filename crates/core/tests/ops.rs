//! Operations, through the public API: JSON in, a new document or a clear error out.
//! The first group comes from the first version, which was in TypeScript.

use magenta_core::{Doc, apply_ops, parse_ops};
use serde_json::{Value, json};

fn untitled() -> Doc {
    Doc::empty("Untitled").expect("has a name")
}

fn run(doc: &Doc, ops: Value) -> Result<Doc, String> {
    parse_ops(ops)
        .and_then(|ops| apply_ops(doc, &ops))
        .map_err(|e| e.to_string())
}

fn refused(doc: &Doc, ops: Value) -> String {
    run(doc, ops).expect_err("should be refused")
}

fn frame(id: &str) -> Value {
    json!({ "id": id, "name": id, "type": "frame" })
}

fn card() -> Doc {
    run(
        &untitled(),
        json!([
            { "op": "set_token", "name": "brand", "value": "#D6006C" },
            { "op": "create", "node": { "id": "card", "name": "Card", "type": "frame", "layout": "column", "fill": "$brand" } },
            { "op": "create", "parent": "card", "node": { "id": "title", "name": "Title", "type": "text", "text": "Hello" } },
        ]),
    )
    .expect("the sample card is valid")
}

/// Three frames, a, b and c, inside "list".
fn list() -> Doc {
    let mut ops = vec![json!({ "op": "create", "node": frame("list") })];
    ops.extend(["a", "b", "c"].map(|id| json!({ "op": "create", "parent": "list", "node": frame(id) })));
    run(&untitled(), Value::Array(ops)).expect("valid")
}

fn to_value(doc: &Doc) -> Value {
    serde_json::to_value(doc).expect("serializes")
}

fn children(doc: &Doc, id: &str) -> Value {
    to_value(doc)["nodes"][id]["children"].clone()
}

#[test]
fn builds_a_nested_design_in_one_batch_and_fills_defaults() {
    let doc = to_value(&card());
    assert_eq!(doc["pages"][0]["roots"], json!(["card"]));
    assert_eq!(doc["nodes"]["card"]["children"], json!(["title"]));
    assert_eq!(doc["nodes"]["title"]["w"], json!("hug"));
}

#[test]
fn a_failing_batch_changes_nothing() {
    let doc = card();
    let before = doc.clone();
    let error = refused(
        &doc,
        json!([{ "op": "delete", "id": "title" }, { "op": "delete", "id": "nope" }]),
    );
    assert_eq!(error, r#"Operation 1 (delete): No node "nope""#);
    assert_eq!(doc, before);
}

#[test]
fn rejects_unknown_properties_instead_of_ignoring_them() {
    let error = refused(
        &card(),
        json!([{ "op": "update", "id": "title", "props": { "fontsize": 20 } }]),
    );
    assert!(
        error.starts_with("Operation 0 (update): ") && error.contains("fontsize"),
        "{error}"
    );
    let node = json!({ "id": "a", "name": "A", "type": "frame", "colour": "red" });
    let error = refused(&untitled(), json!([{ "op": "create", "node": node }]));
    assert!(error.contains("colour"), "{error}");
}

#[test]
fn rejects_missing_mistyped_and_still_used_tokens() {
    let update = |props: Value| json!([{ "op": "update", "id": "card", "props": props }]);
    assert!(refused(&card(), update(json!({ "fill": "$nope" }))).contains("missing token $nope"));
    assert!(refused(&card(), update(json!({ "gap": "$brand" }))).contains("needs a number"));
    let clear = json!([{ "op": "set_token", "name": "brand", "value": null }]);
    assert!(refused(&card(), clear).contains("missing token $brand"));
}

#[test]
fn tokens_are_checked_after_the_whole_batch() {
    let ops = json!([
        { "op": "update", "id": "card", "props": { "gap": "$space" } },
        { "op": "set_token", "name": "space", "value": 8 },
        { "op": "update", "id": "card", "props": { "fill": null } },
        { "op": "set_token", "name": "brand", "value": null },
    ]);
    assert_eq!(
        to_value(&run(&card(), ops).expect("valid at the end"))["tokens"],
        json!({ "space": 8 })
    );
}

#[test]
fn delete_removes_the_whole_subtree() {
    let doc = to_value(&run(&card(), json!([{ "op": "delete", "id": "card" }])).expect("deletes"));
    assert_eq!((&doc["pages"][0]["roots"], &doc["nodes"]), (&json!([]), &json!({})));
}

#[test]
fn delete_inside_a_frame_updates_its_children() {
    let doc = run(&list(), json!([{ "op": "delete", "id": "b" }])).expect("deletes");
    assert_eq!(children(&doc, "list"), json!(["a", "c"]));
}

#[test]
fn move_cannot_create_a_cycle_or_use_a_non_frame_parent() {
    let doc = run(
        &card(),
        json!([{ "op": "create", "parent": "card", "node": frame("inner") }]),
    )
    .expect("creates");
    for parent in ["inner", "card"] {
        let error = refused(&doc, json!([{ "op": "move", "id": "card", "parent": parent }]));
        assert!(error.contains("inside itself"), "{error}");
    }
    assert!(refused(&doc, json!([{ "op": "move", "id": "inner", "parent": "title" }])).contains("only frames"));
    let moved = run(
        &doc,
        json!([{ "op": "move", "id": "inner", "parent": null, "index": 0 }]),
    )
    .expect("moves");
    assert_eq!(to_value(&moved)["pages"][0]["roots"], json!(["inner", "card"]));
    assert_eq!(children(&moved, "card"), json!(["title"]));
}

#[test]
fn null_clears_an_optional_property_and_resets_the_others() {
    let ops = json!([{ "op": "update", "id": "card", "props": { "fill": null, "layout": null } }]);
    let doc = to_value(&run(&card(), ops).expect("updates"));
    assert_eq!(doc["nodes"]["card"].get("fill"), None);
    assert_eq!(doc["nodes"]["card"]["layout"], json!("none"));
}

#[test]
fn create_refuses_bad_ids_and_parents() {
    let create = |parent: Value, node: Value| json!([{ "op": "create", "parent": parent, "node": node }]);
    assert!(refused(&card(), create(Value::Null, frame("card"))).contains("already exists"));
    assert!(
        refused(&card(), create(json!("title"), frame("a")))
            .contains(r#""title" is a text; only frames and groups have children"#)
    );
    assert!(refused(&card(), create(json!("nope"), frame("a"))).contains(r#"No node "nope""#));
    let mut parent = frame("a");
    parent["children"] = json!(["title"]);
    assert!(refused(&card(), create(Value::Null, parent)).contains("Create children separately"));
}

#[test]
fn update_cannot_change_id_type_or_children() {
    for (key, value) in [("id", json!("x")), ("type", json!("text")), ("children", json!([]))] {
        let mut props = json!({});
        props[key] = value;
        let error = refused(&card(), json!([{ "op": "update", "id": "card", "props": props }]));
        assert!(error.contains(&format!("\"{key}\" cannot be updated")), "{error}");
    }
}

#[test]
fn index_sets_the_order_and_past_the_end_means_last() {
    let mv = |index: usize| json!([{ "op": "move", "id": "a", "parent": "list", "index": index }]);
    assert_eq!(
        children(&run(&list(), mv(1)).expect("moves"), "list"),
        json!(["b", "a", "c"])
    );
    assert_eq!(
        children(&run(&list(), mv(99)).expect("moves"), "list"),
        json!(["b", "c", "a"])
    );
    let create = |index: usize| json!([{ "op": "create", "parent": "list", "index": index, "node": frame("d") }]);
    assert_eq!(
        children(&run(&list(), create(0)).expect("creates"), "list"),
        json!(["d", "a", "b", "c"])
    );
    assert_eq!(
        children(&run(&list(), create(99)).expect("creates"), "list"),
        json!(["a", "b", "c", "d"])
    );
}

/// Otherwise the design could be made, but not opened again.
#[test]
fn a_batch_cannot_nest_deeper_than_a_file_may() {
    let node = |i: usize| json!({ "id": format!("n{i}"), "name": "F", "type": "frame" });
    let nest = |i: usize| match i {
        0 => json!({ "op": "create", "node": node(0) }),
        _ => json!({ "op": "create", "node": node(i), "parent": format!("n{}", i - 1) }),
    };
    let ops = |json: Value| parse_ops(json).expect("valid operations");
    let deepest = apply_ops(&untitled(), &ops((0..500).map(nest).collect())).expect("500 levels");
    let error = apply_ops(&deepest, &ops(json!([nest(500)])))
        .expect_err("501 levels")
        .to_string();
    assert!(error.contains("500"), "{error}");
}

#[test]
fn a_batch_is_a_list_with_something_in_it() {
    let ops = |n: usize| {
        Value::Array(
            (0..n)
                .map(|i| json!({ "op": "create", "node": frame(&format!("n{i}")) }))
                .collect(),
        )
    };
    let empty = untitled();
    assert!(refused(&empty, ops(0)).contains("at least one operation"));
    assert!(
        run(&empty, ops(1_200)).is_ok(),
        "a person can change every layer at once"
    );
    assert!(refused(&empty, json!({ "op": "delete", "id": "a" })).contains("list of operations"));
}

#[test]
fn a_misspelled_property_is_refused_even_when_null() {
    let error = refused(
        &card(),
        json!([{ "op": "update", "id": "title", "props": { "fontsize": null } }]),
    );
    assert!(error.contains("fontsize") && error.contains("lineHeight"), "{error}");
}

#[test]
fn malformed_operations_say_which_and_why() {
    let second = |op: Value| refused(&card(), json!([{ "op": "delete", "id": "title" }, op]));
    let cases = [
        (
            json!({ "op": "remove", "id": "card" }),
            vec![
                "Operation 1",
                "remove",
                "create, update, move, delete, set_token, set_text_style or set_page",
            ],
        ),
        (
            json!({ "id": "card" }),
            vec![
                "Operation 1",
                "create, update, move, delete, set_token, set_text_style or set_page",
            ],
        ),
        (
            json!("delete"),
            vec![
                "Operation 1",
                "create, update, move, delete, set_token, set_text_style or set_page",
            ],
        ),
        (
            json!({ "op": "delete", "idd": "card" }),
            vec!["Operation 1 (delete)", "idd"],
        ),
        (
            json!({ "op": "move", "id": "card" }),
            vec!["Operation 1 (move)", "parent"],
        ),
        (
            json!({ "op": "set_token", "name": "brand" }),
            vec!["Operation 1 (set_token)", "value"],
        ),
        (
            json!({ "op": "set_token", "name": "brand", "value": "red" }),
            vec!["Operation 1 (set_token)", "#RRGGBB"],
        ),
        (
            json!({ "op": "move", "id": "card", "parent": null, "index": -1 }),
            vec![
                "Operation 1 (move)",
                "index: -1 is not a place in a list; use a whole number from 0",
            ],
        ),
        (
            json!({ "op": "move", "id": "card", "parent": null, "index": null }),
            vec!["Operation 1 (move)", "index: null is not a place"],
        ),
        (
            json!({ "op": "create", "node": { "id": "a", "name": "A", "type": "frame", "w": "big" } }),
            vec!["Operation 1 (create)", "node", "w: \"big\" is not a size"],
        ),
    ];
    for (op, wanted) in cases {
        let error = second(op.clone());
        for text in wanted {
            assert!(error.contains(text), "{op}: {error:?} should contain {text:?}");
        }
    }
}

#[test]
fn a_huge_unknown_operation_gets_a_short_error() {
    let error = refused(&card(), json!([{ "op": "x".repeat(100_000) }]));
    assert!(error.len() < 250, "{} characters", error.len());
}

#[test]
fn a_changed_document_can_always_be_saved_and_opened() {
    let ops = json!([
        { "op": "create", "parent": "card", "index": 0, "node": frame("row") },
        { "op": "move", "id": "title", "parent": "row" },
        { "op": "update", "id": "row", "props": { "shadows": [{ "y": 4, "blur": 16, "color": "$brand" }], "gap": 8.5 } },
    ]);
    let doc = run(&card(), ops).expect("valid");
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
}
