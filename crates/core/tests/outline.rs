//! A design as an agent reads it: nested, without defaults, and never too long.

use magenta_core::{Doc, Part, apply_ops, parse_json, parse_ops};
use serde_json::{Value, json};

const PLENTY: usize = 40_000;

fn build(ops: Value) -> Doc {
    let ops = parse_ops(ops).expect("valid operations");
    apply_ops(&Doc::empty("T").expect("has a name"), &ops).expect("applies")
}

fn frame(id: &str, parent: Option<&str>) -> Value {
    json!({ "op": "create", "parent": parent, "node": { "id": id, "name": id, "type": "frame" } })
}

/// The text is measured as well as read, because its length is the point.
fn read(doc: &Doc, part: Part, limit: usize) -> (Value, usize) {
    let text = serde_json::to_string(&doc.outline(part, limit).expect("reads")).expect("serializes");
    (parse_json(&text).expect("no property twice"), text.chars().count())
}

/// `width` frames at each of three levels: "a0", "a0-1", "a0-1-2".
fn wide(width: usize) -> Doc {
    let mut ops = Vec::new();
    for a in 0..width {
        ops.push(frame(&format!("a{a}"), None));
        for b in 0..width {
            ops.push(frame(&format!("a{a}-{b}"), Some(&format!("a{a}"))));
            for c in 0..width {
                ops.push(frame(&format!("a{a}-{b}-{c}"), Some(&format!("a{a}-{b}"))));
            }
        }
    }
    build(Value::Array(ops))
}

/// Every id shown with its depth, and every id listed as not shown.
fn collect(list: &Value, depth: usize, shown: &mut Vec<(String, usize)>, hidden: &mut Vec<(String, usize)>) {
    let mut left_out = |holder: &Value, depth: usize| {
        for id in holder["notShown"]["ids"].as_array().into_iter().flatten() {
            hidden.push((id.as_str().expect("an id").to_owned(), depth));
        }
    };
    left_out(list, depth);
    for node in list["nodes"]
        .as_array()
        .or(list["children"].as_array())
        .into_iter()
        .flatten()
    {
        shown.push((node["id"].as_str().expect("an id").to_owned(), depth));
        collect(node, depth + 1, shown, hidden);
    }
}

#[test]
fn nests_nodes_in_order_and_leaves_out_defaults() {
    let doc = build(json!([
        { "op": "set_token", "name": "brand", "value": "#D6006C" },
        { "op": "create", "node": { "id": "card", "name": "Card", "type": "frame", "layout": "row", "gap": 0, "fill": "$brand" } },
        { "op": "create", "parent": "card", "node": { "id": "b", "name": "B", "type": "text", "text": "", "size": 16 } },
        { "op": "create", "parent": "card", "index": 0, "node": { "id": "a", "name": "A", "type": "text", "text": "Hi", "size": 20 } },
    ]));
    assert_eq!(
        read(&doc, Part::All, PLENTY).0,
        json!({
            "tokens": { "brand": "#D6006C" },
            "textStyles": {},
            "pages": [{ "id": "page-1", "name": "Page 1" }],
            "nodes": [{ "id": "card", "type": "frame", "name": "Card", "layout": "row", "fill": "$brand", "children": [
                { "id": "a", "type": "text", "name": "A", "text": "Hi", "size": 20 },
                { "id": "b", "type": "text", "name": "B", "text": "" },
            ] }],
        })
    );
}

#[test]
fn an_empty_design_reads_as_one() {
    assert_eq!(
        read(
            &build(json!([frame("a", None), { "op": "delete", "id": "a" }])),
            Part::All,
            PLENTY
        )
        .0,
        json!({ "tokens": {}, "textStyles": {}, "pages": [{ "id": "page-1", "name": "Page 1" }], "nodes": [] })
    );
}

#[test]
fn reads_one_node_with_what_is_in_it() {
    let doc = wide(3);
    let (one, _) = read(&doc, Part::Node("a1-2".into()), PLENTY);
    assert_eq!(one["nodes"].as_array().expect("a list").len(), 1);
    assert_eq!(one["nodes"][0]["id"], "a1-2");
    assert_eq!(one["nodes"][0]["children"][2]["id"], "a1-2-2");
    for missing in ["nope", "not an id!"] {
        let error = doc
            .outline(Part::Node(missing.into()), PLENTY)
            .expect_err("no such node")
            .to_string();
        assert!(error.contains(missing), "{error}");
    }
}

#[test]
fn shows_upper_levels_first_and_says_what_is_left_out() {
    let doc = wide(7);
    let total = 7 + 49 + 343;
    assert_eq!(doc.node_count(), total);
    for limit in [300, 700, 2_000, 5_000, 10_000] {
        let (outline, length) = read(&doc, Part::All, limit);
        assert!(length <= limit, "{length} characters, at most {limit}");
        let (mut shown, mut hidden) = (Vec::new(), Vec::new());
        collect(&outline, 0, &mut shown, &mut hidden);
        assert!(!hidden.is_empty(), "{limit} is too little for everything");
        let deepest = shown.iter().map(|(_, depth)| *depth).max().unwrap_or(0);
        assert!(
            hidden.iter().all(|(_, depth)| *depth >= deepest),
            "a level is shown before the next one starts"
        );
        // What is neither shown nor listed is inside something that is listed.
        for (id, _) in &hidden {
            let (one, _) = read(&doc, Part::Node(id.into()), PLENTY);
            collect(&one, 0, &mut shown, &mut Vec::new());
        }
        let mut ids: Vec<_> = shown.into_iter().map(|(id, _)| id).collect();
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), total, "everything can be reached");
    }
    let (all, _) = read(&doc, Part::All, 100_000);
    assert!(!all.to_string().contains("notShown"));
}

