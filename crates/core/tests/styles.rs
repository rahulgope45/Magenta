//! Text styles: named letters that many texts share.

use magenta_core::{Doc, Drawing, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn run(doc: &Doc, ops: Value) -> Result<Doc, String> {
    parse_ops(ops)
        .and_then(|ops| apply_ops(doc, &ops))
        .map_err(|e| e.to_string())
}

fn refused(doc: &Doc, ops: Value) -> String {
    run(doc, ops).expect_err("should be refused")
}

fn text(id: &str, more: Value) -> Value {
    let mut node = json!({ "id": id, "name": id, "type": "text", "text": "Some words" });
    let more = more.as_object().expect("an object").clone();
    node.as_object_mut().expect("an object").extend(more);
    json!({ "op": "create", "node": node })
}

fn update(id: &str, props: Value) -> Value {
    json!({ "op": "update", "id": id, "props": props })
}

fn set(name: &str, style: Value) -> Value {
    json!({ "op": "set_text_style", "name": name, "style": style })
}

/// "title" has the style "heading", whose size is a token. "plain" has letters of its own.
fn sample() -> Doc {
    let ops = json!([
        { "op": "set_token", "name": "big", "value": 32 },
        set("heading", json!({ "size": "$big", "weight": 700, "lineHeight": 1.2, "letterSpacing": -0.02 })),
        text("title", json!({ "style": "heading", "color": "#333333" })),
        text("plain", json!({ "size": 20 })),
    ]);
    run(&Doc::empty("T").expect("has a name"), ops).expect("the sample is valid")
}

fn to_value(doc: &Doc) -> Value {
    serde_json::to_value(doc).expect("serializes")
}

fn node(doc: &Doc, id: &str) -> Value {
    to_value(doc)["nodes"][id].clone()
}

/// The properties that a style holds, as a node has them.
fn letters(doc: &Doc, id: &str) -> [Value; 6] {
    let node = node(doc, id);
    ["font", "size", "weight", "lineHeight", "letterSpacing", "italic"]
        .map(|name| node.get(name).cloned().unwrap_or(Value::Null))
}

const NONE: [Value; 6] = [
    Value::Null,
    Value::Null,
    Value::Null,
    Value::Null,
    Value::Null,
    Value::Null,
];

#[test]
fn a_style_has_the_same_defaults_as_a_text() {
    let doc = run(&sample(), json!([set("body", json!({}))])).expect("applies");
    let body =
        json!({ "font": "Inter", "size": 16, "weight": 400, "lineHeight": 1.4, "letterSpacing": 0, "italic": false });
    assert_eq!(to_value(&doc)["textStyles"]["body"], body);
}

#[test]
fn a_text_with_a_style_has_no_letters_of_its_own() {
    let doc = sample();
    assert_eq!(letters(&doc, "title"), NONE);
    assert_eq!(
        node(&doc, "title")["color"],
        json!("#333333"),
        "the color stays its own"
    );
    let doc = run(&doc, json!([update("plain", json!({ "style": "heading" }))])).expect("applies");
    assert_eq!(letters(&doc, "plain"), NONE, "they gave way to the style");
}

#[test]
fn letters_beside_a_style_are_refused_and_the_message_says_what_to_do() {
    for (name, value) in [
        ("size", json!(20)),
        ("font", json!("Lora")),
        ("weight", json!(500)),
        ("lineHeight", json!(2)),
        ("letterSpacing", json!(0.1)),
        ("italic", json!(true)),
    ] {
        let wanted = format!("\"{name}\" comes from the text style \"heading\"");
        let error = refused(&sample(), json!([update("title", json!({ name: value }))]));
        assert!(error.contains(&wanted) && error.contains("set_text_style"), "{error}");
        let error = refused(
            &sample(),
            json!([text("new", json!({ "style": "heading", name: value }))]),
        );
        assert!(error.contains(&wanted), "{error}");
    }
}

#[test]
fn a_text_keeps_its_look_when_its_style_is_taken_off() {
    let look = [
        json!("Inter"),
        json!("$big"),
        json!(700),
        json!(1.2),
        json!(-0.02),
        json!(false),
    ];
    let doc = run(&sample(), json!([update("title", json!({ "style": null }))])).expect("applies");
    assert_eq!(letters(&doc, "title"), look);
    assert_eq!(node(&doc, "title").get("style"), None);
    let both = json!([update("title", json!({ "style": null, "size": 40 }))]);
    let doc = run(&sample(), both).expect("one of them can change at the same time");
    assert_eq!(
        letters(&doc, "title"),
        [
            json!("Inter"),
            json!(40),
            json!(700),
            json!(1.2),
            json!(-0.02),
            json!(false)
        ]
    );
    let doc = run(&sample(), json!([update("plain", json!({ "style": null }))])).expect("it had none");
    assert_eq!(letters(&doc, "plain")[1], json!(20));
}

#[test]
fn a_style_must_exist_while_it_is_used() {
    let missing = "uses missing text style \"heading\"";
    assert!(refused(&sample(), json!([set("heading", json!(null))])).contains(missing));
    let error = refused(&sample(), json!([update("plain", json!({ "style": "nope" }))]));
    assert!(error.contains("plain uses missing text style \"nope\""), "{error}");
}

/// As with tokens, only the end of the batch counts.
#[test]
fn a_batch_can_use_a_style_before_it_makes_it() {
    let ops = json!([
        update("plain", json!({ "style": "small" })),
        set("small", json!({ "size": 12 }))
    ]);
    assert!(run(&sample(), ops).is_ok());
    let ops = json!([update("title", json!({ "style": null })), set("heading", json!(null))]);
    let doc = run(&sample(), ops).expect("no longer used");
    assert_eq!(to_value(&doc)["textStyles"], json!({}));
}

/// The look to keep is gone by then.
#[test]
fn a_style_is_taken_off_before_it_is_deleted() {
    let ops = json!([set("heading", json!(null)), update("title", json!({ "style": null }))]);
    let error = refused(&sample(), ops);
    assert!(
        error.contains("Operation 1") && error.contains("delete the text style \"heading\" after"),
        "{error}"
    );
}

#[test]
fn a_style_can_use_tokens() {
    let gone = json!([{ "op": "set_token", "name": "big", "value": null }]);
    let error = refused(&sample(), gone);
    assert!(
        error.contains("textStyles.heading.size uses missing token $big"),
        "{error}"
    );
    let color = json!([{ "op": "set_token", "name": "big", "value": "#FFFFFF" }]);
    assert!(refused(&sample(), color).contains("textStyles.heading.size needs a number"));
}

#[test]
fn mistakes_in_a_style_are_named() {
    let wrong = |name: &str, style: Value| refused(&sample(), json!([set(name, style)]));
    assert!(wrong("a", json!({ "colour": "red" })).contains("colour"));
    assert!(wrong("a", json!({ "weight": 50 })).contains("style.weight: 50 is not allowed"));
    assert!(wrong("$a", json!({})).contains("is not a name for a text style"));
    let missing = refused(&sample(), json!([{ "op": "set_text_style", "name": "a" }]));
    assert!(missing.contains("style"), "{missing}");
    assert!(refused(&sample(), json!([update("plain", json!({ "style": "$a" }))])).contains("style: "));
}

#[test]
fn files_keep_their_styles_and_refuse_damaged_ones() {
    let doc = sample();
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
    let damaged = |change: fn(&mut Value)| {
        let mut json = to_value(&doc);
        change(&mut json);
        Doc::from_json(&json.to_string()).expect_err("damaged").to_string()
    };
    assert!(damaged(|json| json["textStyles"] = json!({})).contains("missing text style"));
    assert!(damaged(|json| json["nodes"]["title"]["size"] = json!(20)).contains("comes from the text style"));
}

#[test]
fn a_file_of_the_first_version_opens_and_is_saved_as_the_newest() {
    let old = r#"{ "version": 1, "name": "T", "tokens": {}, "roots": ["t"],
        "nodes": { "t": { "id": "t", "name": "T", "type": "text", "text": "Hi", "size": 20 } } }"#;
    let doc = Doc::from_json(old).expect("opens");
    let new = to_value(&doc);
    assert_eq!((&new["version"], &new["textStyles"]), (&json!(14), &json!({})));
    assert_eq!(
        letters(&doc, "t"),
        [
            json!("Inter"),
            json!(20),
            json!(400),
            json!(1.4),
            json!(0),
            json!(false)
        ]
    );
}

