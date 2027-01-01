//! Likely mistakes in a drawn design, and what a picture of it has to show.

use magenta_core::{Crop, Doc, Drawing, Findings, apply_ops, parse_ops};
use serde_json::{Value, json};

fn build(tokens: &Value, ops: Vec<Value>) -> Doc {
    let tokens = tokens.as_object().expect("tokens are an object").iter();
    let set = tokens.map(|(name, value)| json!({ "op": "set_token", "name": name, "value": value }));
    let ops: Vec<Value> = set.chain(ops).collect();
    let empty = Doc::empty("T").expect("has a name");
    ops.chunks(500).fold(empty, |doc, batch| {
        let batch = parse_ops(Value::Array(batch.to_vec())).expect("valid operations");
        apply_ops(&doc, &batch).expect("applies")
    })
}

/// Creates a node that is called what its id is. `more` are its other properties.
fn node(kind: &str, id: &str, parent: Option<&str>, more: Value) -> Value {
    let mut node = json!({ "id": id, "name": id, "type": kind });
    match kind {
        "text" => node["text"] = json!("Some words"),
        "vector" => {
            node["viewBox"] = json!([0, 0, 24, 24]);
            node["path"] = json!("M0 0h24v24z");
        }
        _ => {}
    }
    let Value::Object(more) = more else {
        panic!("not an object: {more}")
    };
    node.as_object_mut().expect("is an object").extend(more);
    json!({ "op": "create", "parent": parent, "node": node })
}

fn frame(id: &str, parent: Option<&str>, more: Value) -> Value {
    node("frame", id, parent, more)
}

fn text(id: &str, parent: Option<&str>, more: Value) -> Value {
    node("text", id, parent, more)
}

/// Boxes as `[x, y, w, h]`. `lines` are the texts, as `[x, w, lines, last word alone]`.
fn drawn(boxes: Value, lines: Value) -> Drawing {
    let mut all = serde_json::Map::new();
    for (id, b) in boxes.as_object().expect("boxes are an object") {
        let text = lines
            .get(id)
            .map(|t| json!({ "x": t[0], "w": t[1], "lines": t[2], "lastWordAlone": t[3] }));
        all.insert(
            id.clone(),
            json!({ "x": b[0], "y": b[1], "w": b[2], "h": b[3], "text": text }),
        );
    }
    serde_json::from_value(Value::Object(all)).expect("a drawing")
}

fn check(doc: &Doc, node: Option<&str>, drawing: &Drawing) -> Findings {
    let nodes: Vec<String> = node.map(str::to_owned).into_iter().collect();
    doc.check(&nodes, drawing).expect("checks")
}

/// Every finding as "check id: message".
fn found(findings: &Findings) -> Vec<String> {
    let json = serde_json::to_value(findings.clone().settled()).expect("serializes");
    let text = |value: &Value| value.as_str().expect("is text").to_owned();
    let list = json["findings"].as_array().expect("is a list").iter();
    list.map(|f| format!("{} {}: {}", text(&f["check"]), text(&f["id"]), text(&f["message"])))
        .collect()
}

fn not_checked(findings: &Findings) -> Value {
    serde_json::to_value(findings).expect("serializes")["contrastNotChecked"].clone()
}

fn found_in(ops: Vec<Value>, boxes: Value, lines: Value) -> Vec<String> {
    found(&check(&build(&json!({}), ops), None, &drawn(boxes, lines)))
}

const NOTHING: [&str; 0] = [];

