//! Pictures in frames: how they are read and written, and what the checks make of them.

use magenta_core::{Check, Doc, Drawing, Part, apply_ops, parse_ops};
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
        json!({ "file": "beach.jpg", "x": 0.5, "y": 0.5, "zoom": 1, "brightness": 1, "contrast": 1, "grayscale": 0 })
    );

    let all = json!({ "file": "Beach at 6 (2).webp", "x": 0, "y": 1, "zoom": 2.5, "brightness": 1.1, "contrast": 1.3, "grayscale": 1 });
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
        (
            json!({ "file": "beach.jpg", "brightness": -0.1 }),
            "picture.brightness: -0.1 is not allowed; use a number from 0 to 4",
        ),
        (
            json!({ "file": "beach.jpg", "contrast": 4.5 }),
            "picture.contrast: 4.5 is not allowed; use a number from 0 to 4",
        ),
        (
            json!({ "file": "beach.jpg", "grayscale": 2 }),
            "picture.grayscale: 2 is not allowed; use a number from 0 to 1",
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
    let found = serde_json::to_value(doc.check(&[], &drawing).expect("checks")).expect("serializes");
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

/// Checks a design with what a picture without its words has behind them: a share of the pixels in the first color, and
/// the rest in the second.
fn on_pixels(doc: &Doc, words: [f64; 4], share: usize, [first, second]: [[u8; 3]; 2]) -> (Vec<String>, Value) {
    let [x, y, w, h] = words;
    let drawing: Drawing = serde_json::from_value(json!({
        "page": { "x": 0, "y": 0, "w": 800, "h": 600 }, "photo": { "x": 100, "y": 100, "w": 400, "h": 300 },
        "t": { "x": x, "y": y, "w": w, "h": h, "text": { "x": x, "w": w, "lines": 1, "lastWordAlone": false, "turned": false } },
    }))
    .expect("a drawing");
    let mut findings = doc.check(&[], &drawing).expect("checks");
    let hidden = findings.unclear();
    doc.check_on_picture(&mut findings, &drawing, &hidden, |area, _| {
        assert_eq!((area.x, area.y, area.w), (x, y, w), "only what is behind the words");
        (0..100).map(|i| if i < share { first } else { second }).collect()
    });
    let contrast = findings.findings.iter().filter(|f| f.check == Check::Contrast);
    let messages = contrast.map(|f| f.message.clone()).collect();
    let left = serde_json::to_value(findings).expect("serializes")["contrastNotChecked"].clone();
    (messages, left)
}

const DARK: [u8; 3] = [20, 30, 40];
const PALE: [u8; 3] = [230, 230, 220];
const ON_PHOTO: [f64; 4] = [150.0, 150.0, 80.0, 22.4];

#[test]
fn words_on_a_picture_are_compared_with_what_is_really_there() {
    let doc = design(&json!({ "picture": { "file": "beach.jpg" } })).expect("applies");
    assert_eq!(on_pixels(&doc, ON_PHOTO, 100, [DARK, PALE]), (vec![], json!([])));
    // A thin bright line behind the words is no trouble.
    assert_eq!(on_pixels(&doc, ON_PHOTO, 85, [DARK, PALE]), (vec![], json!([])));
    let (messages, left) = on_pixels(&doc, ON_PHOTO, 40, [DARK, PALE]);
    assert_eq!(
        messages,
        ["\"Words\" is hard to read: 60% of what is behind it has a contrast below 4.5 with #DDDDDD, such as #E6E6DC."]
    );
    assert_eq!(left, json!([]));
}

#[test]
fn large_words_need_less_contrast_on_a_picture_too() {
    // 4.04 with #DDDDDD.
    let grey = [105, 105, 105];
    let doc = design(&json!({ "picture": { "file": "beach.jpg" } })).expect("applies");
    assert_eq!(on_pixels(&doc, ON_PHOTO, 100, [grey, grey]).0.len(), 1);
    let large = json!([{ "op": "update", "id": "t", "props": { "size": 30 } }]);
    let doc = apply(&doc, large).expect("applies");
    assert_eq!(on_pixels(&doc, ON_PHOTO, 100, [grey, grey]).0.len(), 0);
}

#[test]
fn words_that_can_be_seen_through_are_paler_on_a_picture() {
    let doc = design(&json!({ "picture": { "file": "beach.jpg" } })).expect("applies");
    let faint = json!([{ "op": "update", "id": "t", "props": { "opacity": 0.3 } }]);
    let doc = apply(&doc, faint).expect("applies");
    assert_eq!(on_pixels(&doc, ON_PHOTO, 100, [DARK, DARK]).0.len(), 1);
}

/// It fades the words together with what is behind them in the frame, and the picture shows only the result.
#[test]
fn words_in_a_frame_that_can_be_seen_through_stay_unclear() {
    let faded = json!({ "picture": { "file": "beach.jpg" }, "opacity": 0.6 });
    let inside = json!([{ "op": "move", "id": "t", "parent": "photo" }]);
    let doc = apply(&design(&faded).expect("applies"), inside).expect("applies");
    let grey = [108, 108, 108];
    assert_eq!(on_pixels(&doc, ON_PHOTO, 100, [grey, grey]), (vec![], json!(["t"])));
}

#[test]
fn a_picture_does_not_help_with_words_that_mix_or_are_not_in_it() {
    let doc = design(&json!({ "picture": { "file": "beach.jpg" } })).expect("applies");
    for props in [json!({ "blend": "screen" }), json!({ "blur": 2 })] {
        let doc = apply(&doc, json!([{ "op": "update", "id": "t", "props": props }])).expect("applies");
        assert_eq!(on_pixels(&doc, ON_PHOTO, 100, [PALE, PALE]), (vec![], json!(["t"])));
    }
    let drawing: Drawing = serde_json::from_value(json!({
        "photo": { "x": 100, "y": 100, "w": 400, "h": 300 },
        "t": { "x": 150, "y": 150, "w": 80, "h": 22, "text": { "x": 150, "w": 80, "lines": 1, "lastWordAlone": false } },
    }))
    .expect("a drawing");
    let mut findings = doc.check(&[], &drawing).expect("checks");
    let before = findings.clone();
    let hidden = findings.unclear();
    doc.check_on_picture(&mut findings, &drawing, &hidden, |_, _| Vec::new());
    assert_eq!(findings, before);
}

/// Someone drew it by hand, and an agent that makes the photo lighter seldom thinks of it.
#[test]
fn the_part_in_front_stays_until_the_photo_is_another_one_or_it_is_removed() {
    let front = json!({ "path": "M0 0h1v1z", "viewBox": [0, 0, 200, 100] });
    let doc = design(&json!({ "picture": { "file": "beach.jpg", "front": front } })).expect("applies");
    let with = |doc: &Doc, picture: Value| {
        let update = json!([{ "op": "update", "id": "photo", "props": { "picture": picture } }]);
        apply(doc, update)
    };
    let lighter = with(&doc, json!({ "file": "beach.jpg", "brightness": 1.2 })).expect("applies");
    assert_eq!(photo(&lighter)["front"], front);
    assert_eq!(photo(&lighter)["brightness"], 1.2);

    let other = json!({ "path": "M0 0h2v2z", "viewBox": [0, 0, 200, 100] });
    let changed = with(&doc, json!({ "file": "beach.jpg", "front": other })).expect("applies");
    assert_eq!(photo(&changed)["front"], other);
    let removed = with(&doc, json!({ "file": "beach.jpg", "front": null })).expect("applies");
    assert_eq!(photo(&removed).get("front"), None);
    let forest = with(&doc, json!({ "file": "forest.jpg" })).expect("applies");
    assert_eq!(photo(&forest).get("front"), None);
    // Without a file it is still not a picture.
    let error = with(&doc, json!({ "brightness": 1.2 })).expect_err("has no file");
    assert!(error.contains("missing field `file`"), "{error}");
}

/// A word in the frame of a photo, 200 x 40 px large, of which the part in front covers `covered`.
fn behind_someone(covered: &Value, props: &Value) -> (Doc, Drawing) {
    let front = json!({ "path": "M0 0h1v1z", "viewBox": [0, 0, 400, 300] });
    let doc = design(&json!({ "picture": { "file": "beach.jpg", "front": front } })).expect("applies");
    let inside = json!([
        { "op": "move", "id": "t", "parent": "photo" },
        { "op": "update", "id": "t", "props": { "size": 40, "lineHeight": 1 } },
        { "op": "update", "id": "t", "props": props },
    ]);
    let drawing = json!({
        "page": { "x": 0, "y": 0, "w": 800, "h": 600 }, "photo": { "x": 100, "y": 100, "w": 400, "h": 300 },
        "t": { "x": 150, "y": 150, "w": 200, "h": 40, "text": { "x": 150, "w": 200, "lines": 1, "lastWordAlone": false, "covered": covered } },
    });
    let drawing = serde_json::from_value(drawing).expect("a drawing");
    (apply(&doc, inside).expect("applies"), drawing)
}

#[test]
fn what_covers_a_word_is_not_what_is_behind_it() {
    let (doc, drawing) = behind_someone(&json!([[150, 150, 80, 40]]), &json!({}));
    let mut findings = doc.check(&[], &drawing).expect("checks");
    assert_eq!(findings.findings, [], "a word may run behind someone");
    let hidden = findings.unclear();
    doc.check_on_picture(&mut findings, &drawing, &hidden, |area, without| {
        assert_eq!((area.x, area.w), (150.0, 200.0));
        let sides = without.iter().map(|area| (area.x, area.y, area.w, area.h));
        assert_eq!(sides.collect::<Vec<_>>(), [(150.0, 150.0, 80.0, 40.0)]);
        vec![DARK; 100]
    });
    assert_eq!((findings.findings.len(), findings.unclear().len()), (0, 0));
}

#[test]
fn a_word_that_is_nearly_all_covered_is_found() {
    let found = |covered: Value, props: Value| {
        let (doc, drawing) = behind_someone(&covered, &props);
        let findings = doc.check(&[], &drawing).expect("checks");
        let messages: Vec<String> = findings.findings.iter().map(|f| f.message.clone()).collect();
        (messages, findings.unclear().len(), findings.intended)
    };
    let message = |percent: u8| {
        format!("The part of \"Photo\" (photo) that is in front covers {percent}% of the text \"Words\".")
    };
    // Its color is no question then.
    let most = json!([[150, 150, 200, 20], [150, 170, 120, 20]]);
    assert_eq!(found(most.clone(), json!({})), (vec![message(80)], 0, 0));
    // Only where the letters are, and not what else is covered.
    assert_eq!(found(json!([[0, 0, 900, 900]]), json!({})), (vec![message(100)], 0, 0));
    assert_eq!(found(json!([[150, 150, 140, 40]]), json!({})), (vec![], 1, 0));
    assert_eq!(found(most, json!({ "intended": ["overlap"] })), (vec![], 0, 1));
}