#[test]
fn an_agent_reads_the_styles_once_and_only_their_names_on_texts() {
    let doc = sample();
    let read = serde_json::to_value(doc.outline(Part::All, 40_000).expect("reads")).expect("serializes");
    let heading = json!({ "font": "Inter", "size": "$big", "weight": 700, "lineHeight": 1.2, "letterSpacing": -0.02, "italic": false });
    assert_eq!(read["textStyles"], json!({ "heading": heading }));
    let title = json!({ "id": "title", "name": "title", "type": "text", "text": "Some words", "color": "#333333", "style": "heading" });
    assert_eq!(read["nodes"][0], title);
}

fn check(doc: &Doc, id: &str) -> String {
    let drawing: Drawing = serde_json::from_value(json!({
        id: { "x": 0, "y": 0, "w": 200, "h": 20, "text": { "x": 0, "w": 100, "lines": 1, "lastWordAlone": false } },
    }))
    .expect("a drawing");
    serde_json::to_string(&doc.check(&[id.to_owned()], &drawing).expect("checks")).expect("serializes")
}

#[test]
fn checks_use_the_letters_of_the_style() {
    // 32 px with a line height of 1.2.
    assert!(check(&sample(), "title").contains("is 38.4 px high, but its box is 20 px"));
}

#[test]
fn a_text_with_the_letters_of_a_style_is_told_of_it() {
    let same = json!({ "size": "$big", "weight": 700, "lineHeight": 1.2, "letterSpacing": -0.02 });
    let doc = run(
        &sample(),
        json!([text("twin", same), set("body", json!({})), text("usual", json!({}))]),
    )
    .expect("applies");
    let found = check(&doc, "twin");
    assert!(found.contains("has the letters of the text style heading"), "{found}");
    let found = check(&doc, "usual");
    assert!(!found.contains("the letters of"), "nobody chose a default: {found}");
    assert!(!check(&doc, "title").contains("the letters of"), "it uses the style");
}

