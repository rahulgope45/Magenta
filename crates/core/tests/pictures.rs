//! Pictures in frames: how they are read and written, and what the checks make of them.

use magenta_core::{Doc, Drawing, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn apply(doc: &Doc, ops: Value) -> Result<Doc, String> {
    let ops = parse_ops(ops).map_err(|e| e.to_string())?;
    apply_ops(doc, &ops).map_err(|e| e.to_string())
}

/// A page with a picture in it, or `more`, and pale words after it.
fn design(more: &Value) -> Result<Doc, String> {
    let mut photo = json!({ "id": "photo", "name": "Photo", "type": "frame" });
    photo
        .as_object_mut()
        .expect("an object")
        .extend(more.as_object().expect("an object").clone());
    apply(
        &Doc::empty("T").expect("has a name"),
        json!([
            { "op": "create", "node": { "id": "page", "name": "Page", "type": "frame", "fill": "#FFFFFF" } },
            { "op": "create", "parent": "page", "node": photo },
            { "op": "create", "parent": "page", "node": { "id": "t", "name": "Words", "type": "text", "text": "Hi", "color": "#DDDDDD" } },
        ]),
    )
}

fn photo(doc: &Doc) -> Value {
    let saved: Value = serde_json::from_str(&doc.to_json()).expect("is JSON");
    saved["nodes"]["photo"]["picture"].clone()
}

#[test]
fn a_frame_shows_the_middle_of_its_picture_unless_it_is_told_otherwise() {
    let doc = design(&json!({ "picture": { "file": "beach.jpg" } })).expect("applies");
    assert_eq!(
        photo(&doc),
        json!({ "file": "beach.jpg", "x": 0.5, "y": 0.5, "zoom": 1 })
    );

    let all = json!({ "file": "Beach at 6 (2).webp", "x": 0, "y": 1, "zoom": 2.5 });
    let doc = apply(
        &doc,
        json!([{ "op": "update", "id": "photo", "props": { "picture": all } }]),
    )
    .expect("applies");
    assert_eq!(photo(&doc), all);
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
    let read = serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes");
    assert_eq!(read["nodes"][0]["children"][0]["picture"], all);

    let removed = json!([{ "op": "update", "id": "photo", "props": { "picture": null } }]);
    assert_eq!(photo(&apply(&doc, removed).expect("applies")), Value::Null);
}

#[test]
fn wrong_pictures_are_refused_with_what_is_allowed() {
    for (picture, message) in [
        (json!({}), "picture: missing field `file`"),
        (json!("beach.jpg"), "an object with named properties"),
        (
            json!({ "file": "beach.jpg", "zoom": 0.5 }),
            "picture.zoom: 0.5 is not allowed; use a number from 1 to 10",
        ),
        (
            json!({ "file": "beach.jpg", "x": 1.5 }),
            "picture.x: 1.5 is not allowed; use a number from 0 to 1",
        ),
        (json!({ "file": "beach.jpg", "fit": "cover" }), "unknown field `fit`"),
        (
            json!({ "file": "../beach.jpg" }),
            "picture.file: \"../beach.jpg\" is not a picture; use the whole path of a file on this computer",
        ),
        (json!({ "file": "beach.gif" }), "\"beach.gif\" is not a picture"),
        (json!({ "file": ".jpg" }), "\".jpg\" is not a picture"),
        (json!({ "file": "a\u{0}.jpg" }), "is not a picture"),
    ] {
        let error = design(&json!({ "picture": picture })).expect_err("is wrong");
        assert!(error.contains(message), "{error}");
    }
    let text = json!([{ "op": "update", "id": "t", "props": { "picture": { "file": "beach.jpg" } } }]);
    let error = apply(&design(&json!({})).expect("applies"), text).expect_err("only frames");
    assert!(error.contains("picture"), "{error}");
}

/// The kinds of findings with their node, and the texts whose contrast is not known.
fn found(doc: &Doc, words: [f64; 4]) -> (Vec<String>, Value) {
    let mut drawn =
        json!({ "page": { "x": 0, "y": 0, "w": 800, "h": 600 }, "photo": { "x": 100, "y": 100, "w": 400, "h": 300 } });
    let [x, y, w, h] = words;
    drawn["t"] = json!({ "x": x, "y": y, "w": w, "h": h, "text": { "x": x, "w": w, "lines": 1, "lastWordAlone": false, "turned": false } });
    let drawing: Drawing = serde_json::from_value(drawn).expect("a drawing");
    let found = serde_json::to_value(doc.check(None, &drawing).expect("checks")).expect("serializes");
    let list = found["findings"].as_array().expect("a list").iter();
    let list = list.map(|f| {
        format!(
            "{} {}",
            f["check"].as_str().expect("a word"),
            f["id"].as_str().expect("an id")
        )
    });
    (list.collect(), found["contrastNotChecked"].clone())
}

#[test]
fn what_is_in_a_picture_behind_words_is_not_known() {
    let (on, beside) = ([150.0, 150.0, 80.0, 22.4], [600.0, 150.0, 80.0, 22.4]);
    // The fill is under the picture, so it says nothing.
    let doc = design(&json!({ "picture": { "file": "beach.jpg" }, "fill": "#FFFFFF" })).expect("applies");
    assert_eq!(found(&doc, on), (vec![], json!(["t"])));
    assert_eq!(found(&doc, beside), (vec!["contrast t".to_owned()], json!([])));

    let inside = json!([{ "op": "move", "id": "t", "parent": "photo" }]);
    let doc = apply(&doc, inside).expect("applies");
    assert_eq!(found(&doc, on), (vec![], json!(["t"])));
}

#[test]
fn a_picture_hides_words_as_a_fill_does() {
    let doc = design(&json!({ "picture": { "file": "beach.jpg" } })).expect("applies");
    let over = json!([{ "op": "move", "id": "photo", "parent": "page", "index": 1 }]);
    let doc = apply(&doc, over).expect("applies");
    assert_eq!(
        found(&doc, [150.0, 150.0, 80.0, 22.4]).0,
        ["overlap photo", "contrast t"]
    );
    assert_eq!(
        found(&doc, [450.0, 150.0, 80.0, 22.4]).0,
        ["overlap photo", "contrast t"]
    );
}
