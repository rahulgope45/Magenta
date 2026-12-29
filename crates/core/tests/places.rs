//! Where layers ended up, as an agent reads it.

use magenta_core::{Doc, Drawing, apply_ops, parse_ops};
use serde_json::{Value, json};

const ROOM: usize = 10_000;

/// A card in a column, with a title and a button in it.
fn page() -> (Doc, Drawing) {
    let node = |parent: Option<&str>, node: Value| json!({ "op": "create", "parent": parent, "node": node });
    let ops = json!([
        node(
            None,
            json!({ "id": "page", "name": "Page", "type": "frame", "layout": "column" })
        ),
        node(Some("page"), json!({ "id": "card", "name": "Card", "type": "frame" })),
        node(
            Some("card"),
            json!({ "id": "title", "name": "Title", "type": "text", "text": "Hi" })
        ),
        node(Some("page"), json!({ "id": "photo", "name": "Photo", "type": "frame" })),
        node(None, json!({ "id": "other", "name": "Other", "type": "frame" })),
    ]);
    let empty = Doc::empty("T").expect("has a name");
    let doc = apply_ops(&empty, &parse_ops(ops).expect("valid operations")).expect("applies");
    let drawn = |x: f64, place: [f64; 4]| json!({ "x": x, "y": 0, "w": place[2], "h": place[3], "place": place });
    let mut title = drawn(48.0, [23.96, 24.04, 100.0, 40.0]);
    title["text"] = json!({
        "x": 48, "w": 99, "lines": 1, "lastWordAlone": false,
        "letters": { "x": 2.04, "y": 10, "w": 95.5, "h": 22, "baseline": 30 },
    });
    let drawing = json!({
        "page": drawn(0.0, [0.0, 0.0, 400.0, 300.0]),
        "card": drawn(24.0, [24.0, 24.0, 352.0, 88.25]),
        "title": title,
        "other": drawn(500.0, [500.0, -0.01, 10.0, 10.0]),
        "photo": drawn(24.0, [24.0, 130.0, 352.0, 100.0]),
    });
    (doc, serde_json::from_value(drawing).expect("a drawing"))
}

fn places(node: Option<&str>, room: usize) -> Value {
    let nodes: Vec<String> = node.map(str::to_owned).into_iter().collect();
    let (doc, drawing) = page();
    serde_json::to_value(doc.places(&nodes, &drawing, room).expect("has places")).expect("serializes")
}

/// `x` and `y` are in the frame around it, so that they fit in an operation.
#[test]
fn a_place_is_as_operations_have_it() {
    assert_eq!(
        places(None, ROOM),
        json!({
            "layers": {
                "page": [0, 0, 400, 300], "other": [500, 0, 10, 10], "card": [24, 24, 352, 88.3], "photo": [24, 130, 352, 100],
                "title": [24, 24, 100, 40],
            },
            // In the same frame as the text, so that they can be compared with what is next to it.
            "letters": { "title": { "x": 26, "y": 34, "w": 95.5, "h": 22, "baseline": 54 } },
        })
    );
}

/// Turned letters stand on a line from top to bottom, which has no height.
#[test]
fn turned_letters_have_no_baseline() {
    let (doc, mut drawing) = page();
    let written = drawing.get_mut("title").and_then(|title| title.text.as_mut());
    let letters = json!({ "x": 2, "y": 10, "w": 22, "h": 95 });
    written.expect("is a text").letters = Some(serde_json::from_value(letters).expect("letters"));
    let places = serde_json::to_value(doc.places(&[], &drawing, ROOM).expect("has places")).expect("serializes");
    assert_eq!(
        places["letters"]["title"],
        json!({ "x": 26, "y": 34, "w": 22, "h": 95 })
    );
}

#[test]
fn only_what_was_asked_for_has_a_place() {
    let card = places(Some("card"), ROOM);
    assert_eq!(
        card["layers"],
        json!({ "card": [24, 24, 352, 88.3], "title": [24, 24, 100, 40] })
    );
    let photo = places(Some("photo"), ROOM);
    assert_eq!(photo, json!({ "layers": { "photo": [24, 130, 352, 100] } }));
    let (doc, drawing) = page();
    assert!(doc.places(&["nothing".to_owned()], &drawing, ROOM).is_err());
}

#[test]
fn the_deepest_are_left_out_first_and_counted() {
    let few = places(None, 60);
    assert_eq!(
        few["layers"],
        json!({ "page": [0, 0, 400, 300], "other": [500, 0, 10, 10] })
    );
    assert_eq!((&few["layersNotShown"], few.get("letters")), (&json!(3), None));
}

/// Such as one in a frame that was not drawn.
#[test]
fn what_was_not_drawn_has_no_place() {
    let (doc, mut drawing) = page();
    drawing.remove("title");
    let all = serde_json::to_value(doc.places(&[], &drawing, ROOM).expect("has places")).expect("serializes");
    assert_eq!((all["layers"].get("title"), all.get("layersNotShown")), (None, None));
}

#[test]
fn several_parts_are_listed_once_each() {
    let (doc, drawing) = page();
    let parts = ["photo", "card", "title"].map(str::to_owned);
    let all = serde_json::to_value(doc.places(&parts, &drawing, ROOM).expect("has places")).expect("serializes");
    let ids: Vec<&String> = all["layers"].as_object().expect("is an object").keys().collect();
    assert_eq!(ids, ["card", "photo", "title"]);
    let text = serde_json::to_string(&doc.places(&parts, &drawing, ROOM).expect("has places")).expect("serializes");
    assert_eq!(text.matches("\"title\":").count(), 2, "its box and its letters: {text}");
}
