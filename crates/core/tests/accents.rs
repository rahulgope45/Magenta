//! Accents: words in a text that look different from the rest.

use magenta_core::{Doc, Drawing, Part, apply_ops, parse_ops};
use serde_json::{Value, json};

fn run(doc: &Doc, ops: Value) -> Result<Doc, String> {
    parse_ops(ops)
        .and_then(|ops| apply_ops(doc, &ops))
        .map_err(|e| e.to_string())
}

/// A page with a title that follows a style. `accents` are those of the title.
fn title(text: &str, accents: Value) -> Result<Doc, String> {
    run(
        &Doc::empty("T").expect("has a name"),
        json!([
            { "op": "set_token", "name": "brand", "value": "#7A0040" },
            { "op": "set_token", "name": "space", "value": 8 },
            { "op": "set_text_style", "name": "heading", "style": { "size": 40, "weight": 700 } },
            { "op": "create", "node": { "id": "page", "name": "Page", "type": "frame", "fill": "#FFFFFF", "w": 400, "h": 200 } },
            { "op": "create", "parent": "page", "node": {
                "id": "title", "name": "Title", "type": "text", "text": text, "style": "heading", "accents": accents,
            } },
        ]),
    )
}

fn accents(doc: &Doc) -> Value {
    serde_json::to_value(doc).expect("serializes")["nodes"]["title"]["accents"].clone()
}

fn update(doc: &Doc, props: Value) -> Result<Doc, String> {
    run(doc, json!([{ "op": "update", "id": "title", "props": props }]))
}

fn refused(text: &str, accents: Value) -> String {
    title(text, accents).expect_err("should be refused")
}

#[test]
fn a_word_can_look_different_in_a_text_that_follows_a_style() {
    let all = json!([{ "words": "calm", "font": "Fraunces", "weight": 300, "italic": true, "color": "$brand" }]);
    let doc = title("Find your calm", all).expect("valid");
    let written =
        json!([{ "words": "calm", "nth": 1, "font": "Fraunces", "weight": 300, "italic": true, "color": "$brand" }]);
    assert_eq!(accents(&doc), written);
    assert_eq!(Doc::from_json(&doc.to_json()).expect("opens"), doc);
    let one = title("Find your calm", json!([{ "words": "c", "italic": true }])).expect("a letter is enough");
    assert_eq!(accents(&one), json!([{ "words": "c", "nth": 1, "italic": true }]));
}

#[test]
fn accents_stay_when_the_style_is_taken_off() {
    let doc = title("Find your calm", json!([{ "words": "calm", "italic": true }])).expect("valid");
    let before = accents(&doc);
    assert_eq!(
        accents(&update(&doc, json!({ "style": null })).expect("applies")),
        before
    );
    let none = update(&doc, json!({ "accents": null })).expect("applies");
    assert_eq!(accents(&none), json!([]));
}

#[test]
fn mistakes_in_accents_are_named() {
    let cases = [
        (
            json!([{ "words": "clam", "italic": true }]),
            vec!["accents[0]", "\"clam\" is not in the text"],
        ),
        (
            json!([{ "words": "calm", "nth": 3, "italic": true }]),
            vec!["accents[0]", "\"calm\" is in the text 2 times", "nth"],
        ),
        (
            json!([{ "words": "calm", "nth": 0, "italic": true }]),
            vec!["accents[0].nth", "from 1"],
        ),
        (
            json!([{ "words": "", "italic": true }]),
            vec!["accents[0].words", "empty"],
        ),
        (
            json!([{ "words": "calm" }]),
            vec!["accents[0]", "font, weight, italic or color"],
        ),
        (json!([{ "words": "calm", "size": 20 }]), vec!["size", "italic"]),
        (
            json!([{ "words": "calm", "color": "red" }]),
            vec!["accents[0].color", "#RRGGBB"],
        ),
        (
            json!([{ "words": "be calm", "italic": true }, { "words": "calm", "weight": 400 }]),
            vec!["accents[1]", "overlaps"],
        ),
    ];
    for (accents, wanted) in cases {
        let error = refused("be calm, stay calm", accents.clone());
        for text in wanted {
            assert!(error.contains(text), "{accents}: {error:?} should mention {text:?}");
        }
    }
    let many: Vec<Value> = (1..=51)
        .map(|nth| json!({ "words": "a", "nth": nth, "italic": true }))
        .collect();
    let error = refused(&"a".repeat(60), many.into());
    assert!(error.contains("at most 50 accents"), "{error}");
}

