//! Gradients: how they are read and written, their tokens, and the checks on them.

use magenta_core::{Doc, Drawing, Findings, OPS_SCHEMA, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

const WHITE: &str = "#FFFFFF";

fn apply(doc: &Doc, ops: Value) -> Result<Doc, String> {
    let ops = parse_ops(ops).map_err(|e| e.to_string())?;
    apply_ops(doc, &ops).map_err(|e| e.to_string())
}

/// A design with a frame that has this fill, and one color and one number token.
fn filled(fill: Value) -> Result<Doc, String> {
    let empty = Doc::empty("T").expect("has a name");
    apply(
        &empty,
        json!([
            { "op": "set_token", "name": "brand", "value": "#D6006C" },
            { "op": "set_token", "name": "space", "value": 8 },
            { "op": "create", "parent": null, "node": { "id": "a", "name": "A", "type": "frame", "fill": fill } },
        ]),
    )
}

fn saved(doc: &Doc) -> Value {
    serde_json::from_str(&doc.to_json()).expect("is JSON")
}

fn stops(colors: &[&str]) -> Value {
    let last = colors.len() - 1;
    let stop = |(i, color)| json!({ "at": i as f64 / last as f64, "color": color });
    colors.iter().enumerate().map(stop).collect()
}

fn linear(colors: &[&str]) -> Value {
    json!({ "type": "linear", "stops": stops(colors) })
}

#[test]
fn a_gradient_gets_its_defaults_and_is_read_back() {
    let doc = filled(linear(&[WHITE, "$brand"])).expect("applies");
    let ends = json!([{ "at": 0, "color": WHITE }, { "at": 1, "color": "$brand" }]);
    assert_eq!(
        saved(&doc)["nodes"]["a"]["fill"],
        json!({ "type": "linear", "angle": 180, "stops": ends })
    );
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);

    let doc = filled(json!({ "type": "radial", "stops": ends })).expect("applies");
    assert_eq!(
        saved(&doc)["nodes"]["a"]["fill"],
        json!({ "type": "radial", "x": 0.5, "y": 0.5, "radius": 0.5, "stops": ends })
    );
}

#[test]
fn a_gradient_can_go_from_one_point_to_another() {
    let ends = json!([{ "at": 0, "color": WHITE }, { "at": 1, "color": "$brand" }]);
    let fill = json!({ "type": "linear", "from": [0.2, -0.5], "to": [1, 0.75], "stops": ends });
    let doc = filled(fill.clone()).expect("applies");
    assert_eq!(saved(&doc)["nodes"]["a"]["fill"], fill, "without an angle");
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
}

#[test]
fn strokes_texts_and_vectors_take_gradients_too() {
    let doc = filled(json!(WHITE)).expect("applies");
    let paint = linear(&[WHITE, "$brand"]);
    let doc = apply(
        &doc,
        json!([
            { "op": "update", "id": "a", "props": { "stroke": paint } },
            { "op": "create", "parent": null, "node": { "id": "t", "name": "T", "type": "text", "text": "Hi", "color": paint } },
            { "op": "create", "parent": null, "node": { "id": "v", "name": "V", "type": "vector", "viewBox": [0, 0, 1, 1], "path": "M0 0", "fill": paint, "stroke": paint } },
        ]),
    )
    .expect("applies");
    for (id, property) in [("a", "stroke"), ("t", "color"), ("v", "fill"), ("v", "stroke")] {
        assert_eq!(saved(&doc)["nodes"][id][property]["type"], "linear", "{id}.{property}");
    }
}

