//! Pages: canvases of their own in one design, with the same tokens and text styles.

use magenta_core::{Doc, Op, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn run(doc: &Doc, ops: Value) -> Result<Doc, String> {
    parse_ops(ops)
        .and_then(|ops| apply_ops(doc, &ops))
        .map_err(|e| e.to_string())
}

fn refused(doc: &Doc, ops: Value) -> String {
    run(doc, ops).expect_err("should be refused")
}

fn frame(id: &str, parent: Option<&str>) -> Value {
    json!({ "op": "create", "parent": parent, "node": { "id": id, "name": id, "type": "frame" } })
}

fn page(id: &str, page: Value) -> Value {
    json!({ "op": "set_page", "id": id, "page": page })
}

/// Each page with its name and what is at the top of it.
fn pages(doc: &Doc) -> Value {
    let doc = serde_json::to_value(doc).expect("serializes");
    let pages = doc["pages"].as_array().expect("a list").iter();
    pages
        .map(|page| json!([page["id"], page["name"], page["roots"]]))
        .collect()
}

/// "home" with "card" in it on the first page, and "cart" on the second.
fn shop() -> Doc {
    let ops = json!([
        frame("home", None),
        frame("card", Some("home")),
        page("checkout", json!({ "name": "Checkout" })),
        frame("cart", Some("checkout")),
    ]);
    run(&Doc::empty("Shop").expect("has a name"), ops).expect("valid")
}

#[test]
fn a_new_design_has_one_page() {
    let doc = Doc::empty("T").expect("has a name");
    assert_eq!(pages(&doc), json!([["page-1", "Page 1", []]]));
    let doc = run(&doc, json!([frame("a", None)])).expect("the only page is meant");
    assert_eq!(pages(&doc), json!([["page-1", "Page 1", ["a"]]]));
}

#[test]
fn pages_are_added_renamed_and_moved() {
    let doc = shop();
    assert_eq!(
        pages(&doc),
        json!([["page-1", "Page 1", ["home"]], ["checkout", "Checkout", ["cart"]]])
    );
    let doc = run(
        &doc,
        json!([
            page("page-1", json!({ "name": "Home" })),
            page("help", json!({ "name": "Help", "index": 0 })),
            page("page-1", json!({ "index": 9 })),
        ]),
    )
    .expect("valid");
    assert_eq!(
        pages(&doc),
        json!([
            ["help", "Help", []],
            ["checkout", "Checkout", ["cart"]],
            ["page-1", "Home", ["home"]]
        ])
    );
    // A page keeps its place when only its name changes.
    let doc = run(&doc, json!([page("checkout", json!({ "name": "Pay" }))])).expect("valid");
    assert_eq!(pages(&doc)[1][1], "Pay");
}

#[test]
fn a_deleted_page_takes_its_layers_with_it() {
    let doc = run(&shop(), json!([page("page-1", Value::Null)])).expect("valid");
    assert_eq!(pages(&doc), json!([["checkout", "Checkout", ["cart"]]]));
    assert!(!doc.contains("card") && doc.node_count() == 1);
    assert!(Doc::from_json(&doc.to_json()).is_ok());
}

#[test]
fn a_layer_moves_to_another_page_with_all_that_is_in_it() {
    let moved = |parent: Value| json!([{ "op": "move", "id": "home", "parent": parent, "index": 0 }]);
    let doc = run(&shop(), moved(json!("checkout"))).expect("valid");
    assert_eq!(
        pages(&doc),
        json!([["page-1", "Page 1", []], ["checkout", "Checkout", ["home", "cart"]]])
    );
    assert!(doc.contains("card"));
}

#[test]
fn a_page_is_named_when_there_are_several() {
    for op in [
        frame("new", None),
        json!({ "op": "move", "id": "card", "parent": null }),
    ] {
        let error = refused(&shop(), json!([op]));
        assert!(
            error.contains("page-1 (Page 1)") && error.contains("checkout (Checkout)"),
            "{error}"
        );
    }
    // Who knows which page is open puts it there.
    let mut ops = parse_ops(json!([frame("new", None), frame("in", Some("new"))])).expect("valid");
    let open = shop().pages()[1].id().clone();
    ops.iter_mut().for_each(|op: &mut Op| op.put_on(&open));
    let doc = apply_ops(&shop(), &ops).expect("applies");
    assert_eq!(pages(&doc)[1][2], json!(["cart", "new"]));
}

#[test]
fn says_what_is_wrong_with_a_page() {
    let only = Doc::empty("T").expect("has a name");
    let long = "a".repeat(101);
    for (doc, op, wanted) in [
        (&only, page("page-1", Value::Null), "at least one page"),
        (&shop(), page("gone", Value::Null), "No page \"gone\""),
        (&shop(), page("new", json!({})), "a new page needs a name"),
        (&shop(), page("new", json!({ "name": "" })), "name"),
        (&shop(), page("new", json!({ "name": null })), "name"),
        (&shop(), page("new", json!({ "name": long })), "100"),
        (&shop(), page("new", json!({ "name": "N", "title": "T" })), "title"),
        (&shop(), page("new", json!({ "name": "N", "index": -1 })), "-1"),
        (&shop(), page("card", json!({ "name": "N" })), "\"card\" is a frame"),
        (&shop(), json!({ "op": "set_page", "id": "new" }), "page"),
        (&shop(), frame("checkout", Some("home")), "already exists"),
        (&shop(), json!({ "op": "delete", "id": "checkout" }), "set_page"),
        (
            &shop(),
            json!({ "op": "update", "id": "checkout", "props": { "name": "N" } }),
            "set_page",
        ),
        (
            &shop(),
            json!({ "op": "move", "id": "checkout", "parent": "home" }),
            "set_page",
        ),
    ] {
        let error = refused(doc, json!([op]));
        assert!(error.contains(wanted), "{op}: {error}");
    }
    let many = (0..100)
        .map(|n| page(&format!("p{n}"), json!({ "name": "P" })))
        .collect();
    assert!(refused(&only, many).contains("at most 100 pages"));
}

/// Files from before there were pages have everything on one.
#[test]
fn an_older_file_opens_with_all_of_it_on_one_page() {
    let node = |id: &str| json!({ "id": id, "name": id, "type": "frame" });
    let old = json!({ "version": 8, "name": "T", "tokens": {}, "textStyles": {}, "roots": ["b", "a"], "nodes": { "a": node("a"), "b": node("b") } });
    let doc = Doc::from_json(&old.to_string()).expect("opens");
    assert_eq!(pages(&doc), json!([["page-1", "Page 1", ["b", "a"]]]));
    let new = serde_json::to_value(&doc).expect("serializes");
    assert_eq!((&new["version"], new.get("roots")), (&json!(15), None));
    assert_eq!(Doc::from_json(&doc.to_json()), Ok(doc));
    // A layer can have that id already.
    let old =
        json!({ "version": 8, "name": "T", "tokens": {}, "roots": ["page-1"], "nodes": { "page-1": node("page-1") } });
    let doc = Doc::from_json(&old.to_string()).expect("opens");
    assert_eq!(pages(&doc), json!([["page-1-2", "Page 1", ["page-1"]]]));
}

#[test]
fn a_file_with_damaged_pages_is_refused() {
    let file = |rest: Value| {
        let mut file = json!({ "version": 9, "name": "T", "tokens": {}, "nodes": { "a": { "id": "a", "name": "A", "type": "frame" } } });
        for (key, value) in rest.as_object().expect("an object") {
            file[key] = value.clone();
        }
        Doc::from_json(&file.to_string()).map_err(|e| e.to_string())
    };
    let page = |id: &str, roots: &[&str]| json!({ "id": id, "name": "P", "roots": roots });
    assert!(file(json!({ "pages": [page("p", &["a"]), page("q", &[])] })).is_ok());
    for (rest, wanted) in [
        (json!({}), "pages"),
        (json!({ "pages": [] }), "at least one page"),
        (json!({ "pages": [page("p", &["a"])], "roots": ["a"] }), "roots"),
        (json!({ "pages": [page("p", &["a"]), page("p", &[])] }), "\"p\""),
        (json!({ "pages": [page("a", &["a"])] }), "\"a\""),
        (
            json!({ "pages": [page("p", &["a"]), page("q", &["a"])] }),
            "\"a\" is in two places",
        ),
        (json!({ "pages": [page("p", &[])] }), "\"a\""),
        (
            json!({ "pages": [{ "id": "p", "name": "P", "roots": ["a"], "color": 1 }] }),
            "color",
        ),
        (json!({ "pages": [{ "id": "p", "name": "", "roots": ["a"] }] }), "name"),
    ] {
        let error = file(rest.clone()).expect_err("should be refused");
        assert!(error.contains(wanted), "{rest}: {error}");
    }
}

#[test]
fn an_agent_reads_one_page_and_the_names_of_all() {
    let doc = shop();
    let read = |part| serde_json::to_value(doc.outline(part, 10_000).expect("reads")).expect("serializes");
    let names = json!([{ "id": "page-1", "name": "Page 1" }, { "id": "checkout", "name": "Checkout" }]);
    let ids = |read: &Value| {
        read["nodes"]
            .as_array()
            .expect("a list")
            .iter()
            .map(|node| node["id"].clone())
            .collect::<Value>()
    };
    assert_eq!(
        (&read(Part::All)["pages"], ids(&read(Part::All))),
        (&names, json!(["home"]))
    );
    let second = read(Part::Node("checkout".into()));
    assert_eq!((&second["pages"], ids(&second)), (&names, json!(["cart"])));
    assert_eq!(ids(&read(Part::Node("card".into()))), json!(["card"]));
}

#[test]
fn one_page_can_be_taken_alone() {
    let doc = shop();
    let id = |place: usize| doc.pages()[place].id();
    let first = doc.only(id(0));
    assert_eq!((first.node_count(), first.contains("cart")), (2, false));
    assert_eq!(pages(&first), json!([["page-1", "Page 1", ["home"]]]));
    assert_eq!(doc.page_of("card").map(|page| page.id()), Some(id(0)));
    assert_eq!(doc.page_of("checkout").map(|page| page.id()), Some(id(1)));
    assert_eq!(doc.page_of("gone"), None);
}

/// Undo shows the page that it changed, unless that is the open one too.
#[test]
fn knows_which_page_changed() {
    let doc = shop();
    let open = doc.pages()[0].id();
    let after = |ops: Value| {
        let next = run(&doc, ops).expect("valid");
        next.page_changed(&doc, open).map(ToString::to_string)
    };
    let update = |id: &str| json!({ "op": "update", "id": id, "props": { "gap": 5 } });
    assert_eq!(after(json!([update("cart")])).as_deref(), Some("checkout"));
    assert_eq!(
        after(json!([update("cart"), update("card")])).as_deref(),
        Some("page-1")
    );
    assert_eq!(
        after(json!([page("new", json!({ "name": "N" }))])).as_deref(),
        Some("new")
    );
    // Nothing on a page looks different.
    for op in [
        page("checkout", json!({ "name": "N", "index": 0 })),
        page("checkout", Value::Null),
        json!({ "op": "set_token", "name": "a", "value": 1 }),
    ] {
        assert_eq!(after(json!([op])), None, "{op}");
    }
}