/// In "aaa" the letters "aa" are there twice, so that every letter can be named.
#[test]
fn every_place_counts_also_inside_another() {
    assert!(title("aaa", json!([{ "words": "aa", "nth": 2, "italic": true }])).is_ok());
    assert!(refused("aaa", json!([{ "words": "aa", "nth": 3, "italic": true }])).contains("2 times"));
    assert!(
        title("élan né", json!([{ "words": "é", "nth": 2, "italic": true }])).is_ok(),
        "letters, not bytes"
    );
}

#[test]
fn accents_whose_words_are_gone_go_away_with_the_text() {
    let both = json!([{ "words": "Find", "weight": 300 }, { "words": "calm", "italic": true }]);
    let doc = title("Find your calm", both).expect("valid");
    let left = json!([{ "words": "calm", "nth": 1, "italic": true }]);
    let changed = update(&doc, json!({ "text": "Stay calm today" })).expect("applies");
    assert_eq!(accents(&changed), left);
    // What is asked for by name is never dropped without a word.
    let asked = json!({ "text": "Stay quiet", "accents": [{ "words": "calm", "italic": true }] });
    assert!(
        update(&doc, asked)
            .expect_err("refused")
            .contains("\"calm\" is not in the text")
    );
}

/// The text of an agent comes without a word about accents. They stay where they were.
#[test]
fn accents_stay_on_their_own_word_when_an_agent_changes_the_text() {
    let after = |old: &str, all: Value, new: &str| {
        let doc = title(old, all).expect("valid");
        accents(&update(&doc, json!({ "text": new })).expect("applies"))
    };
    let italic = |words: &str, nth: u32| json!([{ "words": words, "nth": nth, "italic": true }]);
    assert_eq!(
        after("be calm, stay calm", italic("calm", 2), "stay calm"),
        italic("calm", 1)
    );
    assert_eq!(after("Find calm", italic("c", 1), "Discover calm"), italic("c", 2));
    assert_eq!(after("my calm", italic("calm", 1), "my cup is calm"), italic("calm", 1));
    assert_eq!(after("be calm now", italic("calm", 1), "be balm now"), json!([]));
    assert_eq!(after("né é", italic("é", 2), "où né é"), italic("é", 2));
    let both = json!([{ "words": "calm", "italic": true }, { "words": "calm", "nth": 2, "weight": 700 }]);
    assert_eq!(
        after("a calm b calm c", both, "x calm z").as_array().map(Vec::len),
        Some(1)
    );
}

/// A field in the window has only "\n", so the letters that are selected there would be others.
#[test]
fn ends_of_lines_are_all_the_same() {
    let doc = title("Hi\r\ncalm\rnow", json!([{ "words": "Hi\r\ncalm", "italic": true }])).expect("valid");
    let text = serde_json::to_value(&doc).expect("serializes")["nodes"]["title"]["text"].clone();
    assert_eq!(
        (text, &accents(&doc)[0]["words"]),
        (json!("Hi\ncalm\nnow"), &json!("Hi\ncalm"))
    );
}

