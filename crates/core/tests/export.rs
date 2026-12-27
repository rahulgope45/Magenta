//! Which part of the design goes into an exported file, and how large a picture can be.

use magenta_core::{Area, Doc, Drawing, apply_ops, parse_ops};
use serde_json::{Value, json};
use std::collections::BTreeMap;

fn build(ops: Value) -> Doc {
    let doc = Doc::empty("Untitled").expect("has a name");
    apply_ops(&doc, &parse_ops(ops).expect("parses")).expect("applies")
}

fn frame(id: &str, parent: Option<&str>, more: Value) -> Value {
    let mut node = json!({ "id": id, "name": id, "type": "frame", "w": 100, "h": 100 });
    let Value::Object(more) = more else {
        panic!("not an object: {more}")
    };
    node.as_object_mut().expect("is an object").extend(more);
    json!({ "op": "create", "parent": parent, "node": node })
}

fn drawn(boxes: &[(&str, [f64; 4])]) -> Drawing {
    let boxes = boxes.iter().map(|(id, [x, y, w, h])| {
        (
            (*id).to_owned(),
            json!({ "x": x, "y": y, "w": w, "h": h, "text": null }),
        )
    });
    serde_json::from_value(Value::Object(boxes.collect())).expect("a drawing")
}

fn sides(area: Area) -> [f64; 4] {
    [area.x, area.y, area.w, area.h]
}

#[test]
fn a_page_is_exported_at_exactly_its_own_size() {
    let doc = build(json!([frame("page", None, json!({}))]));
    // WebKit paints a box on whole pixels, so the picture has to be of those.
    let drawing = drawn(&[("page", [10.4, 20.0, 390.0, 844.0])]);
    let area = doc.exported(Some("page"), &drawing, &BTreeMap::new()).expect("exports");
    assert_eq!(sides(area), [10.0, 20.0, 390.0, 844.0]);
    let crop = area.picture(2).expect("fits");
    assert_eq!((crop.x, crop.w, crop.scale), (10.0, 390.0, 2.0));
}

#[test]
fn a_turned_layer_is_exported_with_all_of_its_corners() {
    let doc = build(json!([
        frame("page", None, json!({ "rotation": 45 })),
        frame("card", Some("page"), json!({})),
    ]));
    let drawing = drawn(&[
        ("page", [-20.7, -20.7, 141.4, 141.4]),
        ("card", [-20.7, 0.2, 141.6, 50.0]),
    ]);
    let area = doc.exported(None, &drawing, &BTreeMap::new()).expect("exports");
    assert_eq!(sides(area), [-21.0, -21.0, 142.0, 142.0]);
}

#[test]
fn what_is_cut_off_by_a_frame_that_nobody_sees_is_not_exported() {
    let doc = build(json!([
        frame("page", None, json!({ "clip": true })),
        frame("next", Some("page"), json!({ "clip": true })),
        frame("photo", Some("next"), json!({})),
    ]));
    let drawing = drawn(&[
        ("page", [0.0, 0.0, 390.0, 200.0]),
        ("next", [395.0, 20.0, 200.0, 100.0]),
        ("photo", [395.0, 20.0, 300.0, 100.0]),
    ]);
    // Only the shadow of the next card is on the page.
    let beyond = BTreeMap::from([("next".to_owned(), [24.0; 4])]);
    let area = doc.exported(Some("page"), &drawing, &beyond).expect("exports");
    assert_eq!(sides(area), [0.0, 0.0, 390.0, 200.0]);
}

#[test]
fn a_shadow_and_a_blur_are_exported_too_but_not_what_the_page_cuts_off() {
    let doc = build(json!([
        frame("page", None, json!({ "clip": true })),
        frame("card", Some("page"), json!({ "blur": 5 })),
    ]));
    let drawing = drawn(&[("page", [0.0, 0.0, 200.0, 200.0]), ("card", [50.0, 50.0, 120.0, 100.0])]);
    let beyond = BTreeMap::from([("card".to_owned(), [20.0, 0.0, 20.0, 30.5])]);
    let of = |id| sides(doc.exported(id, &drawing, &beyond).expect("exports"));
    assert_eq!(of(Some("card")), [20.0, 40.0, 180.0, 151.0]);
    assert_eq!(of(None), [0.0, 0.0, 200.0, 200.0]);
}

#[test]
fn a_picture_that_is_too_large_says_which_size_fits() {
    let area = |w, h| Area { x: 0.0, y: 0.0, w, h };
    assert!(area(1920.0, 1080.0).picture(4).is_ok(), "a desktop page");
    let long = area(1440.0, 6000.0).picture(4).expect_err("138 megapixels");
    assert_eq!(
        long,
        "At 4x this is 5760 x 24000 pixels, which is too large. Choose 2x."
    );
    // WebKit cannot draw a longer side, however narrow the picture is.
    assert!(
        area(10.0, 12_000.0)
            .picture(3)
            .expect_err("too high")
            .ends_with("Choose 2x.")
    );
    let huge = area(20_000.0, 20_000.0).picture(1).expect_err("400 megapixels");
    assert!(
        huge.contains("Export one layer at a time, or everything as SVG"),
        "{huge}"
    );
}

#[test]
fn a_layer_that_cannot_be_seen_is_not_exported() {
    let doc = build(json!([frame("page", None, json!({ "opacity": 0 }))]));
    let drawing = drawn(&[("page", [0.0, 0.0, 10.0, 10.0])]);
    let error = doc.exported(None, &drawing, &BTreeMap::new()).expect_err("nothing");
    assert!(error.to_string().contains("nothing to see"), "{error}");
}
