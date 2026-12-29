//! A create whose node has its children in it, and layers without an id.

use magenta_core::{Doc, Part, apply_ops, count_ops, name_layers, parse_ops};
use serde_json::{Value, json};

fn empty() -> Doc {
    Doc::empty("T").expect("has a name")
}

fn run(doc: &Doc, ops: Value) -> Result<Doc, String> {
    parse_ops(ops)
        .and_then(|ops| apply_ops(doc, &ops))
        .map_err(|e| e.to_string())
}

fn refused(ops: Value) -> String {
    run(&empty(), ops).expect_err("is refused")
}

fn create(node: Value) -> Value {
    json!([{ "op": "create", "node": node }])
}

fn frame(id: &str, children: Value) -> Value {
    json!({ "id": id, "name": id, "type": "frame", "children": children })
}

fn text(id: &str) -> Value {
    json!({ "id": id, "name": id, "type": "text", "text": "T" })
}

fn json_of(doc: &Doc) -> Value {
    serde_json::to_value(doc).expect("serializes")
}

/// Fills in the ids that are missing, and gives those.
fn named(doc: &Doc, mut ops: Value) -> (Vec<String>, Value) {
    let made = name_layers(doc, &mut ops).expect("is clear");
    (made.iter().map(ToString::to_string).collect(), ops)
}

#[test]
fn a_frame_with_its_children_is_the_same_as_one_operation_for_each() {
    let group = json!({ "id": "g", "name": "g", "type": "group", "w": 10, "h": 10, "children": [text("d")] });
    let nested = create(frame("a", json!([text("b"), frame("c", json!([group])), text("e")])));
    let mut plain_group = json!({ "id": "g", "name": "g", "type": "group", "w": 10, "h": 10 });
    plain_group["children"] = json!([]);
    let in_ = |parent: &str, node: Value| json!({ "op": "create", "parent": parent, "node": node });
    let plain = json!([
        { "op": "create", "node": frame("a", json!([])) },
        in_("a", text("b")),
        in_("a", frame("c", json!([]))),
        in_("c", plain_group),
        in_("g", text("d")),
        in_("a", text("e")),
    ]);
    let nested = run(&empty(), nested).expect("creates");
    assert_eq!(json_of(&nested), json_of(&run(&empty(), plain).expect("creates")));
    assert_eq!(json_of(&nested)["nodes"]["a"]["children"], json!(["b", "c", "e"]));
}

#[test]
fn what_is_read_can_be_created_again() {
    let doc = run(
        &empty(),
        create(frame("a", json!([text("b"), frame("c", json!([text("d")]))]))),
    )
    .expect("creates");
    let read = serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes");
    let again = run(&empty(), create(read["nodes"][0].clone())).expect("creates");
    assert_eq!(json_of(&again), json_of(&doc));
}

#[test]
fn a_nested_create_keeps_its_parent_and_index_and_later_operations_find_what_is_in_it() {
    let ops = json!([
        { "op": "create", "node": frame("page", json!([text("last")])) },
        { "op": "create", "parent": "page", "index": 0, "node": frame("first", json!([text("in")])) },
        { "op": "create", "parent": "first", "node": text("more") },
        { "op": "update", "id": "in", "props": { "text": "New" } },
    ]);
    let doc = json_of(&run(&empty(), ops).expect("applies"));
    assert_eq!(doc["nodes"]["page"]["children"], json!(["first", "last"]));
    assert_eq!(doc["nodes"]["first"]["children"], json!(["in", "more"]));
    assert_eq!(doc["nodes"]["in"]["text"], "New");
}

#[test]
fn a_mistake_in_a_nested_layer_says_where_it_is() {
    let deep = |node: Value| json!([{ "op": "set_token", "name": "a", "value": 1 }, { "op": "create", "node": frame("a", json!([text("b"), frame("c", json!([node]))])) }]);
    let mut wrong = text("d");
    wrong["size"] = json!(-1);
    let error = refused(deep(wrong));
    assert!(
        error.starts_with("Operation 1 (create): node.children[1].children[0]: size: "),
        "{error}"
    );
    let mut wrong = text("d");
    wrong["nope"] = json!(1);
    let error = refused(deep(wrong));
    assert!(
        error.contains("node.children[1].children[0]") && error.contains("`nope`"),
        "{error}"
    );
    let error = refused(deep(json!({ "id": "d", "name": "D", "type": "box" })));
    assert!(
        error.contains("node.children[1].children[0]") && error.contains("use frame, group"),
        "{error}"
    );
    let error = refused(deep(json!("title")));
    assert!(
        error.contains("node.children[1].children[0]: \"title\" is not a node") && error.contains("move"),
        "{error}"
    );
    let error = refused(create(frame("a", json!("b"))));
    assert!(
        error.contains("node: children: ") && error.contains("a sequence"),
        "{error}"
    );
    let mut full = text("a");
    full["children"] = json!([text("b")]);
    assert!(refused(create(full)).contains("children"), "a text holds nothing");
    let error = refused(create(frame("a", json!([text("b"), text("b")]))));
    assert!(error.contains("\"b\" already exists"), "{error}");
}