#[test]
fn a_wrong_gradient_is_refused_with_what_is_allowed() {
    let stop = |at: f64| json!({ "at": at, "color": WHITE });
    let with = |stops: Value| json!({ "type": "linear", "stops": stops });
    let cases = [
        (
            json!({ "type": "conic", "stops": stops(&[WHITE, WHITE]) }),
            "\"conic\" is not a type of gradient; use linear or radial",
        ),
        (
            json!({ "stops": stops(&[WHITE, WHITE]) }),
            "null is not a type of gradient; use linear or radial",
        ),
        (json!({ "type": "linear" }), "missing field `stops`"),
        (with(json!([stop(0.0)])), "a gradient has 2 to 8 stops; got 1"),
        (
            with((0..9).map(|_| stop(0.5)).collect()),
            "a gradient has 2 to 8 stops; got 9",
        ),
        (
            with(json!([stop(0.0), stop(1.5)])),
            "stops[1].at: 1.5 is not allowed; use a number from 0 to 1",
        ),
        (
            with(json!([stop(0.6), stop(0.4)])),
            "the stops go from the lowest at to the highest; 0.4 comes after 0.6",
        ),
        (
            with(json!([stop(0.0), { "at": 1, "color": "red" }])),
            "\"red\" is not a color",
        ),
        (with(json!([[0, WHITE], [1, WHITE]])), "an object with named properties"),
        (
            json!({ "type": "linear", "x": 1, "stops": stops(&[WHITE, WHITE]) }),
            "unknown field `x`",
        ),
        (
            json!({ "type": "radial", "radius": 0, "stops": stops(&[WHITE, WHITE]) }),
            "radius: 0 is not allowed; use a number above 0",
        ),
        (json!(12), "12 is not a color"),
        (
            json!({ "type": "linear", "from": [0, 0], "stops": stops(&[WHITE, WHITE]) }),
            "from and to go together",
        ),
        (
            json!({ "type": "linear", "to": [0, 0], "angle": 90, "stops": stops(&[WHITE, WHITE]) }),
            "use an angle, or from and to",
        ),
        (
            json!({ "type": "linear", "from": [0, 0], "to": [1, 1], "angle": 90, "stops": stops(&[WHITE, WHITE]) }),
            "use an angle, or from and to",
        ),
        (
            json!({ "type": "linear", "from": [0.5, 0], "to": [0.5, 0], "stops": stops(&[WHITE, WHITE]) }),
            "from and to are the same point",
        ),
        (
            json!({ "type": "linear", "from": [0], "to": [1, 1], "stops": stops(&[WHITE, WHITE]) }),
            "from: use x and y as parts of the box, such as [0, 0.5]",
        ),
        (
            json!({ "type": "radial", "from": [0, 0], "stops": stops(&[WHITE, WHITE]) }),
            "unknown field `from`",
        ),
    ];
    for (fill, message) in cases {
        let error = filled(fill.clone()).expect_err("is wrong");
        assert!(error.contains(message), "{fill}\n{error}");
        assert!(error.contains("fill"), "names the property: {error}");
    }
}

#[test]
fn a_shadow_has_one_color() {
    let doc = filled(json!(WHITE)).expect("applies");
    let shadow = json!([{ "op": "update", "id": "a", "props": { "shadows": [{ "color": linear(&[WHITE, WHITE]) }] } }]);
    assert!(apply(&doc, shadow).expect_err("is refused").contains("is not a color"));
}

#[test]
fn tokens_in_a_gradient_must_exist_and_are_in_use() {
    let error = filled(linear(&[WHITE, "$nope"])).expect_err("is missing");
    assert!(
        error.contains("a.fill.stops[1].color uses missing token $nope"),
        "{error}"
    );
    let error = filled(linear(&["$space", WHITE])).expect_err("is a number");
    assert!(
        error.contains("a.fill.stops[0].color needs a color, but $space is not one"),
        "{error}"
    );

    let doc = filled(linear(&[WHITE, "$brand"])).expect("applies");
    let delete = json!([{ "op": "set_token", "name": "brand", "value": null }]);
    assert!(apply(&doc, delete).expect_err("is in use").contains("$brand"));
}

#[test]
fn older_files_open_and_are_saved_as_the_newest() {
    for version in [1, 2] {
        let old = json!({ "version": version, "name": "T", "tokens": {}, "roots": ["a"], "nodes": {
            "a": { "id": "a", "name": "A", "type": "frame", "fill": WHITE, "children": [] },
        } });
        let doc = Doc::from_json(&old.to_string()).expect("opens");
        assert_eq!(
            (&saved(&doc)["version"], &saved(&doc)["nodes"]["a"]["fill"]),
            (&json!(15), &json!(WHITE))
        );
    }
}