#[test]
fn a_long_list_of_siblings_is_counted_and_its_first_100_named() {
    let mut nodes = serde_json::Map::new();
    let ids: Vec<String> = (0..5_000).map(|i| format!("node-with-a-rather-long-id-{i}")).collect();
    for id in &ids {
        nodes.insert(id.clone(), json!({ "id": id, "name": "N", "type": "frame" }));
    }
    let doc = json!({ "version": 1, "name": "T", "tokens": {}, "roots": ids, "nodes": nodes });
    let doc = Doc::from_json(&doc.to_string()).expect("valid");
    let (outline, length) = read(&doc, Part::All, PLENTY);
    assert!(length <= PLENTY, "{length}");
    let shown = outline["nodes"].as_array().expect("a list").len();
    assert!(shown > 100, "uses the room there is: {shown}");
    assert_eq!(outline["notShown"]["count"], 5_000 - shown);
    assert_eq!(outline["notShown"]["ids"].as_array().expect("a list").len(), 100);
    assert_eq!(outline["notShown"]["ids"][0], ids[shown]);
}

/// Otherwise nobody could read it.
#[test]
fn a_node_asked_for_is_shown_even_when_it_is_too_long() {
    let long = "word ".repeat(500);
    let doc = build(json!([{ "op": "create", "node": { "id": "t", "name": "T", "type": "text", "text": long } }]));
    assert_eq!(
        read(&doc, Part::All, 1_000).0["notShown"],
        json!({ "count": 1, "ids": ["t"] })
    );
    assert_eq!(read(&doc, Part::Node("t".into()), 1_000).0["nodes"][0]["text"], long);
}

#[test]
fn json_with_a_property_twice_is_refused_by_name() {
    let error = parse_json(r#"{ "ops": [{ "op": "update", "props": { "gap": 1, "gap": 2 } }] }"#)
        .expect_err("twice")
        .to_string();
    assert!(error.contains("gap"), "{error}");
    assert_eq!(parse_json("[1, null]").expect("fine"), json!([1, null]));
}

/// Writing it calls itself for every level, on a thread with a small stack.
#[test]
fn the_deepest_design_allowed_can_be_read() {
    let id = |level: usize| format!("n{level}");
    let ops = (0..500).map(|level| frame(&id(level), level.checked_sub(1).map(id).as_deref()));
    let doc = build(ops.collect());
    let text = serde_json::to_string(&doc.outline(Part::All, PLENTY).expect("reads")).expect("serializes");
    assert_eq!(text.matches("\"type\"").count(), 500);
    assert!(
        text.find("\"n0\"") < text.find("\"n1\""),
        "a frame's id comes before what is in it"
    );
}

/// Only 100 ids are named, so the rest need another way in.
#[test]
fn a_long_list_can_be_read_to_its_end() {
    let path = "M0 0".repeat(400);
    let icon = |i: usize| json!({ "op": "create", "parent": "icons", "node": { "id": format!("i{i}"), "name": "I", "type": "vector", "viewBox": [0, 0, 1, 1], "path": path } });
    let mut ops = vec![frame("icons", None)];
    ops.extend((0..300).map(icon));
    ops.push(frame("last", None));
    let doc = build(Value::Array(ops));

    let (outline, _) = read(&doc, Part::Node("icons".into()), PLENTY);
    let mut list = outline["nodes"][0]["children"].as_array().expect("some").clone();
    let mut left = outline["nodes"][0]["notShown"]["count"].as_u64().expect("not all");
    let mut calls = 1;
    while left > 0 {
        let last = list.last().expect("some")["id"].as_str().expect("an id").to_owned();
        let (next, length) = read(&doc, Part::After(last), PLENTY);
        assert!(length <= PLENTY, "{length}");
        list.extend(next["nodes"].as_array().expect("a list").iter().cloned());
        left = next["notShown"]["count"].as_u64().unwrap_or(0);
        calls += 1;
    }
    let ids: Vec<_> = list
        .iter()
        .map(|node| node["id"].as_str().expect("an id").to_owned())
        .collect();
    assert_eq!(
        ids,
        (0..300).map(|i| format!("i{i}")).collect::<Vec<_>>(),
        "in order, none twice"
    );
    assert!(calls < 20, "{calls}");

    // At the top level too, and nothing comes after the last one.
    assert_eq!(
        read(&doc, Part::After("icons".into()), PLENTY).0["nodes"][0]["id"],
        "last"
    );
    assert_eq!(read(&doc, Part::After("last".into()), PLENTY).0["nodes"], json!([]));
    // One that is too long is shown all the same, or there would be no way past it.
    assert_eq!(read(&doc, Part::After("i0".into()), 500).0["nodes"][0]["id"], "i1");
    let error = doc
        .outline(Part::After("nope".into()), PLENTY)
        .expect_err("no such node")
        .to_string();
    assert!(error.contains("nope"), "{error}");
}
