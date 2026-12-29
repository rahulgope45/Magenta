//! Blur, blending and rotation: how they are read and written, and the checks on a design with them.

use magenta_core::{Crop, Doc, Drawing, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn apply(doc: &Doc, ops: Value) -> Result<Doc, String> {
    let ops = parse_ops(ops).map_err(|e| e.to_string())?;
    apply_ops(doc, &ops).map_err(|e| e.to_string())
}

/// Nodes as `[type, id, parent, properties]`.
fn design(nodes: &[(&str, &str, Option<&str>, Value)]) -> Result<Doc, String> {
    let create = |(kind, id, parent, more): &(&str, &str, Option<&str>, Value)| {
        let mut node = json!({ "id": id, "name": id, "type": kind });
        match *kind {
            "text" => node["text"] = json!("Some words"),
            "vector" => {
                node["viewBox"] = json!([0, 0, 24, 24]);
                node["path"] = json!("M0 0h24v24z");
            }
            _ => {}
        }
        let more = more.as_object().expect("an object").clone();
        node.as_object_mut().expect("an object").extend(more);
        json!({ "op": "create", "parent": parent, "node": node })
    };
    apply(
        &Doc::empty("T").expect("has a name"),
        nodes.iter().map(create).collect(),
    )
}

/// Boxes as `(id, [x, y, w, h])`. A text fills its box with one line.
fn drawn(doc: &Doc, boxes: &[(&str, [f64; 4])], turned: bool) -> Drawing {
    let saved: Value = serde_json::from_str(&doc.to_json()).expect("is JSON");
    let all = boxes.iter().map(|(id, [x, y, w, h])| {
        let text = (saved["nodes"][id]["type"] == "text")
            .then(|| json!({ "x": x, "w": w, "lines": 1, "lastWordAlone": false, "turned": turned }));
        (
            (*id).to_owned(),
            json!({ "x": x, "y": y, "w": w, "h": h, "text": text }),
        )
    });
    serde_json::from_value(Value::Object(all.collect())).expect("a drawing")
}

/// The kinds of findings with their node, and the texts whose contrast is not known.
fn found(doc: &Doc, drawing: &Drawing) -> (Vec<String>, Value) {
    let found = serde_json::to_value(doc.check(&[], drawing).expect("checks")).expect("serializes");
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

const NONE: [&str; 0] = [];

#[test]
fn every_kind_of_layer_has_them_and_an_agent_reads_only_what_was_set() {
    let set = json!({ "blur": 12, "blend": "plus-lighter", "rotation": -30.5 });
    for kind in ["frame", "text", "vector"] {
        let plain = design(&[(kind, "a", None, json!({}))]).expect("applies");
        let saved: Value = serde_json::from_str(&plain.to_json()).expect("is JSON");
        let node = &saved["nodes"]["a"];
        assert_eq!(
            (&node["blur"], &node["blend"], &node["rotation"]),
            (&json!(0), &json!("normal"), &json!(0))
        );

        let doc = design(&[(kind, "a", None, set.clone())]).expect("applies");
        assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
        let read =
            |doc: &Doc| serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes");
        for (name, value) in set.as_object().expect("an object") {
            assert_eq!(&read(&doc)["nodes"][0][name], value, "{kind}.{name}");
            assert_eq!(read(&plain)["nodes"][0].get(name), None, "{kind}.{name}");
        }
    }
}

#[test]
fn wrong_values_are_refused_with_what_is_allowed() {
    for (props, message) in [
        (
            json!({ "blur": 201 }),
            "blur: 201 is not allowed; use a number from 0 to 200",
        ),
        (json!({ "blur": -1 }), "blur: -1 is not allowed"),
        (
            json!({ "blend": "darken" }),
            "`normal`, `multiply`, `screen`, `overlay`, `plus-lighter`",
        ),
        (json!({ "rotation": "45deg" }), "rotation: \"45deg\" is not a number"),
    ] {
        let error = design(&[("frame", "a", None, props)]).expect_err("is wrong");
        assert!(error.contains(message), "{error}");
    }
}

#[test]
fn a_file_of_version_3_opens_and_is_saved_as_the_newest() {
    let old = json!({ "version": 3, "name": "T", "tokens": {}, "textStyles": {}, "roots": ["a"], "nodes": {
        "a": { "id": "a", "name": "A", "type": "frame", "children": [] },
    } });
    let doc = Doc::from_json(&old.to_string()).expect("opens");
    assert!(doc.to_json().contains("\"version\": 13"));
}

const LEFT: [f64; 4] = [0.0, 0.0, 100.0, 100.0];
const RIGHT: [f64; 4] = [50.0, 50.0, 100.0, 100.0];

#[test]
fn artwork_may_overlap() {
    let fill = json!({ "fill": "#D6006C" });
    let plain = design(&[("frame", "a", None, fill.clone()), ("frame", "b", None, fill.clone())]).expect("applies");
    let boxes = [("a", LEFT), ("b", RIGHT)];
    assert_eq!(found(&plain, &drawn(&plain, &boxes, false)).0, ["overlap b"]);
    for more in [
        json!({ "blur": 8 }),
        json!({ "blend": "screen" }),
        json!({ "rotation": 20 }),
        json!({ "clip": petal() }),
    ] {
        for id in ["a", "b"] {
            let doc = apply(&plain, json!([{ "op": "update", "id": id, "props": more }])).expect("applies");
            assert_eq!(found(&doc, &drawn(&doc, &boxes, false)).0, NONE, "{id} {more}");
        }
    }
}

#[test]
fn artwork_over_words_is_still_pointed_out() {
    let doc = design(&[
        ("text", "t", None, json!({})),
        ("frame", "glow", None, json!({ "fill": "#D6006C", "blur": 8 })),
    ])
    .expect("applies");
    let drawing = drawn(&doc, &[("t", [60.0, 60.0, 80.0, 22.4]), ("glow", LEFT)], false);
    assert_eq!(found(&doc, &drawing).0, ["overlap glow"]);
}

#[test]
fn artwork_may_stick_out_of_its_frame_but_not_with_words() {
    let frame = ("frame", "f", None, json!({ "clip": true, "fill": "#FFFFFF" }));
    let glow = ("frame", "glow", Some("f"), json!({ "fill": "#D6006C", "blur": 20 }));
    let doc = design(&[frame.clone(), glow.clone()]).expect("applies");
    let boxes = [("f", LEFT), ("glow", RIGHT)];
    assert_eq!(found(&doc, &drawn(&doc, &boxes, false)).0, NONE);

    let doc = design(&[frame, glow, ("text", "t", Some("glow"), json!({}))]).expect("applies");
    let drawing = drawn(&doc, &[boxes[0], boxes[1], ("t", [60.0, 60.0, 80.0, 22.4])], false);
    assert_eq!(found(&doc, &drawing).0, ["overflow glow"]);
}

/// Pale words on white, which is reported as long as the colors are known.
fn pale(text: Value, card: Value, sibling: Option<Value>) -> (Vec<String>, Value) {
    let with = |base: Value, more: Value| {
        let mut all = base;
        all.as_object_mut()
            .expect("an object")
            .extend(more.as_object().expect("an object").clone());
        all
    };
    let mut nodes = vec![("frame", "card", None, with(json!({ "fill": "#FFFFFF" }), card))];
    if let Some(more) = sibling {
        nodes.push(("frame", "s", Some("card"), with(json!({ "fill": "#FFFFFF" }), more)));
    }
    nodes.push(("text", "t", Some("card"), with(json!({ "color": "#DDDDDD" }), text)));
    let doc = design(&nodes).expect("applies");
    let mut boxes = vec![("card", [0.0, 0.0, 400.0, 300.0]), ("t", [150.0, 100.0, 80.0, 22.4])];
    if nodes.len() == 3 {
        boxes.push(("s", [100.0, 50.0, 200.0, 200.0]));
    }
    let (list, unclear) = found(&doc, &drawn(&doc, &boxes, false));
    (
        list.into_iter().filter(|f| f.starts_with("contrast")).collect(),
        unclear,
    )
}

#[test]
fn contrast_is_not_judged_where_colors_are_mixed_or_soft() {
    let none = || json!({});
    assert_eq!(
        pale(none(), none(), Some(none())),
        (vec!["contrast t".to_owned()], json!([]))
    );
    let unclear = (Vec::new(), json!(["t"]));
    for more in [json!({ "blend": "multiply" }), json!({ "blur": 4 })] {
        assert_eq!(pale(more.clone(), none(), None), unclear, "the text: {more}");
        assert_eq!(pale(none(), more.clone(), None), unclear, "around it: {more}");
        assert_eq!(pale(none(), none(), Some(more.clone())), unclear, "behind it: {more}");
    }
    // Its box says too little about where a turned layer is.
    assert_eq!(pale(none(), none(), Some(json!({ "rotation": 30 }))), unclear);
    // Turned together, a text is still on its card.
    assert_eq!(pale(none(), json!({ "rotation": 30 }), None).0, ["contrast t"]);
}

#[test]
fn the_glow_next_to_a_text_counts_as_behind_it() {
    let doc = design(&[
        ("frame", "card", None, json!({ "fill": "#FFFFFF" })),
        ("frame", "glow", Some("card"), json!({ "fill": "#D6006C", "blur": 30 })),
        ("text", "t", Some("card"), json!({ "color": "#DDDDDD" })),
    ])
    .expect("applies");
    let at = |x: f64| {
        drawn(
            &doc,
            &[
                ("card", [0.0, 0.0, 800.0, 300.0]),
                ("glow", LEFT),
                ("t", [x, 40.0, 80.0, 22.4]),
            ],
            false,
        )
    };
    assert_eq!(found(&doc, &at(130.0)).1, json!(["t"]));
    assert_eq!(found(&doc, &at(300.0)).1, json!([]));
}

#[test]
fn a_turned_text_is_as_large_as_its_box() {
    // Two lines of 22.4 px, turned upright: a tall and narrow box.
    let doc = design(&[("text", "t", None, json!({ "rotation": 90, "w": 80 }))]).expect("applies");
    let drawing = drawn(&doc, &[("t", [0.0, 0.0, 22.4, 80.0])], true);
    assert_eq!(found(&doc, &drawing).0, NONE);
    let drawing = drawn(&doc, &[("t", [0.0, 0.0, 80.0, 10.0])], true);
    assert_eq!(found(&doc, &drawing).0, NONE, "the lines do not say how high it is");
}

#[test]
fn a_picture_has_room_for_the_glow() {
    let crop = |blur: u32| -> Crop {
        let doc = design(&[("frame", "a", None, json!({ "fill": "#D6006C", "blur": blur }))]).expect("applies");
        doc.crop(None, &drawn(&doc, &[("a", LEFT)], false)).expect("shows")
    };
    assert_eq!((crop(0).x, crop(0).w), (-32.0, 164.0));
    assert_eq!((crop(40).x, crop(40).w), (-112.0, 324.0));
}

#[test]
fn the_glow_of_a_group_reaches_as_far_as_that_of_one_layer() {
    let doc = design(&[
        ("frame", "card", None, json!({ "fill": "#FFFFFF" })),
        ("frame", "group", Some("card"), json!({ "blur": 30 })),
        ("frame", "shape", Some("group"), json!({ "fill": "#D6006C" })),
        ("text", "t", Some("card"), json!({ "color": "#DDDDDD" })),
    ])
    .expect("applies");
    let boxes = [
        ("card", [0.0, 0.0, 800.0, 300.0]),
        ("group", LEFT),
        ("shape", LEFT),
        ("t", [130.0, 40.0, 80.0, 22.4]),
    ];
    assert_eq!(found(&doc, &drawn(&doc, &boxes, false)).1, json!(["t"]));
}

#[test]
fn boxes_in_a_tilted_frame_are_not_compared() {
    // Side by side, but what is measured of each is the upright box around it.
    let fill = json!({ "fill": "#D6006C" });
    let boxes = [
        ("f", [0.0, 0.0, 300.0, 300.0]),
        ("a", LEFT),
        ("b", [80.0, 40.0, 100.0, 100.0]),
        ("in_a", [5.0, 5.0, 40.0, 22.4]),
        ("in_b", [110.0, 110.0, 40.0, 22.4]),
    ];
    for (rotation, expected) in [(30, &NONE[..]), (90, &["overlap b"]), (0, &["overlap b"])] {
        let doc = design(&[
            ("frame", "f", None, json!({ "rotation": rotation })),
            ("frame", "a", Some("f"), fill.clone()),
            ("frame", "b", Some("f"), fill.clone()),
            ("text", "in_a", Some("a"), json!({ "color": "#FFFFFF" })),
            ("text", "in_b", Some("b"), json!({ "color": "#FFFFFF" })),
        ])
        .expect("applies");
        assert_eq!(found(&doc, &drawn(&doc, &boxes, false)).0, expected, "{rotation}");
    }
}

const PETAL: &str = "M12 0C24 8 24 16 12 24 0 16 0 8 12 0z";

fn petal() -> Value {
    json!({ "path": PETAL, "viewBox": [0, 0, 24, 24] })
}

#[test]
fn a_frame_can_be_glass_and_have_a_shape() {
    let plain = design(&[("frame", "a", None, json!({}))]).expect("applies");
    let saved: Value = serde_json::from_str(&plain.to_json()).expect("is JSON");
    assert_eq!(
        (&saved["nodes"]["a"]["glass"], &saved["nodes"]["a"]["clip"]),
        (&json!(0), &json!(false))
    );

    let doc = design(&[("frame", "a", None, json!({ "glass": 24, "clip": petal() }))]).expect("applies");
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
    let read = serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes");
    assert_eq!(
        (&read["nodes"][0]["glass"], &read["nodes"][0]["clip"]),
        (&json!(24), &petal())
    );
}

#[test]
fn frames_and_shapes_can_have_grain() {
    for kind in ["frame", "shape"] {
        let doc = design(&[(kind, "a", None, json!({ "grain": 0.25, "grainSize": 1.5 }))]).expect("applies");
        let saved: Value = serde_json::from_str(&doc.to_json()).expect("is JSON");
        let node = &saved["nodes"]["a"];
        assert_eq!(
            (&node["grain"], &node["grainSize"]),
            (&json!(0.25), &json!(1.5)),
            "{kind}"
        );
        for (props, message) in [
            (
                json!({ "grain": 1.1 }),
                "grain: 1.1 is not allowed; use a number from 0 to 1",
            ),
            (
                json!({ "grainSize": 0 }),
                "grainSize: 0 is not allowed; use a number from 0.5 to 20",
            ),
        ] {
            let error = design(&[(kind, "a", None, props)]).expect_err("is wrong");
            assert!(error.contains(message), "{error}");
        }
    }
    let error = design(&[("text", "a", None, json!({ "grain": 0.2 }))]).expect_err("a text has none");
    assert!(error.contains("grain"), "{error}");
}

#[test]
fn wrong_glass_and_shapes_are_refused_with_what_is_allowed() {
    for (kind, props, message) in [
        (
            "frame",
            json!({ "glass": 101 }),
            "glass: 101 is not allowed; use a number from 0 to 100",
        ),
        ("text", json!({ "glass": 10 }), "glass"),
        (
            "frame",
            json!({ "clip": "yes" }),
            "clip: \"yes\" is not a way to clip; use true, false or a shape with path and viewBox",
        ),
        (
            "frame",
            json!({ "clip": { "path": PETAL } }),
            "clip: missing field `viewBox`",
        ),
        (
            "frame",
            json!({ "clip": { "path": PETAL, "viewBox": [0, 0, 0, 24] } }),
            "viewBox: the width",
        ),
        (
            "frame",
            json!({ "clip": { "path": "", "viewBox": [0, 0, 24, 24] } }),
            "path: SVG path data starts with M",
        ),
        (
            "frame",
            json!({ "clip": { "path": PETAL, "viewBox": [0, 0, 24, 24], "radius": 4 } }),
            "radius",
        ),
    ] {
        let error = design(&[(kind, "a", None, props)]).expect_err("is wrong");
        assert!(error.contains(message), "{error}");
    }
}

#[test]
fn a_shape_cuts_off_as_a_box_does() {
    let doc = design(&[
        (
            "frame",
            "f",
            None,
            json!({ "fill": "#FFFFFF", "clip": petal(), "layout": "row" }),
        ),
        ("frame", "a", Some("f"), json!({ "fill": "#D6006C" })),
    ])
    .expect("applies");
    let drawing = drawn(&doc, &[("f", LEFT), ("a", [50.0, 50.0, 500.0, 100.0])], false);
    let found = doc.check(&[], &drawing).expect("checks");
    assert!(
        found.findings[0].message.contains("is cut off by"),
        "{:?}",
        found.findings
    );
    assert_eq!(doc.crop(None, &drawing).expect("shows").w, 164.0);
}

#[test]
fn contrast_on_glass_and_shapes() {
    let glass = json!({ "glass": 20, "fill": "#FFFFFF80" });
    let on = |glass_box: Value, behind: Value, x: f64| {
        let doc = design(&[
            ("frame", "page", None, json!({ "fill": "#FFFFFF" })),
            ("frame", "s", Some("page"), behind),
            ("frame", "g", Some("page"), glass_box),
            ("text", "t", Some("g"), json!({ "color": "#DDDDDD" })),
        ])
        .expect("applies");
        let boxes = [
            ("page", [0.0, 0.0, 800.0, 300.0]),
            ("s", [x, 0.0, 100.0, 300.0]),
            ("g", [200.0, 50.0, 200.0, 200.0]),
            ("t", [250.0, 100.0, 80.0, 22.4]),
        ];
        let (list, unclear) = found(&doc, &drawn(&doc, &boxes, false));
        (list.contains(&"contrast t".to_owned()), unclear == json!(["t"]))
    };
    let pink = || json!({ "fill": "#D6006C" });
    assert_eq!(on(glass.clone(), pink(), 600.0), (true, false), "one color behind it");
    // Next to the words, but the glass spreads it under them.
    assert_eq!(on(glass, pink(), 340.0), (false, true), "frosted");
    assert_eq!(
        on(json!({ "fill": "#FFFFFF80" }), pink(), 340.0),
        (true, false),
        "without glass"
    );
    let shaped = json!({ "fill": "#D6006C", "clip": petal() });
    assert_eq!(
        on(json!({}), shaped, 240.0),
        (false, true),
        "a shape says too little about where it is"
    );
}

/// Grain on white only makes it darker, so the color of the fill alone says too little.
#[test]
fn contrast_under_and_over_grain() {
    let on = |page: Value, card: Value, veil: Option<(usize, f64)>, color: &str| {
        let mut nodes = vec![
            ("frame", "page", None, page),
            ("frame", "card", Some("page"), card),
            ("text", "t", Some("card"), json!({ "color": color })),
        ];
        if let Some((place, grain)) = veil {
            nodes.insert(place, ("frame", "veil", Some("page"), json!({ "grain": grain })));
        }
        let doc = design(&nodes).expect("applies");
        let mut boxes = vec![
            ("page", [0.0, 0.0, 800.0, 300.0]),
            ("card", [200.0, 50.0, 200.0, 200.0]),
            ("t", [250.0, 100.0, 80.0, 22.4]),
        ];
        if veil.is_some() {
            boxes.push(("veil", [0.0, 0.0, 800.0, 300.0]));
        }
        let (list, unclear) = found(&doc, &drawn(&doc, &boxes, false));
        (list, unclear == json!(["t"]))
    };
    let white = |grain: f64| json!({ "fill": "#FFFFFF", "grain": grain });
    let (nothing, gray) = (Vec::<String>::new(), "#767676");
    assert_eq!(on(white(0.0), json!({}), None, gray), (nothing.clone(), false), "none");
    assert_eq!(
        on(white(0.5), json!({}), None, gray),
        (nothing.clone(), true),
        "on the page"
    );
    assert_eq!(
        on(white(0.0), white(0.5), None, gray),
        (nothing.clone(), true),
        "on the card"
    );
    assert_eq!(
        on(white(0.5), white(0.0), None, gray),
        (nothing.clone(), false),
        "under a card without"
    );
    // An empty frame with nothing but grain, over everything or between the page and the words.
    assert_eq!(
        on(white(0.0), white(0.0), Some((3, 0.5)), gray),
        (nothing.clone(), true),
        "on top"
    );
    assert_eq!(
        on(white(0.0), json!({}), Some((1, 0.5)), gray),
        (nothing.clone(), true),
        "behind"
    );
    assert_eq!(
        on(white(0.0), white(0.0), Some((1, 0.5)), gray),
        (nothing, false),
        "behind the card"
    );
    let low = vec!["contrast t".to_owned()];
    assert_eq!(
        on(white(0.5), json!({}), None, "#DDDDDD"),
        (low, false),
        "too little even without"
    );
}

#[test]
fn grain_inside_another_layer_counts_as_far_as_it_reaches() {
    let everywhere = [0.0, 0.0, 800.0, 300.0];
    let card = || ("frame", json!({ "fill": "#FFFFFF" }));
    let on = |holder: (&'static str, Value), veil: Value, area: [f64; 4], is_over: bool| {
        let text = ("text", "t", Some("page"), json!({ "color": "#767676" }));
        let mut nodes = vec![
            ("frame", "page", None, json!({ "fill": "#FFFFFF" })),
            (holder.0, "holder", Some("page"), holder.1),
            ("frame", "veil", Some("holder"), veil),
        ];
        nodes.insert(if is_over { 1 } else { 3 }, text);
        let doc = design(&nodes).expect("applies");
        let boxes = [
            ("page", everywhere),
            ("holder", everywhere),
            ("veil", area),
            ("t", [250.0, 100.0, 80.0, 22.4]),
        ];
        found(&doc, &drawn(&doc, &boxes, false)).1 == json!(["t"])
    };
    let grain = || json!({ "grain": 0.5 });
    let group = || ("group", json!({ "w": 800, "h": 300 }));
    assert!(on(group(), grain(), everywhere, true), "in a group over the words");
    assert!(on(group(), grain(), everywhere, false), "in a group behind them");
    assert!(on(card(), grain(), everywhere, false), "in a card behind them");
    let beside = [600.0, 0.0, 200.0, 300.0];
    assert!(!on(card(), grain(), beside, false), "beside the words");
    let gone = json!({ "grain": 0.5, "opacity": 0 });
    assert!(!on(group(), gone, everywhere, true), "nobody sees it");
    assert!(!on(group(), json!({}), everywhere, true), "without grain");
}

#[test]
fn glass_without_a_fill_spreads_colors_under_a_text_next_to_it() {
    let judged = |glass: u32| {
        let doc = design(&[
            ("frame", "page", None, json!({ "fill": "#FFFFFF" })),
            ("frame", "s", Some("page"), json!({ "fill": "#D6006C" })),
            ("frame", "g", Some("page"), json!({ "glass": glass })),
            ("text", "t", Some("page"), json!({ "color": "#DDDDDD" })),
        ])
        .expect("applies");
        let boxes = [
            ("page", [0.0, 0.0, 800.0, 300.0]),
            ("s", [100.0, 0.0, 140.0, 300.0]),
            ("g", [200.0, 50.0, 200.0, 200.0]),
            ("t", [250.0, 100.0, 80.0, 22.4]),
        ];
        found(&doc, &drawn(&doc, &boxes, false)).1
    };
    assert_eq!(judged(20), json!(["t"]));
    assert_eq!(judged(0), json!([]));
}

#[test]
fn a_layer_next_to_a_text_in_a_tilted_frame_is_not_taken_for_its_background() {
    // The bar is beside the words, but the upright box around it has them in it.
    let boxes = [
        ("outer", [0.0, 0.0, 400.0, 400.0]),
        ("card", [0.0, 0.0, 400.0, 400.0]),
        ("bar", [100.0, 100.0, 148.0, 148.0]),
        ("t", [120.0, 120.0, 70.0, 70.0]),
    ];
    for (outer, card, unclear) in [(0, 45, true), (45, 0, true), (0, 90, false), (0, 0, false)] {
        let doc = design(&[
            ("frame", "outer", None, json!({ "rotation": outer })),
            (
                "frame",
                "card",
                Some("outer"),
                json!({ "fill": "#111111", "rotation": card }),
            ),
            ("frame", "bar", Some("card"), json!({ "fill": "#FFFFFF" })),
            ("text", "t", Some("card"), json!({ "color": "#FFFFFF" })),
        ])
        .expect("applies");
        let (list, not_checked) = found(&doc, &drawn(&doc, &boxes, true));
        assert_eq!(not_checked == json!(["t"]), unclear, "{outer} {card}");
        assert_eq!(list.contains(&"contrast t".to_owned()), !unclear, "{outer} {card}");
    }
}

#[test]
fn glass_over_words_hides_them() {
    let words = ("text", "t", None, json!({}));
    let boxes = [("t", [10.0, 10.0, 80.0, 22.4]), ("g", LEFT)];
    for (props, expected) in [(json!({ "glass": 10 }), &["overlap g"][..]), (json!({}), &NONE[..])] {
        let doc = design(&[words.clone(), ("frame", "g", None, props)]).expect("applies");
        assert_eq!(found(&doc, &drawn(&doc, &boxes, false)).0, expected);
    }
}