#[test]
fn thinner_words_need_more_contrast() {
    let found = |weight: u16, accent: u16| {
        let doc = title("Find your calm", json!([{ "words": "calm", "weight": accent }])).expect("valid");
        let look = json!({ "style": null, "size": 20, "weight": weight, "color": "#888888" });
        check(&update(&doc, look).expect("applies"))
    };
    assert!(
        found(700, 400).contains(r#"\"calm\" in \"Title\" has a contrast of 3.5"#),
        "{}",
        found(700, 400)
    );
    assert!(!found(700, 700).contains("contrast of"));
}

#[test]
fn accents_use_tokens_like_everything_else() {
    let error = refused("Find your calm", json!([{ "words": "calm", "color": "$nope" }]));
    assert!(
        error.contains("title.accents[0].color uses missing token $nope"),
        "{error}"
    );
    let error = refused("Find your calm", json!([{ "words": "calm", "color": "$space" }]));
    assert!(error.contains("needs a color"), "{error}");
}

#[test]
fn an_agent_reads_accents_only_where_there_are_any() {
    let read = |doc: &Doc| {
        let all = serde_json::to_value(doc.outline(Part::All, 40_000).expect("reads")).expect("serializes");
        all["nodes"][0]["children"][0].clone()
    };
    let doc = title("Find your calm", json!([{ "words": "calm", "italic": true }])).expect("valid");
    assert_eq!(read(&doc)["accents"][0]["words"], "calm");
    assert_eq!(
        read(&title("Find your calm", json!([])).expect("valid")).get("accents"),
        None
    );
}

fn check(doc: &Doc) -> String {
    let drawing: Drawing = serde_json::from_value(json!({
        "page": { "x": 0, "y": 0, "w": 400, "h": 200 },
        "title": { "x": 0, "y": 0, "w": 300, "h": 56, "text": { "x": 0, "w": 300, "lines": 1, "lastWordAlone": false } },
    }))
    .expect("a drawing");
    serde_json::to_string(&doc.check(&[], &drawing).expect("checks")).expect("serializes")
}

#[test]
fn words_that_are_hard_to_read_are_named() {
    let found = check(&title("Find your calm", json!([{ "words": "calm", "color": "#EEEEEE" }])).expect("valid"));
    assert!(
        found.contains(r#"\"calm\" in \"Title\" has a contrast of 1.16"#),
        "{found}"
    );
    let fine = check(&title("Find your calm", json!([{ "words": "calm", "color": "$brand" }])).expect("valid"));
    assert!(!fine.contains("contrast of"), "{fine}");
}

/// Nobody sees the color of the text itself then.
#[test]
fn a_text_that_is_all_accents_is_judged_by_those() {
    let doc = title(
        "Find calm",
        json!([{ "words": "Find", "color": "$brand" }, { "words": "calm", "color": "#000000" }]),
    );
    let pale = update(&doc.expect("valid"), json!({ "color": "#EEEEEE" })).expect("applies");
    assert!(!check(&pale).contains("contrast of"), "{}", check(&pale));
}

#[test]
fn a_fixed_color_that_a_token_has_is_pointed_out() {
    let found = check(&title("Find your calm", json!([{ "words": "calm", "color": "#7A0040" }])).expect("valid"));
    assert!(
        found.contains("accents[0].color") && found.contains("$brand"),
        "{found}"
    );
}

#[test]
fn words_on_a_photo_are_compared_with_its_pixels() {
    let on_white = |color: &str| {
        let doc = title("Find your calm", json!([{ "words": "calm", "color": color }])).expect("valid");
        let photo = json!([{ "op": "update", "id": "page", "props": { "picture": { "file": "a.jpg" } } }]);
        let doc = run(&doc, photo).expect("applies");
        let drawing: Drawing = serde_json::from_value(json!({
            "page": { "x": 0, "y": 0, "w": 400, "h": 200 },
            "title": { "x": 0, "y": 0, "w": 300, "h": 56, "text": { "x": 0, "w": 300, "lines": 1, "lastWordAlone": false } },
        }))
        .expect("a drawing");
        let mut findings = doc.check(&[], &drawing).expect("checks");
        let hidden = findings.unclear();
        doc.check_on_picture(&mut findings, &drawing, &hidden, |_, _| vec![[255, 255, 255]; 4]);
        serde_json::to_string(&findings).expect("serializes")
    };
    let pale = on_white("#EEEEEE");
    assert!(pale.contains(r#"\"calm\" in \"Title\" is hard to read"#), "{pale}");
    assert!(!on_white("$brand").contains("hard to read"));
}