/// So that a person and an agent can change the same style at the same time.
#[test]
fn a_style_changes_only_in_what_is_given() {
    let after = |style: Value| {
        let doc = run(&sample(), json!([set("heading", style)])).expect("applies");
        to_value(&doc)["textStyles"]["heading"].clone()
    };
    let changed = json!({ "font": "Inter", "size": "$big", "weight": 800, "lineHeight": 1.2, "letterSpacing": -0.02, "italic": false });
    assert_eq!(after(json!({ "weight": 800 })), changed);
    let reset = json!({ "font": "Inter", "size": 16, "weight": 700, "lineHeight": 1.2, "letterSpacing": -0.02, "italic": false });
    assert_eq!(
        after(json!({ "size": null })),
        reset,
        "null is the default, as in update"
    );
    let error = refused(&sample(), json!([set("heading", json!({ "colour": null }))]));
    assert!(error.contains("colour"), "{error}");
}

/// Otherwise the answer is "Saved", and nothing has changed.
#[test]
fn letters_beside_a_style_cannot_be_reset_either() {
    let error = refused(&sample(), json!([update("title", json!({ "size": null }))]));
    assert!(
        error.contains("\"size\" comes from the text style \"heading\""),
        "{error}"
    );
    let ops = json!([update("plain", json!({ "style": "heading", "size": null }))]);
    assert!(run(&sample(), ops).is_ok(), "this asks for what happens anyway");
}