#[test]
fn a_layer_without_an_id_gets_one_from_its_name() {
    let ops = create(json!({ "name": "Total row", "type": "frame", "children": [
        { "name": "Label", "type": "text", "text": "Total" },
        { "name": "  Größe / 2!", "type": "text", "text": "42" },
        { "name": "合計", "type": "text", "text": "42" },
        { "id": "mine", "name": "Label", "type": "text", "text": "42" },
    ] }));
    let (made, ops) = named(&empty(), ops);
    assert_eq!(made, ["total-row", "label", "gr-e-2", "text"]);
    let doc = json_of(&run(&empty(), ops).expect("creates"));
    assert_eq!(
        doc["nodes"]["total-row"]["children"],
        json!(["label", "gr-e-2", "text", "mine"])
    );
}

#[test]
fn an_id_that_is_made_is_never_one_that_is_taken() {
    let page = json!([{ "op": "set_page", "id": "help", "page": { "name": "Help" } }]);
    let doc = run(&run(&empty(), create(frame("card", json!([])))).expect("creates"), page).expect("adds a page");
    let new = |name: &str| json!({ "op": "create", "parent": "help", "node": { "name": name, "type": "frame" } });
    let mut with_id = new("Other");
    with_id["node"]["id"] = json!("card-2");
    let ops = json!([new("Card"), new("card"), new("Later"), with_id, new("Help"),
        { "op": "set_page", "id": "later", "page": { "name": "Later" } }]);
    let (made, ops) = named(&doc, ops);
    assert_eq!(made, ["card-3", "card-4", "later-2", "help-2"]);
    run(&doc, ops).expect("applies");
    let long = "a".repeat(100);
    let (made, ops) = named(&doc, json!([new(&long), new(&long)]));
    assert!(made.iter().all(|id| id.len() <= 64), "{made:?}");
    run(&doc, ops).expect("applies");
}

#[test]
fn ids_are_only_made_for_new_layers_that_have_none() {
    for ops in [
        json!([{ "op": "delete" }, { "op": "create" }, { "op": "create", "node": 1 }, 5]),
        json!("nope"),
        create(json!({ "id": null, "name": "A", "type": "frame" })),
        create(frame("a", json!(["b"]))),
    ] {
        assert_eq!(named(&empty(), ops.clone()), (vec![], ops));
    }
    // What is missing is the name, and not the id that is made from it.
    let (_, ops) = named(&empty(), create(json!({ "type": "frame" })));
    let error = refused(ops);
    assert!(error.contains("`name`"), "{error}");
}

#[test]
fn every_new_layer_counts() {
    let ops = json!([
        { "op": "create", "node": frame("a", json!([text("b"), frame("c", json!([text("d")]))])) },
        { "op": "delete", "id": "a" },
    ]);
    assert_eq!(count_ops(&ops), 5);
    assert_eq!((count_ops(&json!([])), count_ops(&json!("nope"))), (0, 0));
}

#[test]
fn an_operation_finds_a_layer_of_the_same_call_by_the_id_that_its_name_gives() {
    let text = json!({ "name": "Title", "type": "text", "text": "T" });
    let ops = json!([
        { "op": "create", "node": { "name": "Card", "type": "frame", "children": [text] } },
        { "op": "update", "id": "title", "props": { "text": "New" } },
        { "op": "create", "node": { "name": "Side", "type": "frame" } },
        { "op": "move", "id": "title", "parent": "side" },
        { "op": "delete", "id": "card" },
    ]);
    let (made, ops) = named(&empty(), ops);
    assert_eq!(made, ["card", "title", "side"]);
    let doc = json_of(&run(&empty(), ops).expect("applies"));
    assert_eq!(doc["nodes"]["side"]["children"], json!(["title"]));
    assert_eq!(doc["nodes"]["title"]["text"], "New");
}

#[test]
fn an_id_that_can_mean_an_old_layer_or_a_new_one_is_refused() {
    let doc = run(&empty(), create(frame("card", json!([])))).expect("creates");
    let new = |name: &str| json!({ "op": "create", "node": { "name": name, "type": "frame" } });
    let fill = json!({ "op": "update", "id": "card", "props": { "fill": "#FF0000" } });
    let into = json!({ "op": "create", "parent": "card", "node": text("label") });
    let refused = |doc: &Doc, mut ops: Value| name_layers(doc, &mut ops).expect_err("is unclear").to_string();
    for later in [
        fill.clone(),
        into.clone(),
        json!({ "op": "delete", "id": "card" }),
        json!({ "op": "move", "id": "card", "parent": null }),
    ] {
        let error = refused(&doc, json!([new("Other"), new("Card"), later]));
        assert!(
            error.starts_with("Operation 2: ") && error.contains("\"card\"") && error.contains("card-2"),
            "{error}"
        );
        assert!(error.contains("Give the new one an id"), "{error}");
    }
    let error = refused(&empty(), json!([new("Card"), new("Card"), into.clone()]));
    assert!(error.contains("card-2"), "two new ones: {error}");

    // These can only mean the old one, or the one that has this id in the same call.
    let itself = json!({ "op": "create", "parent": "card", "node": { "name": "Card", "type": "frame" } });
    let with_id = json!({ "op": "create", "node": frame("card", json!([])) });
    for (doc, ops) in [
        (&doc, json!([fill.clone(), into.clone(), new("Card")])),
        (&doc, json!([itself])),
        (&empty(), json!([with_id, new("Card"), into, fill])),
    ] {
        let (made, ops) = named(doc, ops);
        assert_eq!(made, ["card-2"]);
        run(doc, ops).expect("applies");
    }
}