#[test]
fn a_node_that_sticks_out_of_its_frame_is_found() {
    let ops = |clip: bool| {
        vec![
            frame("card", None, json!({ "clip": clip, "layout": "row" })),
            frame("in", Some("card"), json!({ "fill": "#FF0000" })),
        ]
    };
    let boxes = |x: f64, w: f64| json!({ "card": [0, 0, 100, 100], "in": [x, 10, w, 20] });
    assert_eq!(
        found_in(ops(false), boxes(12.0, 100.0), json!({})),
        [r#"overflow in: "in" sticks out 12 px on the right of "card" (card)."#]
    );
    assert_eq!(
        found_in(ops(true), boxes(12.0, 100.0), json!({})),
        [r#"overflow in: "in" is cut off by "card" (card): 12 px on the right."#]
    );
    assert_eq!(
        found_in(
            ops(false),
            json!({ "card": [0, 0, 100, 100], "in": [-5, -2.5, 120, 200] }),
            json!({})
        ),
        [
            r#"overflow in: "in" sticks out 5 px on the left, 15 px on the right, 2.5 px at the top and 97.5 px at the bottom of "card" (card)."#
        ]
    );
    assert_eq!(
        found_in(ops(false), boxes(1.0, 100.0), json!({})),
        NOTHING,
        "WebKit rounds"
    );
}

#[test]
fn a_text_that_needs_more_room_than_its_box_is_found() {
    let ops = || {
        vec![text(
            "t",
            None,
            json!({ "w": 100, "h": 48, "size": 16, "lineHeight": 1.5 }),
        )]
    };
    let of = |h: f64, x: f64, w: f64| found_in(ops(), json!({ "t": [0, 0, 100, h] }), json!({ "t": [x, w, 2, false] }));
    assert_eq!(of(48.0, 0.0, 100.0), NOTHING);
    assert_eq!(
        of(40.0, 0.0, 100.0),
        [r#"overflow t: The text of "t" is 48 px high, but its box is 40 px."#]
    );
    assert_eq!(
        of(48.0, 0.0, 130.0),
        [r#"overflow t: The text of "t" sticks out 30 px on the right of its own box."#]
    );
}

/// Its lines are measured from the top, and the first one is on the right.
#[test]
fn a_text_that_runs_down_needs_room_to_the_left() {
    let letters = json!({ "h": 100, "w": 48, "size": 16, "lineHeight": 1.5 });
    let of = |direction: &str, w: f64, y: f64, h: f64, lines: u32| {
        let mut letters = letters.clone();
        letters["direction"] = json!(direction);
        found_in(
            vec![text("t", None, letters)],
            json!({ "t": [200, 0, w, 100] }),
            json!({ "t": [y, h, lines, false] }),
        )
    };
    for direction in ["upright", "turned"] {
        assert_eq!(of(direction, 48.0, 0.0, 100.0, 2), NOTHING);
        assert_eq!(
            of(direction, 40.0, 0.0, 100.0, 2),
            [r#"overflow t: The text of "t" is 48 px wide, but its box is 40 px."#]
        );
        assert_eq!(
            of(direction, 48.0, 0.0, 130.0, 1),
            [r#"overflow t: The text of "t" sticks out 30 px at the bottom of its own box."#]
        );
    }
}

/// The words of a text that runs down are a narrow strip, not as wide as they are long.
#[test]
fn a_text_that_runs_down_only_covers_its_own_strip() {
    let ops = vec![
        frame("page", None, json!({ "fill": "#FFFFFF" })),
        text(
            "side",
            Some("page"),
            json!({ "size": 20, "lineHeight": 1, "direction": "upright", "w": 100, "h": 300 }),
        ),
        text("next", Some("page"), json!({ "size": 20, "lineHeight": 1 })),
    ];
    let boxes = json!({ "page": [0, 0, 400, 400], "side": [0, 0, 100, 300], "next": [20, 100, 50, 20] });
    let lines = json!({ "side": [0, 300, 1, false], "next": [20, 50, 1, false] });
    assert_eq!(
        found(&check(&build(&json!({}), ops), None, &drawn(boxes, lines))),
        NOTHING
    );
}

#[test]
fn nodes_that_partly_cover_each_other_are_found() {
    let ops = |a: &str, b: &str| {
        let fill = |kind: &str| {
            if kind == "text" {
                json!({})
            } else {
                json!({ "fill": "#FF0000" })
            }
        };
        let mut ops = vec![
            frame("p", None, json!({})),
            node(a, "a", Some("p"), fill(a)),
            node(b, "b", Some("p"), fill(b)),
        ];
        let frames = [(a, "a", "in_a"), (b, "b", "in_b")]
            .into_iter()
            .filter(|(kind, ..)| *kind == "frame");
        ops.extend(frames.map(|(_, id, words)| text(words, Some(id), json!({ "color": "#000000" }))));
        ops
    };
    let of = |a, b, boxes: Value| {
        let mut boxes = boxes;
        boxes["p"] = json!([0, 0, 500, 500]);
        boxes["in_a"] = json!([0, 0, 5, 22]);
        // At the top right of "b".
        let side = |i: usize| boxes["b"][i].as_f64().expect("is a number");
        let (x, y) = (side(0) + side(2) - 5.0, side(1));
        boxes["in_b"] = json!([x, y, 5, 22]);
        let lines = json!({ "a": [0, 50, 1, false], "b": [40, 50, 1, false], "in_a": [0, 5, 1, false], "in_b": [x, 5, 1, false] });
        found_in(ops(a, b), boxes, lines)
    };
    let corner = json!({ "a": [0, 0, 50, 50], "b": [40, 40, 50, 50] });
    assert_eq!(
        of("frame", "frame", corner.clone()),
        [r#"overlap b: "b" covers 10 x 10 px of "a" (a)."#]
    );
    assert_eq!(of("vector", "vector", corner), NOTHING, "several paths can be one icon");
    let inside = json!({ "a": [0, 0, 100, 100], "b": [60, 50, 40, 40] });
    assert_eq!(of("frame", "frame", inside), NOTHING, "a badge in a card");
    let touching = json!({ "a": [0, 0, 50, 50], "b": [49, 0, 50, 50] });
    assert_eq!(of("frame", "frame", touching), NOTHING);
    // The box of "a" is wide, but its words end at 50.
    let wide = json!({ "a": [0, 0, 400, 22], "b": [60, 0, 400, 22] });
    assert_eq!(of("text", "frame", wide), NOTHING);
}

#[test]
fn a_text_under_something_with_a_fill_is_found() {
    let of = |cover: Value| {
        found_in(
            vec![text("t", None, json!({})), frame("cover", None, cover)],
            json!({ "t": [10, 10, 50, 22], "cover": [0, 0, 100, 100] }),
            json!({ "t": [10, 50, 1, false] }),
        )
    };
    assert_eq!(
        of(json!({ "fill": "#FF0000" })),
        [r#"overlap cover: "cover" lies over the text "t" (t)."#]
    );
    assert_eq!(of(json!({ "fill": "#FF000000" })), NOTHING, "it shines through");
    assert_eq!(of(json!({ "stroke": "#FF0000" })), NOTHING);
    assert_eq!(of(json!({ "fill": "#FF0000", "opacity": 0 })), NOTHING);
}

/// A badge on a heading can be much smaller than the heading, and still hide a word.
#[test]
fn something_with_a_fill_inside_of_a_text_is_found() {
    let of = |kind: &str, cover: Value| {
        found_in(
            vec![text("t", None, json!({ "size": 32 })), node(kind, "badge", None, cover)],
            json!({ "t": [10, 10, 300, 45], "badge": [100, 15, 120, 25] }),
            json!({ "t": [10, 300, 1, false], "badge": [100, 120, 1, false] }),
        )
    };
    let covers = [r#"overlap badge: "badge" covers 120 x 25 px of "t" (t)."#];
    assert_eq!(of("frame", json!({ "fill": "#FF0000" })), covers);
    assert_eq!(of("vector", json!({ "fill": "#FF0000" })), covers);
    assert_eq!(
        of("frame", json!({ "stroke": "#FF0000" })),
        NOTHING,
        "a line around a word"
    );
}

/// Nodes without a place all start at the top left, so two of them can cover each other exactly.
#[test]
fn a_frame_that_hides_the_words_in_another_one_is_found() {
    let of = |first: Value, second: Value, words: Value, dot: Value| {
        found_in(
            vec![
                frame("a", None, first),
                text("t", Some("a"), json!({})),
                frame("b", None, second),
                frame("dot", Some("b"), json!({ "fill": "#FF0000" })),
            ],
            json!({ "a": [0, 0, 300, 200], "t": words, "b": [0, 0, 300, 200], "dot": dot }),
            json!({ "t": [words[0], words[2], 1, false] }),
        )
    };
    let (white, clear) = (|| json!({ "fill": "#FFFFFF" }), || json!({}));
    let (words, over, beside) = (
        json!([10, 10, 80, 22]),
        json!([0, 0, 50, 50]),
        json!([200, 100, 50, 50]),
    );
    let covers = [r#"overlap b: "b" covers 300 x 200 px of "a" (a)."#];
    assert_eq!(of(white(), white(), words.clone(), beside.clone()), covers);
    assert_eq!(
        of(clear(), clear(), words.clone(), over.clone()),
        covers,
        "with what is in it"
    );
    assert_eq!(
        of(white(), clear(), words.clone(), beside.clone()),
        NOTHING,
        "next to the words"
    );
    let faded = json!({ "fill": "#FFFFFF", "opacity": 0 });
    assert_eq!(of(white(), faded, words, over), NOTHING);

    // The words are outside of a frame that cuts them off, so nobody could see them before either.
    let clip = json!({ "fill": "#FFFFFF", "clip": true });
    let cut = of(clip, white(), json!([400, 10, 80, 22]), beside);
    assert!(!cut.iter().any(|finding| finding.starts_with("overlap")), "{cut:?}");
}

#[test]
fn two_texts_on_top_of_each_other_are_found() {
    let of = |caption: Value| {
        found_in(
            vec![text("title", None, json!({})), text("caption", None, json!({}))],
            json!({ "title": [0, 0, 200, 22], "caption": caption }),
            json!({ "title": [0, 200, 1, false], "caption": [caption[0], 80, 1, false] }),
        )
    };
    assert_eq!(
        of(json!([0, 0, 80, 22])),
        [r#"overlap caption: "caption" covers 80 x 22.4 px of "title" (title)."#]
    );
    assert_eq!(of(json!([0, 30, 80, 22])), NOTHING);
}

/// A page with artwork: `a` and then `b` over it, half on each other.
fn in_a_page(a: Value, b: Value) -> Vec<String> {
    found_in(
        vec![frame("page", None, json!({})), a, b],
        json!({ "page": [0, 0, 500, 500], "a": [0, 0, 100, 100], "b": [50, 50, 100, 22] }),
        json!({ "a": [0, 100, 1, false], "b": [50, 100, 1, false] }),
    )
}

#[test]
fn drawings_without_words_may_lie_over_each_other() {
    let page = Some("page");
    let red = || json!({ "fill": "#FF0000" });
    let sun = || frame("a", page, red());
    assert_eq!(in_a_page(sun(), frame("b", page, red())), NOTHING);
    assert_eq!(in_a_page(sun(), node("vector", "b", page, red())), NOTHING);
    let pages = found_in(
        vec![frame("a", None, red()), frame("b", None, red())],
        json!({ "a": [0, 0, 100, 100], "b": [50, 50, 100, 100] }),
        json!({}),
    );
    assert_eq!(pages.len(), 1, "but not whole pages: {pages:?}");
}

/// The box of a chart or a glow cannot be seen, so words may be on its edge. Those of a button may not.
#[test]
fn words_may_lie_on_the_edge_of_a_drawing_but_not_of_a_box() {
    let page = Some("page");
    let label = || text("b", page, json!({}));
    let fading = |kind: &str, first: &str, last: &str| json!({ "type": kind, "stops": [{ "at": 0, "color": first }, { "at": 1, "color": last }] });
    let glow = |last: &str| fading("radial", "#FF0000", last);
    let chart = node("vector", "a", page, json!({ "stroke": "#FF0000" }));
    assert_eq!(in_a_page(chart, label()), NOTHING);
    assert_eq!(
        in_a_page(frame("a", page, json!({ "fill": glow("#FF000000") })), label()),
        NOTHING
    );

    let over = [r#"overlap b: "b" covers 50 x 22.4 px of "a" (a)."#];
    for seen in [
        json!({ "fill": "#FF0000" }),
        json!({ "fill": glow("#00FF00") }),
        json!({ "fill": glow("#FF000000"), "stroke": "#FF0000" }),
        // Clear in the middle or at one side only, so its box can be seen.
        json!({ "fill": fading("radial", "#FF000000", "#FF0000") }),
        json!({ "fill": fading("linear", "#FF0000", "#FF000000") }),
    ] {
        assert_eq!(in_a_page(frame("a", page, seen.clone()), label()), over, "{seen}");
    }

    // A glow may be larger than its box. Then it ends in a hard line.
    let glow = |radius: f64, x: f64, clear_at: f64| {
        let stops = json!([{ "at": 0, "color": "#FF0000" }, { "at": clear_at, "color": "#FF000000" }, { "at": 1, "color": "#00000000" }]);
        let fill = json!({ "type": "radial", "radius": radius, "x": x, "stops": stops });
        in_a_page(frame("a", page, json!({ "fill": fill })), label())
    };
    assert_eq!(glow(0.5, 0.5, 1.0), NOTHING);
    assert_eq!(glow(1.0, 0.5, 0.5), NOTHING, "it is clear before its box ends");
    assert_eq!(glow(1.0, 0.5, 1.0), over);
    assert_eq!(glow(0.5, 0.9, 1.0), over);
    assert_eq!(glow(0.5, 0.1, 1.0), NOTHING, "the line is on the other side");
}

/// A frame that cuts off a picture gives it a sharp edge.
#[test]
fn words_on_the_edge_of_a_picture_that_is_cut_off_are_found() {
    let on_edge = |found: Vec<String>| found.iter().filter(|found| found.starts_with("overlap b")).count();
    let with = |art: Value, group: Value, hills: Value, x: i32| {
        on_edge(found_in(
            vec![
                frame("page", None, json!({})),
                frame("a", Some("page"), art),
                frame("group", Some("a"), group),
                node("vector", "hills", Some("group"), json!({ "fill": "#FF0000" })),
                text("b", Some("page"), json!({})),
            ],
            json!({ "page": [0, 0, 500, 500], "a": [0, 0, 100, 100], "group": [10, 10, 80, 80], "hills": hills, "b": [x, 50, 100, 22] }),
            json!({ "b": [x, 100, 1, false] }),
        ))
    };
    let of = |art: Value, hills: Value| with(art, json!({}), hills, 50);
    let (clip, wide) = (|| json!({ "clip": true }), || json!([-20, 40, 200, 60]));
    assert_eq!(of(clip(), wide()), 1);
    assert_eq!(of(clip(), json!([10, 40, 80, 60])), 0, "all of it is shown");
    assert_eq!(of(json!({}), wide()), 0, "nothing is cut off");
    assert_eq!(
        with(json!({}), clip(), wide(), 50),
        1,
        "a frame deeper in it cuts it off"
    );

    // Only where it is cut off.
    let left = || json!([-20, 40, 60, 60]);
    assert_eq!(of(clip(), left()), 0, "nothing can be seen on the right");
    assert_eq!(with(clip(), json!({}), left(), -50), 1);
    assert_eq!(of(clip(), json!([20, 80, 200, 60])), 0, "it is cut off below the words");

    let circle = json!({ "clip": { "viewBox": [0, 0, 2, 2], "path": "M0 1a1 1 0 0 0 2 0a1 1 0 0 0 -2 0z" } });
    assert_eq!(
        with(clip(), circle, wide(), 50),
        0,
        "the circle ends before the frame does"
    );

    let elsewhere = found_in(
        vec![
            frame("page", None, json!({})),
            frame("a", Some("page"), clip()),
            frame("group", Some("a"), json!({})),
            node("vector", "hills", Some("group"), json!({ "fill": "#FF0000" })),
            text("b", Some("page"), json!({})),
        ],
        json!({ "page": [0, 0, 500, 500], "a": [0, 0, 100, 100], "group": [200, 200, 10, 10], "hills": wide(), "b": [50, 50, 100, 22] }),
        json!({ "b": [50, 100, 1, false] }),
    );
    assert_eq!(on_edge(elsewhere), 1, "what is in a group can be outside of it");
}

/// What counts is where a glow can be seen, not its box.
#[test]
fn words_on_the_edge_of_a_glow_that_is_cut_off_are_found() {
    let of = |clear_at: f64| {
        let stops = json!([{ "at": 0, "color": "#FF0000" }, { "at": clear_at, "color": "#FF000000" }, { "at": 1, "color": "#00000000" }]);
        let found = found_in(
            vec![
                frame("page", None, json!({})),
                frame("a", Some("page"), json!({ "clip": true })),
                frame(
                    "glow",
                    Some("a"),
                    json!({ "fill": { "type": "radial", "stops": stops } }),
                ),
                text("b", Some("page"), json!({})),
            ],
            json!({ "page": [0, 0, 500, 500], "a": [0, 0, 100, 100], "glow": [20, 20, 100, 100], "b": [50, 50, 100, 22] }),
            json!({ "b": [50, 100, 1, false] }),
        );
        found.iter().filter(|found| found.starts_with("overlap b")).count()
    };
    assert_eq!(of(0.9), 1);
    assert_eq!(of(0.5), 0, "only its clear part is cut off");
}

/// A glass card in front of a sun. Its words are on the card, and not on the edge of what is behind it.
#[test]
fn a_card_with_words_may_lie_over_a_box_without_any() {
    let of = |card: Value, words: Value| {
        found_in(
            vec![
                frame("page", None, json!({})),
                frame("sun", Some("page"), json!({ "fill": "#FFFFFF" })),
                frame("card", Some("page"), card),
                text("t", Some("card"), json!({})),
            ],
            json!({ "page": [0, 0, 500, 500], "sun": [0, 0, 100, 100], "card": [50, 50, 200, 100], "t": words }),
            json!({ "t": [words[0], words[2], 1, false] }),
        )
    };
    let (crossing, beside) = (|| json!([60, 60, 100, 22]), || json!([120, 60, 100, 22]));
    assert_eq!(of(json!({ "glass": 20, "fill": "#FFFFFFCC" }), crossing()), NOTHING);
    assert_eq!(of(json!({ "fill": "#FFFFFF" }), crossing()), NOTHING);
    let fade =
        json!({ "type": "linear", "stops": [{ "at": 0, "color": "#FFFFFF" }, { "at": 1, "color": "#FFFFFF00" }] });
    for faint in [
        json!({ "fill": "#FFFFFF08" }),
        json!({ "fill": "#FFFFFF", "opacity": 0.1 }),
        json!({ "fill": fade }),
    ] {
        assert_eq!(of(faint.clone(), crossing()).len(), 1, "the sun shows through {faint}");
    }
    assert_eq!(
        of(json!({}), beside()),
        NOTHING,
        "only an empty part of it is over the sun"
    );
    assert_eq!(
        of(json!({}), crossing()),
        [r#"overlap card: "card" covers 50 x 50 px of "sun" (sun)."#],
        "as a label that sticks out of its button"
    );
}

/// What counts is the card that the words are on, however deep it is.
#[test]
fn a_card_in_a_row_may_lie_over_a_box_too() {
    let of = |card: Value| {
        found_in(
            vec![
                frame("page", None, json!({})),
                frame("sun", Some("page"), json!({ "fill": "#FFFFFF" })),
                frame("row", Some("page"), json!({})),
                frame("card", Some("row"), card),
                text("t", Some("card"), json!({})),
            ],
            json!({
                "page": [0, 0, 500, 500], "sun": [0, 0, 100, 100],
                "row": [50, 50, 200, 100], "card": [50, 50, 200, 100], "t": [60, 60, 100, 22],
            }),
            json!({ "t": [60, 100, 1, false] }),
        )
    };
    assert_eq!(of(json!({ "fill": "#FFFFFF" })), NOTHING);
    assert_eq!(of(json!({ "glass": 20 })), NOTHING);
    let shape = json!({ "viewBox": [0, 0, 1, 1], "path": "M0 0h1v1h-1z" });
    for sticker in [json!({ "rotation": 5 }), json!({ "clip": shape })] {
        let mut card = sticker.clone();
        card["fill"] = json!("#FFFFFF");
        assert_eq!(of(card), NOTHING, "{sticker} still hides the sun");
    }
    assert_eq!(
        of(json!({ "fill": "#FFFFFF", "blend": "multiply" })).len(),
        1,
        "the sun shows through"
    );
    assert_eq!(
        of(json!({})),
        [r#"overlap row: "row" covers 50 x 50 px of "sun" (sun)."#]
    );
}

/// The border goes through the words, whichever of the two was drawn first.
#[test]
fn a_border_through_words_is_found_in_either_order() {
    let of = |outline: Value, words: Value, last: &str| {
        let mut two = vec![frame("box", Some("page"), outline), text("t", Some("page"), json!({}))];
        if last == "box" {
            two.reverse();
        }
        two.insert(0, frame("page", None, json!({})));
        found_in(
            two,
            json!({ "page": [0, 0, 500, 500], "box": [50, 10, 100, 100], "t": words }),
            json!({ "t": [words[0], words[2], 1, false] }),
        )
    };
    let (stroke, crossing) = (|| json!({ "stroke": "#FF0000" }), || json!([0, 0, 100, 22]));
    assert_eq!(
        of(stroke(), crossing(), "t"),
        [r#"overlap t: "t" covers 50 x 12.4 px of "box" (box)."#]
    );
    assert_eq!(
        of(stroke(), crossing(), "box"),
        [r#"overlap box: "box" covers 50 x 12.4 px of "t" (t)."#]
    );
    assert_eq!(
        of(stroke(), json!([55, 40, 80, 22]), "box"),
        NOTHING,
        "around the words"
    );
}

#[test]
fn a_drawing_over_words_is_found() {
    let page = Some("page");
    let hill = node("vector", "b", page, json!({ "fill": "#FF0000" }));
    assert_eq!(
        in_a_page(text("a", page, json!({})), hill).len(),
        0,
        "its words are higher up"
    );
    let found = found_in(
        vec![
            frame("page", None, json!({})),
            text("a", page, json!({})),
            node("vector", "b", page, json!({ "fill": "#FF0000" })),
        ],
        json!({ "page": [0, 0, 500, 500], "a": [0, 0, 100, 22], "b": [50, 10, 100, 100] }),
        json!({ "a": [0, 100, 1, false] }),
    );
    assert_eq!(found, [r#"overlap b: "b" covers 50 x 12.4 px of "a" (a)."#]);
}

/// Several lines that were drawn into one frame are still a drawing.
#[test]
fn a_frame_that_only_holds_drawings_is_one() {
    let of = |chart: Value| {
        found_in(
            vec![
                frame("page", None, json!({})),
                frame("chart", Some("page"), chart),
                node("vector", "line", Some("chart"), json!({ "stroke": "#FF0000" })),
                text("b", Some("page"), json!({})),
            ],
            json!({ "page": [0, 0, 500, 500], "chart": [0, 0, 100, 100], "line": [0, 0, 100, 100], "b": [50, 50, 100, 22] }),
            json!({ "b": [50, 100, 1, false] }),
        )
    };
    assert_eq!(of(json!({})), NOTHING);
    assert_eq!(of(json!({ "fill": "#FFFFFF" })).len(), 1);

    let with = |part: Value, words: bool| {
        let mut ops = vec![
            frame("page", None, json!({})),
            frame("a", Some("page"), json!({})),
            frame("part", Some("a"), part),
            text("b", Some("page"), json!({})),
        ];
        if words {
            ops.push(text("t", Some("part"), json!({})));
        }
        found_in(
            ops,
            json!({ "page": [0, 0, 500, 500], "a": [0, 0, 100, 100], "part": [0, 0, 100, 100], "b": [50, 50, 100, 22], "t": [0, 0, 40, 22] }),
            json!({ "b": [50, 100, 1, false], "t": [0, 40, 1, false] }),
        )
    };
    let red = |more: &str, value: f64| json!({ "fill": "#FF0000", more: value });
    assert_eq!(with(red("blur", 40.0), false), NOTHING, "a glow of soft shapes");
    assert_eq!(with(red("opacity", 0.0), false), NOTHING, "nobody sees it");
    assert_eq!(with(red("opacity", 0.5), false).len(), 1);
    assert_eq!(with(red("blur", 1.0), true).len(), 1, "words are no drawing");
}

#[test]
fn a_drawing_that_was_placed_freely_may_be_cut_off() {
    let of = |page: Value, kind: &str, x: f64| {
        found_in(
            vec![frame("page", None, page), node(kind, "in", Some("page"), json!({}))],
            json!({ "page": [0, 0, 100, 100], "in": [x, 10, 50, 22] }),
            if kind == "text" {
                json!({ "in": [x, 50, 1, false] })
            } else {
                json!({})
            },
        )
    };
    let (free, row) = (|| json!({ "clip": true }), || json!({ "clip": true, "layout": "row" }));
    assert_eq!(of(free(), "vector", 80.0), NOTHING);
    assert_eq!(of(free(), "text", 80.0).len(), 1, "words cannot be read then");
    assert_eq!(of(row(), "vector", 80.0).len(), 1, "a row that is too long");
    assert_eq!(of(json!({}), "vector", 80.0).len(), 1, "nothing cuts it off");
    assert_eq!(of(free(), "vector", 120.0).len(), 1, "nothing of it is left");

    let line = |y: f64, h: f64| {
        found_in(
            vec![
                frame("page", None, free()),
                node("vector", "in", Some("page"), json!({})),
            ],
            json!({ "page": [0, 0, 100, 100], "in": [-10, y, 150, h] }),
            json!({}),
        )
    };
    for h in [0.0, 0.5, 1.0, 2.0] {
        assert_eq!(line(50.0, h), NOTHING, "a line of a chart, {h} px high");
        assert_eq!(line(120.0, h).len(), 1, "below the page, {h} px high");
    }
    assert_eq!(line(100.0, 20.0).len(), 1, "it only touches the page");
}

#[test]
fn a_free_drawing_in_a_row_may_be_cut_off_too() {
    let cut = |free: bool| {
        let page = frame(
            "page",
            None,
            json!({ "layout": "row", "clip": true, "fill": "#FFFFFF" }),
        );
        let glow = node(
            "shape",
            "glow",
            Some("page"),
            json!({ "fill": "#FF0000", "free": free }),
        );
        let boxes = json!({ "page": [0, 0, 400, 300], "glow": [300, 100, 200, 100] });
        found_in(vec![page, glow], boxes, json!({}))
    };
    assert_eq!(cut(true), Vec::<String>::new());
    assert_eq!(cut(false).len(), 1);
}

/// In a group, the free of a layer does nothing. Its group is what the row has.
#[test]
fn in_a_group_it_counts_whether_the_group_is_free() {
    let cut = |group: bool, card: bool| {
        let ops = vec![
            frame(
                "page",
                None,
                json!({ "layout": "row", "clip": true, "fill": "#FFFFFF" }),
            ),
            node(
                "group",
                "outer",
                Some("page"),
                json!({ "free": group, "w": 200, "h": 100 }),
            ),
            node("group", "inner", Some("outer"), json!({ "w": 200, "h": 100 })),
            frame("card", Some("inner"), json!({ "fill": "#FF0000", "free": card })),
        ];
        let at = [300, 100, 200, 100];
        let boxes = json!({ "page": [0, 0, 400, 300], "outer": at, "inner": at, "card": at });
        found_in(ops, boxes, json!({})).len()
    };
    assert_eq!([cut(true, false), cut(false, true)], [0, 1]);
}

/// A radius of 8 says nothing about a gap of 8.
#[test]
fn a_token_is_only_named_for_what_it_is_used_for() {
    let of = |used: Value| {
        let ops = vec![frame("other", None, used), frame("a", None, json!({ "gap": 8 }))];
        let doc = build(&json!({ "small": 8 }), ops);
        let boxes = json!({ "other": [0, 0, 10, 10], "a": [20, 0, 10, 10] });
        found(&check(&doc, None, &drawn(boxes, json!({}))))
    };
    assert_eq!(of(json!({ "radius": "$small" })), NOTHING);
    for used in [
        json!({}),
        json!({ "padding": "$small" }),
        json!({ "padding": "$small", "radius": "$small" }),
    ] {
        assert_eq!(of(used.clone()).len(), 1, "{used}");
    }
}

#[test]
fn what_cannot_be_seen_does_not_overlap() {
    let of = |more: Value| {
        found_in(
            vec![frame("a", None, json!({ "fill": "#FF0000" })), frame("b", None, more)],
            json!({ "a": [0, 0, 50, 50], "b": [40, 40, 50, 50] }),
            json!({}),
        )
    };
    assert_eq!(of(json!({})), NOTHING);
    assert_eq!(of(json!({ "fill": "#FF0000", "opacity": 0 })), NOTHING);
    assert_eq!(of(json!({ "stroke": "#FF0000" })).len(), 1);
    let shadow = json!([{ "blur": 4, "color": "#000000" }]);
    assert_eq!(of(json!({ "shadows": shadow })).len(), 1);
}

/// A white card with one text, and what is found about it.
fn on_white(more: Value) -> Vec<String> {
    found_in(
        vec![
            frame("card", None, json!({ "fill": "#FFFFFF" })),
            text("t", Some("card"), more),
        ],
        json!({ "card": [0, 0, 100, 100], "t": [10, 10, 80, 40] }),
        json!({ "t": [10, 80, 1, false] }),
    )
}

#[test]
fn a_text_that_is_hard_to_read_is_found() {
    assert_eq!(
        on_white(json!({ "color": "#777777" })),
        [r##"contrast t: "t" has a contrast of 4.47, but needs 4.5: #777777 on #FFFFFF."##]
    );
    assert_eq!(on_white(json!({ "color": "#767676" })), NOTHING);
    assert_eq!(on_white(json!({ "color": "#777777", "size": 24 })), NOTHING);
    assert_eq!(
        on_white(json!({ "color": "#777777", "size": 19, "weight": 700 })),
        NOTHING
    );
    assert_eq!(
        on_white(json!({ "color": "#777777", "size": 19, "weight": 600 })).len(),
        1
    );
    assert_eq!(
        on_white(json!({ "color": "#AAAAAA", "size": 24 })),
        [r##"contrast t: "t" has a contrast of 2.32, but needs 3: #AAAAAA on #FFFFFF."##]
    );
    // Half transparent, so really grey.
    assert_eq!(
        on_white(json!({ "color": "#00000080" })),
        [r##"contrast t: "t" has a contrast of 4, but needs 4.5: #7F7F7F on #FFFFFF."##]
    );
    assert_eq!(on_white(json!({ "color": "#FFFFFF", "opacity": 0 })), NOTHING);
}

/// The opacity of a frame mixes both the text and its background with what is behind.
#[test]
fn opacity_and_tokens_count_for_contrast() {
    let of = |opacity: f64| {
        let ops = vec![
            frame("back", None, json!({ "fill": "$night" })),
            frame("card", Some("back"), json!({ "fill": "#FFFFFF", "opacity": opacity })),
            text("t", Some("card"), json!({ "color": "#777777", "size": "$small" })),
        ];
        let doc = build(&json!({ "night": "#000000", "small": 14 }), ops);
        let boxes = json!({ "back": [0, 0, 200, 200], "card": [0, 0, 100, 100], "t": [10, 10, 80, 20] });
        found(&check(&doc, None, &drawn(boxes, json!({ "t": [10, 80, 1, false] }))))
    };
    assert!(of(1.0)[0].contains("4.47"), "{:?}", of(1.0));
    assert!(of(0.5)[0].contains("2.79"), "{:?}", of(0.5));
}

#[test]
fn an_unclear_background_is_not_guessed() {
    let of = |ops: Vec<Value>, boxes: Value| {
        let findings = check(
            &build(&json!({}), ops),
            None,
            &drawn(boxes, json!({ "t": [10, 80, 1, false] })),
        );
        let contrast = found(&findings)
            .into_iter()
            .filter(|f| f.starts_with("contrast"))
            .count();
        (contrast, not_checked(&findings))
    };
    let white = || json!({ "color": "#FFFFFF" });
    let unclear = (0, json!(["t"]));
    let inside = || json!({ "card": [0, 0, 100, 100], "t": [10, 10, 80, 20], "behind": [0, 0, 100, 100] });
    let card = |more| frame("card", None, more);
    assert_eq!(
        of(vec![card(json!({})), text("t", Some("card"), white())], inside()),
        unclear,
        "no fill"
    );
    assert_eq!(
        of(
            vec![card(json!({ "fill": "#FFFFFF80" })), text("t", Some("card"), white())],
            inside()
        ),
        unclear
    );
    let half_out = json!({ "card": [0, 0, 50, 100], "t": [10, 10, 80, 20] });
    assert_eq!(
        of(
            vec![card(json!({ "fill": "#FFFFFF" })), text("t", Some("card"), white())],
            half_out
        ),
        unclear
    );
    let over = |kind: &str| {
        let behind = node(kind, "behind", Some("card"), json!({ "fill": "#FFFFFF" }));
        vec![
            card(json!({ "fill": "#000000" })),
            behind,
            text("t", Some("card"), white()),
        ]
    };
    assert_eq!(of(over("vector"), inside()), unclear, "a vector can have any shape");
    assert_eq!(
        of(over("frame"), inside()),
        (1, json!([])),
        "a box behind the text is its background"
    );
    // A picture made of parts lies behind the text.
    let mut parts = over("frame");
    parts.insert(2, frame("part", Some("behind"), json!({ "fill": "#000000" })));
    let mut boxes = inside();
    boxes["part"] = json!([0, 0, 50, 50]);
    assert_eq!(of(parts, boxes), unclear);
    // Later nodes are in front, not behind.
    let mut front = over("vector");
    front.swap(1, 2);
    assert_eq!(of(front, inside()), (0, json!([])));
}

/// The box of a text can be much wider than its words, and a color can be there without painting anything.
#[test]
fn what_paints_nothing_behind_a_text_is_not_its_background() {
    let price = |color: &str| text("t", Some("card"), json!({ "color": color }));
    let white = || frame("card", None, json!({ "fill": "#FFFFFF" }));
    let about = |ops: Vec<Value>, boxes: Value, lines: Value| {
        let findings = check(&build(&json!({}), ops), None, &drawn(boxes, lines));
        let contrast = found(&findings)
            .into_iter()
            .filter(|f| f.starts_with("contrast t"))
            .count();
        (contrast, not_checked(&findings))
    };
    let title = text("title", Some("card"), json!({ "w": 300 }));
    let beside = about(
        vec![white(), title, price("#CCCCCC")],
        json!({ "card": [0, 0, 300, 100], "title": [0, 0, 300, 23], "t": [200, 0, 50, 23] }),
        json!({ "title": [0, 60, 1, false], "t": [200, 50, 1, false] }),
    );
    assert_eq!(beside, (1, json!([])), "next to the words of the title");

    let clear = frame("wrapper", Some("card"), json!({ "fill": "#FFFFFF00", "w": 100 }));
    let around = about(
        vec![
            white(),
            clear,
            text("t", Some("wrapper"), json!({ "color": "#AAAAAA" })),
        ],
        json!({ "card": [0, 0, 300, 100], "wrapper": [0, 0, 100, 100], "t": [0, 0, 120, 23] }),
        json!({ "t": [0, 120, 1, false] }),
    );
    assert_eq!(around, (1, json!([])), "in a frame that is clear");
}

/// Claude Code does not show an answer that is too long. Names have no limit, and are often a copy of the text.
#[test]
fn long_names_are_cut_in_messages() {
    let long = "“word” ".repeat(200);
    let mut ops = vec![frame("p", None, json!({ "name": long }))];
    let mut boxes = json!({ "p": [0, 0, 100, 100] });
    for i in 0..60 {
        let id = format!("n{i}");
        ops.push(frame(&id, Some("p"), json!({ "name": long, "fill": "#FF0000" })));
        boxes[&id] = json!([i, i, 120, 120]);
    }
    let findings = check(&build(&json!({}), ops), None, &drawn(boxes, json!({})));
    let length = serde_json::to_string(&findings).expect("serializes").chars().count();
    assert!(findings.findings.len() == 50 && length < 20_000, "{length}");
}

#[test]
fn values_that_have_a_token_are_found() {
    let of = |tokens: Value, node: Value| {
        let doc = build(&tokens, vec![node]);
        found(&check(
            &doc,
            None,
            &drawn(json!({ "a": [0, 0, 100, 100] }), json!({ "a": [0, 0, 0, false] })),
        ))
    };
    assert_eq!(
        of(
            json!({ "white": "#FFFFFFFF" }),
            frame("a", None, json!({ "fill": "#ffffff" }))
        ),
        [r##"fixedValue a: The fill of "a" is #ffffff, the value of $white. Use the token if it means the same."##]
    );
    assert_eq!(
        of(
            json!({ "space": 16, "text": 16, "none": 0, "line": 1 }),
            frame("a", None, json!({ "gap": 16, "stroke": "#000000" }))
        ),
        [r#"fixedValue a: The gap of "a" is 16, the value of $space and $text. Use the token if one means the same."#]
    );
    let shadows = json!({ "shadows": [{ "color": "#000000" }, { "color": "#00000033" }] });
    assert_eq!(
        of(json!({ "shade": "#00000033" }), frame("a", None, shadows)),
        [
            r##"fixedValue a: The shadows[1].color of "a" is #00000033, the value of $shade. Use the token if it means the same."##
        ]
    );
    let all = of(
        json!({ "red": "#FF0000", "n": 7 }),
        frame(
            "a",
            None,
            json!({ "fill": "#FF0000", "stroke": "#FF0000", "strokeWidth": 7, "radius": 7, "gap": 7, "padding": 7 }),
        ),
    );
    assert_eq!(all.len(), 6, "{all:?}");
    assert_eq!(
        of(
            json!({ "red": "#FF0000", "n": 7 }),
            text("a", None, json!({ "color": "#FF0000", "size": 7 }))
        )
        .len(),
        2
    );
    let vector = json!({ "fill": "#FF0000", "stroke": "#FF0000", "strokeWidth": 7 });
    assert_eq!(
        of(json!({ "red": "#FF0000", "n": 7 }), node("vector", "a", None, vector)).len(),
        3
    );
    assert_eq!(
        of(json!({ "red": "#FF0000" }), frame("a", None, json!({ "fill": "$red" }))),
        NOTHING
    );
}

/// Nobody chose a default value, and an agent does not even see it when it reads the design.
/// Most of these numbers are measured, and people drag layers to them.
#[test]
fn a_place_or_size_with_the_number_of_a_token_is_no_finding() {
    let box_ = json!({ "x": 48, "y": 48, "w": 48, "h": 48, "layout": "row", "gap": 48 });
    let ops = vec![
        frame("a", None, box_),
        frame("b", None, json!({ "x": "$margin", "w": "$width" })),
    ];
    let doc = build(&json!({ "margin": 48, "width": 48 }), ops);
    let boxes = json!({ "a": [48, 48, 48, 48], "b": [200, 0, 48, 0] });
    let found = found(&check(&doc, None, &drawn(boxes, json!({}))));
    assert_eq!(found.len(), 1, "{found:?}");
    assert!(
        found[0].contains("gap") && found[0].contains("$margin") && !found[0].contains("$width"),
        "{found:?}"
    );
}

#[test]
fn a_default_value_is_not_a_fixed_one() {
    let of = |more: Value| {
        let ops = vec![
            frame("card", None, json!({ "fill": "$white" })),
            text("a", Some("card"), more),
        ];
        let doc = build(
            &json!({ "white": "#FFFFFF", "space": 16, "ink": "#1A1A1A", "big": 20 }),
            ops,
        );
        let boxes = json!({ "card": [0, 0, 100, 100], "a": [0, 0, 50, 28] });
        found(&check(&doc, None, &drawn(boxes, json!({ "a": [0, 50, 1, false] }))))
    };
    assert_eq!(of(json!({})), NOTHING);
    assert_eq!(of(json!({ "size": 20 })).len(), 1);
}

#[test]
fn a_last_line_of_one_word_is_found() {
    let of = |alone: bool| {
        let doc = build(&json!({}), vec![text("t", None, json!({ "w": 100 }))]);
        found(&check(
            &doc,
            None,
            &drawn(json!({ "t": [0, 0, 100, 100] }), json!({ "t": [0, 90, 2, alone] })),
        ))
    };
    assert_eq!(of(true), [r#"lastLine t: "t" ends in a line of one word."#]);
    assert_eq!(of(false), NOTHING);
}

#[test]
fn the_worst_come_first_and_the_rest_is_counted() {
    let mut ops = vec![frame("p", None, json!({}))];
    let mut boxes = json!({ "p": [0, 0, 100, 10_000] });
    for i in 0..60 {
        let id = format!("n{i}");
        ops.push(frame(&id, Some("p"), json!({ "fill": "#FF0000" })));
        boxes[&id] = json!([0, i * 100, 100, 50]);
    }
    ops.push(frame("wide", Some("p"), json!({ "stroke": "#000000" })));
    boxes["wide"] = json!([0, 9_000, 300, 50]);
    let doc = build(&json!({ "red": "#FF0000" }), ops);
    let findings = check(&doc, None, &drawn(boxes, json!({})));
    let list = found(&findings);
    assert_eq!((list.len(), findings.not_shown), (50, 11));
    assert!(
        list[0].starts_with("overflow wide") && list[1].starts_with("fixedValue n0"),
        "{list:?}"
    );
    assert!(list[49].starts_with("fixedValue n48"), "in drawing order: {}", list[49]);
}

#[test]
fn only_what_was_asked_for_is_reported() {
    let red = || json!({ "fill": "#FF0000" });
    let ops = vec![
        frame("a", None, json!({})),
        frame("b", Some("a"), red()),
        frame("c", Some("b"), red()),
        frame("d", Some("a"), red()),
        text("words_b", Some("b"), json!({})),
        text("words_d", Some("d"), json!({})),
    ];
    let doc = build(&json!({ "red": "#FF0000" }), ops);
    // "d" is not measured, as when only a part is drawn. "b" is under "d2", which is outside of "b".
    let drawing = drawn(
        json!({ "a": [0, 0, 100, 100], "b": [0, 0, 50, 50], "c": [0, 0, 50, 50] }),
        json!({}),
    );
    let ids = |node| -> Vec<String> {
        let list = found(&check(&doc, node, &drawing));
        list.iter()
            .map(|f| f.split(':').next().unwrap_or_default().to_owned())
            .collect()
    };
    assert_eq!(
        ids(None),
        ["fixedValue b", "fixedValue c"],
        "nothing about a node that was not drawn"
    );
    assert_eq!(ids(Some("c")), ["fixedValue c"]);
    let drawing = drawn(
        json!({ "a": [0, 0, 100, 100], "b": [0, 0, 50, 50], "c": [0, 0, 50, 50], "d": [40, 40, 50, 50],
            "words_b": [0, 0, 20, 22], "words_d": [60, 60, 20, 22] }),
        json!({ "words_b": [0, 20, 1, false], "words_d": [60, 20, 1, false] }),
    );
    let about = |node| {
        found(&check(&doc, node, &drawing))
            .iter()
            .filter(|f| f.starts_with("overlap d"))
            .count()
    };
    assert_eq!(
        (about(Some("b")), about(Some("d")), about(Some("c"))),
        (1, 1, 0),
        "either of the two"
    );
    assert!(
        doc.check(&["x".to_owned()], &drawing)
            .expect_err("no such node")
            .to_string()
            .contains("\"x\"")
    );
    assert!(
        doc.crop(Some("x"), &drawing)
            .expect_err("no such node")
            .to_string()
            .contains("\"x\"")
    );
}

/// A picture has every node in it, with 32 px of room around.
#[test]
fn the_crop_holds_all_that_can_be_seen() {
    let of = |clip: bool, node: Option<&str>, x: f64| {
        let ops = vec![
            frame("a", None, json!({ "clip": clip })),
            frame("b", Some("a"), json!({})),
        ];
        let drawing = drawn(json!({ "a": [0, 0, 100, 100], "b": [x, 10, 50, 50] }), json!({}));
        let Crop { x, y, w, h, scale } = build(&json!({}), ops).crop(node, &drawing).expect("crops");
        (x, y, w, h, scale)
    };
    assert_eq!(of(false, None, 0.0), (-32.0, -32.0, 164.0, 164.0, 2.0));
    assert_eq!(of(false, None, 80.0), (-32.0, -32.0, 194.0, 164.0, 2.0));
    assert_eq!(
        of(true, None, 80.0),
        (-32.0, -32.0, 164.0, 164.0, 2.0),
        "the rest is hidden"
    );
    assert_eq!(of(false, Some("b"), 80.0), (48.0, -22.0, 114.0, 114.0, 2.0));
    let (_, _, w, _, scale) = of(false, None, 20_000.0);
    assert!(scale < 0.1 && (w * scale - 1568.0).abs() < 0.001, "{w} at {scale}");
    assert_eq!(of(false, None, -1000.0).4, 1568.0 / 1164.0);
}

/// Otherwise something far away that nobody can see makes everything else too small to read.
#[test]
fn what_cannot_be_seen_is_not_in_the_crop() {
    let hidden = |id: &str, parent| frame(id, parent, json!({ "opacity": 0 }));
    let ops = vec![
        frame("a", None, json!({})),
        hidden("far", None),
        frame("in", Some("far"), json!({})),
    ];
    let boxes = json!({ "a": [0, 0, 100, 100], "far": [20_000, 0, 100, 100], "in": [30_000, 0, 100, 100] });
    let (doc, drawing) = (build(&json!({}), ops), drawn(boxes, json!({})));
    let of = |node| doc.crop(node, &drawing).map(|crop| (crop.x, crop.w));
    assert_eq!(of(None), Ok((-32.0, 164.0)));
    assert_eq!(of(Some("far")).expect("was asked for").0, 19_968.0);
    let alone = build(&json!({}), vec![hidden("far", None)]);
    let error = alone.crop(None, &drawing).expect_err("nothing to see").to_string();
    assert!(error.contains("opacity"), "{error}");
}

#[test]
fn the_crop_holds_words_outside_of_their_box_and_is_never_empty() {
    let doc = build(&json!({}), vec![text("t", None, json!({}))]);
    let of = |boxes: Value, lines: Value| {
        let Crop { x, y, w, h, .. } = doc.crop(None, &drawn(boxes, lines)).expect("crops");
        (x, y, w, h)
    };
    assert_eq!(
        of(json!({ "t": [0, 0, 10, 10] }), json!({ "t": [-20, 60, 1, false] })),
        (-52.0, -32.0, 124.0, 87.0)
    );
    assert_eq!(
        of(json!({ "t": [5.5, 0, 0, 0] }), json!({})),
        (-27.0, -32.0, 65.0, 64.0),
        "whole pixels"
    );
}

/// The picture on a card is small, so of a long page only the top is worth showing.
#[test]
fn a_card_shows_what_a_screen_shows_first() {
    let of = |w: f64, h: f64| {
        let doc = build(&json!({}), vec![frame("a", None, json!({}))]);
        let Crop { x, y, w, h, scale } = doc
            .card(&drawn(json!({ "a": [0, 0, w, h] }), json!({})))
            .expect("crops");
        (x, y, w, h, scale)
    };
    assert_eq!(
        of(1000.0, 5000.0),
        (-40.0, -40.0, 1080.0, 940.0, 640.0 / 1080.0),
        "a long page: at least 900 px"
    );
    let (_, _, w, h, _) = of(2000.0, 5000.0);
    assert_eq!((w, h), (2160.0, 1620.0), "a large page: as much as fills the card");
    assert_eq!(
        of(400.0, 800.0),
        (-32.0, -32.0, 464.0, 864.0, 640.0 / 864.0),
        "a phone: whole"
    );
    assert_eq!(of(4000.0, 500.0).2, 4320.0, "pages side by side: all of them");
    assert_eq!(of(50.0, 50.0).4, 2.0, "an icon is not blown up more than that");
    let empty = Doc::empty("Empty")
        .expect("has a name")
        .card(&drawn(json!({}), json!({})));
    assert!(
        empty
            .expect_err("nothing to see")
            .to_string()
            .contains("nothing to see")
    );
}

/// Checks 5,000 nodes or more, which has to take less than 200 ms.
fn check_in_time(what: &str, ops: Vec<Value>, boxes: Value, lines: Value) -> Findings {
    let (doc, drawing) = (build(&json!({}), ops), drawn(boxes, lines));
    let start = std::time::Instant::now();
    let findings = check(&doc, None, &drawing);
    let time = start.elapsed();
    assert!(time.as_millis() < 200, "{what}: {time:?}");
    findings
}

#[test]
#[cfg_attr(debug_assertions, ignore = "measures a release build")]
fn large_designs_are_checked_quickly() {
    let page = || vec![frame("p", None, json!({ "fill": "#FFFFFF" }))];
    let grey = || json!({ "color": "#777777" });

    // Every text partly covers every other one.
    let (mut ops, mut boxes, mut lines) = (page(), json!({ "p": [0, 0, 100, 100] }), json!({}));
    for i in 0..5_000 {
        let (id, at) = (format!("n{i}"), f64::from(i) / 100.0);
        ops.push(text(&id, Some("p"), grey()));
        boxes[&id] = json!([at, at, 60, 60]);
        lines[&id] = json!([at, 60, 1, true]);
    }
    let findings = check_in_time("a heap", ops, boxes, lines);
    assert!(findings.not_shown > 1_000_000, "{}", findings.not_shown);

    // Cards that all lie in the same place, each hiding the text in every one before it.
    let (mut ops, mut boxes, mut lines) = (page(), json!({ "p": [0, 0, 100, 100] }), json!({}));
    for i in 0..2_500 {
        let (id, card) = (format!("n{i}"), format!("card{i}"));
        ops.push(frame(&card, Some("p"), json!({ "fill": "#FFFFFF" })));
        ops.push(text(&id, Some(&card), json!({})));
        boxes[&card] = json!([0, 0, 100, 100]);
        boxes[&id] = json!([0, 0, 60, 22.4]);
        lines[&id] = json!([0, 60, 1, false]);
    }
    let findings = check_in_time("a pile", ops, boxes, lines);
    assert!(findings.not_shown > 1_000_000, "{}", findings.not_shown);

    // A long page: one column of texts, straight in the page or each in a row of its own.
    for rows in [false, true] {
        let (mut ops, mut boxes, mut lines) = (page(), json!({ "p": [0, 0, 100, 150_000] }), json!({}));
        for i in 0..5_000 {
            let (id, row) = (format!("n{i}"), format!("r{i}"));
            let at = json!([0, i * 30, 60, 22.4]);
            if rows {
                ops.push(frame(&row, Some("p"), json!({})));
                boxes[&row] = at.clone();
            }
            ops.push(text(&id, Some(if rows { &row } else { "p" }), grey()));
            boxes[&id] = at;
            lines[&id] = json!([0, 60, 1, false]);
        }
        let findings = check_in_time(if rows { "rows" } else { "a column" }, ops, boxes, lines);
        assert_eq!(
            (findings.findings.len(), findings.not_shown),
            (50, 4_950),
            "all are too light"
        );
    }

    // A picture of many parts behind many texts.
    let (mut ops, mut boxes, mut lines) = (page(), json!({ "p": [0, 0, 100, 150_000] }), json!({}));
    ops.push(frame("parts", Some("p"), json!({})));
    boxes["parts"] = json!([0, 0, 100, 150_000]);
    for i in 0..5_000 {
        let (id, part) = (format!("n{i}"), format!("part{i}"));
        ops.push(frame(&part, Some("parts"), json!({ "fill": "#000000" })));
        boxes[&part] = json!([70, i * 30, 20, 30]);
        ops.push(text(&id, Some("p"), grey()));
        boxes[&id] = json!([0, i * 30, 60, 22.4]);
        lines[&id] = json!([0, 60, 1, false]);
    }
    let findings = check_in_time("parts", ops, boxes, lines);
    assert!(
        findings.contrast_not_checked.is_empty(),
        "the parts are next to the texts"
    );
}

fn shape(id: &str, parent: Option<&str>, more: Value) -> Value {
    node("shape", id, parent, more)
}

/// A white page of 400 x 300 with what is given on it.
fn on_a_page(mut ops: Vec<Value>) -> Doc {
    ops.insert(0, frame("page", None, json!({ "w": 400, "h": 300, "fill": "#FFFFFF" })));
    build(&json!({}), ops)
}

#[test]
fn a_label_on_a_rectangle_is_compared_with_its_color() {
    let label = |color| {
        on_a_page(vec![
            shape("button", Some("page"), json!({ "fill": "#D6006C" })),
            text("label", Some("page"), json!({ "color": color })),
        ])
    };
    let drawing = drawn(
        json!({ "page": [0, 0, 400, 300], "button": [20, 20, 160, 48], "label": [40, 32, 100, 22] }),
        json!({ "label": [40, 100, 1, false] }),
    );
    assert_eq!(found(&check(&label("#FFFFFF"), None, &drawing)), [""; 0]);
    let wrong = found(&check(&label("#1A1A1A"), None, &drawing));
    assert!(
        matches!(&wrong[..], [one] if one.starts_with("contrast label") && one.contains("#D6006C")),
        "{wrong:?}"
    );
}

#[test]
fn a_label_that_is_too_long_for_its_rectangle_is_found_and_so_is_a_hidden_one() {
    let boxes = json!({ "page": [0, 0, 400, 300], "button": [20, 20, 80, 48], "label": [40, 32, 100, 22] });
    let drawing = drawn(boxes, json!({ "label": [40, 100, 1, false] }));
    let button = shape("button", Some("page"), json!({ "fill": "#FFFFFF" }));
    let label = text("label", Some("page"), json!({}));
    let long = found(&check(&on_a_page(vec![button.clone(), label.clone()]), None, &drawing));
    assert!(
        matches!(&long[..], [one] if one.starts_with("overlap label")),
        "{long:?}"
    );
    let hidden = found(&check(&on_a_page(vec![label, button]), None, &drawing));
    assert!(
        matches!(&hidden[..], [one] if one.starts_with("overlap button")),
        "{hidden:?}"
    );
}

/// The corners of its box are not part of an ellipse.
#[test]
fn words_are_only_on_an_ellipse_where_it_is() {
    let doc = on_a_page(vec![
        shape("sun", Some("page"), json!({ "kind": "ellipse", "fill": "#1A1A1A" })),
        text("label", Some("page"), json!({ "color": "#FFFFFF" })),
    ]);
    let boxes = |x: i32, y: i32| json!({ "page": [0, 0, 400, 300], "sun": [0, 0, 200, 200], "label": [x, y, 60, 22] });
    let at = |x: i32, y: i32| check(&doc, None, &drawn(boxes(x, y), json!({ "label": [x, 60, 1, false] })));
    assert!(at(70, 89).contrast_not_checked.is_empty(), "in the middle");
    assert_eq!(at(2, 2).contrast_not_checked.len(), 1, "in a corner");
}

/// As a path that only has a stroke, such as a line under a word.
#[test]
fn a_line_over_a_text_is_no_mistake() {
    let doc = on_a_page(vec![
        text("title", Some("page"), json!({})),
        node("line", "under", Some("page"), json!({ "strokeWidth": 4 })),
    ]);
    let boxes = json!({ "page": [0, 0, 400, 300], "title": [20, 20, 100, 22], "under": [10, 36, 140, 4] });
    assert_eq!(
        found(&check(
            &doc,
            None,
            &drawn(boxes, json!({ "title": [20, 100, 1, false] }))
        )),
        [""; 0]
    );
}

/// Nobody chose the color of a line that has none of its own.
#[test]
fn only_a_chosen_color_of_a_line_should_be_a_token() {
    let line = |more| {
        build(
            &json!({ "ink": "#1A1A1A", "brand": "#D6006C" }),
            vec![node("line", "a", None, more)],
        )
    };
    let drawing = drawn(json!({ "a": [0, 0, 100, 1] }), json!({}));
    assert_eq!(found(&check(&line(json!({})), None, &drawing)), [""; 0]);
    let fixed = found(&check(&line(json!({ "stroke": "#D6006C" })), None, &drawing));
    assert!(matches!(&fixed[..], [one] if one.contains("$brand")), "{fixed:?}");
}

/// As the window measures it: the letters of a text, from the top left of its box, as `[x, y, w, h]`.
fn with_letters(mut drawing: Drawing, letters: &[(&str, [f64; 4])]) -> Drawing {
    for (id, [x, y, w, h]) in letters {
        let written = drawing.get_mut(*id).and_then(|drawn| drawn.text.as_mut());
        let seen = json!({ "x": x, "y": y, "w": w, "h": h, "baseline": y + h });
        written.expect("is a text").letters = Some(serde_json::from_value(seen).expect("letters"));
    }
    drawing
}

/// The box of a large word is twice as high as its letters.
#[test]
fn words_only_overlap_where_their_letters_are() {
    let ops = vec![
        frame("page", None, json!({ "fill": "#FFFFFF" })),
        text("word", Some("page"), json!({ "size": 500, "lineHeight": 1 })),
        text("heading", Some("page"), json!({ "size": 50, "lineHeight": 1 })),
    ];
    let doc = build(&json!({}), ops);
    let boxes = json!({ "page": [0, 0, 1000, 1000], "word": [0, 200, 900, 500], "heading": [20, 180, 500, 50] });
    let lines = json!({ "word": [0, 900, 1, false], "heading": [20, 500, 1, false] });
    let drawing = drawn(boxes, lines);
    assert_eq!(found(&check(&doc, None, &drawing)).len(), 1, "without its letters");
    let below = [
        ("word", [0.0, 130.0, 900.0, 260.0]),
        ("heading", [0.0, 10.0, 500.0, 36.0]),
    ];
    assert_eq!(
        found(&check(&doc, None, &with_letters(drawing.clone(), &below))),
        NOTHING
    );
    let higher = [
        ("word", [0.0, 5.0, 900.0, 385.0]),
        ("heading", [0.0, 10.0, 500.0, 36.0]),
    ];
    assert_eq!(found(&check(&doc, None, &with_letters(drawing, &higher))).len(), 1);
}

/// A heading that starts beside a photo and goes on over it.
#[test]
fn words_over_the_edge_of_a_photo_are_only_found_where_they_are_hard_to_read() {
    let ops = |more: Value| {
        let mut heading = json!({ "size": 40, "lineHeight": 1, "color": "#111111" });
        heading
            .as_object_mut()
            .expect("is an object")
            .extend(more.as_object().cloned().unwrap_or_default());
        vec![
            frame("page", None, json!({ "fill": "#FFFFFF" })),
            frame(
                "photo",
                Some("page"),
                json!({ "picture": { "file": "0123456789abcdef.png" } }),
            ),
            text("heading", Some("page"), heading),
        ]
    };
    let boxes = json!({ "page": [0, 0, 1000, 600], "photo": [500, 0, 500, 600], "heading": [50, 100, 500, 40] });
    let drawing = drawn(boxes, json!({ "heading": [50, 500, 1, false] }));
    // The page is white, and the photo has one color.
    let seen = |more: Value, node: Option<&str>, photo: [u8; 3]| {
        let doc = build(&json!({}), ops(more));
        let mut findings = check(&doc, node, &drawing);
        let before = found(&findings);
        let hidden = findings.unclear();
        doc.check_on_picture(&mut findings, &drawing, &hidden, |area, _| {
            let on_photo = |x: f64| if x < 500.0 { [255; 3] } else { photo };
            (0..100)
                .map(|i| on_photo(area.x + area.w * f64::from(i) / 100.0))
                .collect()
        });
        (before, found(&findings))
    };
    let (before, after) = seen(json!({}), None, [230, 230, 230]);
    assert_eq!((before.len(), after), (1, vec![]), "easy to read all along");
    // Only the last tenth of it, which is too little to make the whole text hard to read.
    let (_, after) = seen(json!({}), None, [20, 20, 20]);
    assert_eq!(
        after,
        ["overlap heading: \"heading\" covers 50 x 40 px of \"photo\" (photo)."]
    );
    let (_, after) = seen(json!({ "opacity": 0.9, "blur": 3 }), None, [230, 230, 230]);
    assert_eq!(after, NOTHING, "a soft text is a drawing");
    // Only the picture says how well it can be read, and that has no room for a text that was not asked for.
    assert_eq!(seen(json!({}), Some("photo"), [20, 20, 20]).0, NOTHING);
    assert_eq!(seen(json!({}), Some("heading"), [20, 20, 20]).1.len(), 1);
}

/// A word behind a person: over the photo, and under a cut-out copy of it.
#[test]
fn what_is_intended_is_only_counted() {
    let ops = |intended: Value| {
        vec![
            frame("page", None, json!({ "fill": "#FFFFFF" })),
            text("word", Some("page"), json!({ "color": "#CCCCCC" })),
            frame(
                "person",
                Some("page"),
                json!({ "fill": "#112233", "intended": intended }),
            ),
        ]
    };
    let boxes = json!({ "page": [0, 0, 100, 100], "word": [10, 10, 80, 24], "person": [20, 0, 50, 90] });
    let drawing = drawn(boxes, json!({ "word": [10, 80, 1, false] }));
    let of = |intended: Value| {
        let findings = check(&build(&json!({}), ops(intended)), None, &drawing);
        let json = serde_json::to_value(&findings).expect("serializes");
        (found(&findings).len(), json.get("intended").cloned())
    };
    let (all, count) = of(json!([]));
    assert_eq!(count, None);
    assert_eq!(of(json!(["overlap"])), (all - 1, Some(json!(1))));
    assert_eq!(
        of(json!(["contrast", "lastLine"])),
        (all, None),
        "another kind of finding"
    );
}

/// Its color on a photo is as it should be, so nobody has to look at it again.
#[test]
fn contrast_that_is_intended_is_not_looked_for_in_the_picture() {
    let ops = |intended: Value| {
        vec![
            frame("photo", None, json!({ "picture": { "file": "0123456789abcdef.png" } })),
            text("word", Some("photo"), json!({ "intended": intended })),
        ]
    };
    let drawing = drawn(
        json!({ "photo": [0, 0, 100, 100], "word": [10, 10, 80, 24] }),
        json!({ "word": [10, 80, 1, false] }),
    );
    let of = |intended: Value| not_checked(&check(&build(&json!({}), ops(intended)), None, &drawing));
    assert_eq!((of(json!([])), of(json!(["contrast"]))), (json!(["word"]), json!([])));
}

/// The white of a shine on metal is not the white of the texts.
#[test]
fn a_color_in_a_gradient_only_has_a_token_that_is_used_in_one() {
    let shine = |color: &str| json!({ "type": "linear", "stops": [{ "color": color, "at": 0 }, { "color": "#8899AA", "at": 1 }] });
    let of = |used: Vec<Value>| {
        let mut ops = vec![frame("metal", None, json!({ "fill": shine("#FFFFFF") }))];
        ops.extend(used);
        let doc = build(&json!({ "white": "#FFFFFF" }), ops);
        let boxes = json!({ "metal": [0, 0, 10, 10], "other": [20, 0, 10, 10], "words": [40, 0, 40, 24] });
        found(&check(&doc, None, &drawn(boxes, json!({}))))
    };
    let words = text("words", None, json!({ "color": "$white" }));
    let card = frame("other", None, json!({ "fill": "$white" }));
    let gradient = frame("other", None, json!({ "fill": shine("$white") }));
    assert_eq!(of(vec![words.clone()]), NOTHING);
    assert_eq!(of(vec![words.clone(), card]), NOTHING);
    assert_eq!(of(vec![words, gradient]).len(), 1);
    assert_eq!(of(vec![]).len(), 1, "nobody knows yet what it is for");
    // The other way around, a plain color can still be that of a gradient.
    let plain = frame("other", None, json!({ "fill": "#FFFFFF" }));
    assert_eq!(
        of(vec![frame("words", None, json!({ "fill": shine("$white") })), plain]).len(),
        2
    );
}

/// Each part has a picture of its own, and a text is only in some of them.
#[test]
fn several_parts_are_checked_together_and_each_in_its_own_picture() {
    let photo = |id: &str| frame(id, None, json!({ "picture": { "file": "0123456789abcdef.png" } }));
    let words = |id: &str, parent: &str| text(id, Some(parent), json!({ "color": "#111111" }));
    let ops = vec![
        photo("a"),
        words("in-a", "a"),
        photo("b"),
        words("in-b", "b"),
        photo("c"),
        words("in-c", "c"),
    ];
    let doc = build(&json!({}), ops);
    let boxes = json!({
        "a": [0, 0, 100, 100], "in-a": [10, 10, 80, 24], "b": [200, 0, 100, 100], "in-b": [210, 10, 80, 24],
        "c": [400, 0, 100, 100], "in-c": [410, 10, 80, 24],
    });
    let lines = json!({ "in-a": [10, 80, 1, false], "in-b": [210, 80, 1, false], "in-c": [410, 80, 1, false] });
    let drawing = drawn(boxes, lines);
    let mut findings = doc.check(&["b", "a"].map(str::to_owned), &drawing).expect("checks");
    assert_eq!(not_checked(&findings), json!(["in-a", "in-b"]));
    let of_b = doc.only_in(Some("b"), &findings.contrast_not_checked);
    assert_eq!(of_b.iter().map(|id| id.as_str()).collect::<Vec<_>>(), ["in-b"]);
    assert_eq!(doc.only_in(None, &findings.contrast_not_checked).len(), 2);
    doc.check_on_picture(&mut findings, &drawing, &of_b, |_, _| vec![[255; 3]; 4]);
    assert_eq!((not_checked(&findings), found(&findings).len()), (json!(["in-a"]), 0));
    let of_a = doc.only_in(Some("a"), &findings.unclear());
    doc.check_on_picture(&mut findings, &drawing, &of_a, |_, _| vec![[0; 3]; 4]);
    assert_eq!((not_checked(&findings), found(&findings).len()), (json!([]), 1));
}

/// One end of a gradient can be read and the other cannot, so it stays unclear. It is not hidden in a second picture.
#[test]
fn only_texts_that_are_hidden_in_a_picture_are_checked_in_it() {
    let doc = build(
        &json!({}),
        vec![
            frame("photo", None, json!({ "picture": { "file": "0123456789abcdef.png" } })),
            text("a", Some("photo"), json!({ "color": "#111111" })),
            text("b", Some("photo"), json!({ "color": "#111111" })),
        ],
    );
    let boxes = json!({ "photo": [0, 0, 200, 200], "a": [10, 10, 80, 24], "b": [10, 100, 80, 24] });
    let drawing = drawn(boxes, json!({ "a": [10, 80, 1, false], "b": [10, 80, 1, false] }));
    let mut findings = check(&doc, None, &drawing);
    let only_b = doc.only_in(Some("b"), &findings.unclear());
    doc.check_on_picture(&mut findings, &drawing, &only_b, |_, _| vec![[17; 3]; 4]);
    assert_eq!(not_checked(&findings), json!(["a"]));
    assert_eq!(found(&findings).len(), 1);
}

/// A page, a photo on its right half and texts that go on over it by 50 px.
fn captions(count: usize, more: &Value) -> (Vec<Value>, Drawing) {
    let mut ops = vec![
        frame("page", None, json!({ "fill": "#FFFFFF" })),
        frame(
            "photo",
            Some("page"),
            json!({ "picture": { "file": "0123456789abcdef.png" } }),
        ),
    ];
    let mut boxes = json!({ "page": [0, 0, 1000, 6000], "photo": [500, 0, 500, 6000] });
    let mut lines = json!({});
    for i in 0..count {
        let id = format!("caption-{i}");
        ops.push(text(&id, Some("page"), more.clone()));
        boxes[&id] = json!([50, 100 * i, 500, 24]);
        lines[&id] = json!([50, 500, 1, false]);
    }
    (ops, drawn(boxes, lines))
}

#[test]
fn words_over_a_photo_are_checked_there_also_when_their_contrast_is_intended() {
    let (ops, drawing) = captions(1, &json!({ "color": "#111111", "intended": ["contrast"] }));
    let doc = build(&json!({}), ops);
    let mut findings = check(&doc, None, &drawing);
    assert_eq!(not_checked(&findings), json!([]));
    let hidden = findings.unclear();
    assert_eq!(hidden.len(), 1, "the picture still has to leave it out");
    let mut dark = findings.clone();
    doc.check_on_picture(&mut findings, &drawing, &hidden, |_, _| vec![[255; 3]; 4]);
    assert_eq!(found(&findings), NOTHING);
    doc.check_on_picture(&mut dark, &drawing, &hidden, |_, _| vec![[17; 3]; 4]);
    assert_eq!(found(&dark).len(), 1);
}

#[test]
fn words_that_can_be_read_on_a_photo_leave_room_for_the_real_findings() {
    let (mut ops, mut drawing) = captions(55, &json!({ "color": "#111111" }));
    ops.push(text("pale", Some("page"), json!({ "color": "#EEEEEE" })));
    let more = drawn(
        json!({ "pale": [50, 5900, 100, 24] }),
        json!({ "pale": [50, 100, 1, false] }),
    );
    drawing.extend(more);
    let doc = build(&json!({}), ops);
    let mut findings = check(&doc, None, &drawing);
    let all = found(&findings);
    assert_eq!(
        (all.len(), all[0].starts_with("overlap")),
        (50, true),
        "without a picture they count"
    );
    let hidden = findings.unclear();
    doc.check_on_picture(&mut findings, &drawing, &hidden, |_, _| vec![[255; 3]; 4]);
    let left = found(&findings);
    assert!(left.len() == 1 && left[0].starts_with("contrast pale"), "{left:?}");
    assert_eq!(findings.settled().not_shown, 0);
}