#[test]
fn an_agent_reads_a_gradient_as_it_is() {
    let doc = filled(linear(&[WHITE, "$brand"])).expect("applies");
    let read = serde_json::to_value(doc.outline(Part::All, 10_000).expect("reads")).expect("serializes");
    assert_eq!(read["nodes"][0]["fill"], saved(&doc)["nodes"]["a"]["fill"]);
}

#[test]
fn the_schema_describes_gradients() {
    let schema: Value = serde_json::from_str(OPS_SCHEMA).expect("is JSON");
    let gradient = &schema["$defs"]["gradient"]["properties"];
    for (kind, own) in [("linear", vec!["angle"]), ("radial", vec!["x", "y", "radius"])] {
        let doc = filled(json!({ "type": kind, "stops": stops(&[WHITE, WHITE]) })).expect("applies");
        let written = &saved(&doc)["nodes"]["a"]["fill"];
        for name in own {
            assert_eq!(gradient[name]["default"], written[name], "{kind}.{name}");
        }
        assert!(
            gradient["type"]["enum"]
                .as_array()
                .expect("a list")
                .contains(&json!(kind))
        );
    }
    for name in ["from", "to"] {
        assert_eq!(gradient[name]["minItems"], json!(2), "{name}");
    }
    let limits = (&gradient["stops"]["minItems"], &gradient["stops"]["maxItems"]);
    assert_eq!(limits, (&json!(2), &json!(8)));
}

/// What `look` says about a text in the middle of a frame.
fn findings(fill: Value, color: Value) -> Findings {
    let doc = apply(
        &filled(fill).expect("applies"),
        json!([{ "op": "create", "parent": "a", "node": { "id": "t", "name": "T", "type": "text", "text": "Hi", "x": 10, "y": 10, "color": color } }]),
    )
    .expect("applies");
    let drawing: Drawing = serde_json::from_value(json!({
        "a": { "x": 0, "y": 0, "w": 200, "h": 100, "text": null },
        "t": { "x": 10, "y": 10, "w": 40, "h": 20, "text": { "x": 10, "w": 40, "lines": 1, "lastWordAlone": false } },
    }))
    .expect("a drawing");
    doc.check(&[], &drawing).expect("checks")
}

/// The contrast finding, if there is one, and whether the text is listed as not checked.
fn contrast(fill: Value, color: Value) -> (Option<String>, bool) {
    let found = serde_json::to_value(findings(fill, color)).expect("serializes");
    let all = found["findings"].as_array().into_iter().flatten();
    let mut low = all
        .filter(|f| f["check"] == "contrast")
        .map(|f| f["message"].as_str().expect("text").to_owned());
    (low.next_back(), found["contrastNotChecked"] == json!(["t"]))
}

#[test]
fn a_text_that_is_hard_to_read_on_every_color_of_a_gradient_is_reported_at_its_best() {
    let (low, unclear) = contrast(linear(&["#EEEEEE", WHITE]), json!("#BBBBBB"));
    let low = low.expect("is reported");
    assert!(low.contains("#BBBBBB on #FFFFFF"), "{low}");
    assert!(!unclear);
}

#[test]
fn a_text_that_is_easy_to_read_on_every_color_is_fine() {
    assert_eq!(contrast(linear(&["#EEEEEE", WHITE]), json!("#111111")), (None, false));
    assert_eq!(contrast(json!(WHITE), linear(&["#111111", "#222266"])), (None, false));
}

#[test]
fn a_text_that_is_only_readable_on_a_part_of_a_gradient_is_not_judged() {
    assert_eq!(contrast(linear(&["#111111", WHITE]), json!("#111111")), (None, true));
    // Readable at both ends, and not in between.
    assert_eq!(contrast(linear(&["#000000", WHITE]), json!("#767676")), (None, true));
}

#[test]
fn a_gradient_that_lets_something_through_is_judged_with_what_is_behind_it() {
    let (low, _) = contrast(linear(&["#FFFFFF00", WHITE]), json!("#EEEEEE"));
    assert_eq!(low, None, "nothing is known behind the clear end");
}

#[test]
fn a_fixed_color_in_a_gradient_that_a_token_has_is_pointed_out() {
    let found = serde_json::to_string(&findings(linear(&["#D6006C", "#111111"]), json!(WHITE))).expect("serializes");
    assert!(found.contains("The fill.stops[0].color of"), "{found}");
}
