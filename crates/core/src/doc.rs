//! The document: a flat map of nodes, the tokens they use, and the pages they are on.

use crate::{
    error::EditError,
    fill::Fill,
    json::{self, Object, located},
    node::{Node, Shadow, TextNode, TextStyle, name},
    page::{Page, first_page},
    value::{Color, HexColor, Id, Measure, Size, StyleName, TokenName, TokenValue, shown},
};
use serde::{Deserialize, Deserializer, Serialize, Serializer, de::Error};
use serde_json::Value;
use std::{
    borrow::Cow,
    collections::{BTreeMap, BTreeSet},
    fmt::Display,
    sync::Arc,
};

/// The format's version. A file of an older one is read as if it were written today.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Version;

/// The first had no text styles, the second no gradients, the third no blur, blending, rotation, glass or shapes to clip
/// to, the fourth no pictures, the fifth no letter spacing, italics or accents, the sixth no shapes or lines, the seventh
/// no groups, the eighth no pages, the ninth no
/// round ends of a stroke, the tenth no padding for each side, no free layers, and no tokens for
/// places and sizes, the eleventh no findings that are intended, the twelfth no grain and no light, contrast or gray
/// of a picture, the thirteenth no gradients from point to point and no text that runs down, and the fourteenth no part of a photo in
/// front.
const VERSION: u64 = 15;

/// Drawing time grows much faster than depth: 500 levels take 0.15 s, 2,000 take over 4 s, and 6,000 freeze the window.
const MAX_DEPTH: usize = 500;

impl Serialize for Version {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u64(VERSION)
    }
}

impl<'de> Deserialize<'de> for Version {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        match value.as_u64() {
            Some(1..=VERSION) => Ok(Self),
            Some(newer) if newer > VERSION => Err(D::Error::custom(format!(
                "version {newer} needs a newer version of Magenta"
            ))),
            _ => Err(D::Error::custom(format!(
                "{} is not a version; it should be {VERSION}",
                shown(&value)
            ))),
        }
    }
}

/// One design. Maps are sorted, so a saved file only changes where the design did.
///
/// [`Doc::from_json`] is the only way to read one, because it also checks the tree and the tokens:
///
/// ```compile_fail,E0277
/// let doc: magenta_core::Doc = serde_json::from_str("{}")?;
/// # Ok::<(), serde_json::Error>(())
/// ```
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Doc {
    pub(crate) version: Version,
    pub(crate) name: String,
    pub(crate) tokens: BTreeMap<TokenName, TokenValue>,
    pub(crate) text_styles: BTreeMap<StyleName, TextStyle>,
    pub(crate) pages: Vec<Page>,
    /// Shared between undo steps. Each step still has a map of its own.
    pub(crate) nodes: BTreeMap<Id, Arc<Node>>,
}

/// A document as it was read, before its tree and tokens are checked.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Unchecked {
    version: Version,
    #[serde(deserialize_with = "name")]
    name: String,
    tokens: BTreeMap<TokenName, TokenValue>,
    #[serde(default)]
    text_styles: BTreeMap<StyleName, Object<TextStyle>>,
    pages: Option<Vec<Object<Page>>>,
    /// What an older file has instead: the nodes at the top level of its only page.
    roots: Option<Vec<Id>>,
    nodes: BTreeMap<Id, Arc<Node>>,
}

impl Doc {
    /// A new design with an empty page.
    ///
    /// # Errors
    /// Refuses an empty name, because the saved file could not be opened again.
    pub fn empty(name: &str) -> Result<Self, EditError> {
        if name.is_empty() {
            return Err(EditError::Document("the name cannot be empty".to_owned()));
        }
        Ok(Self {
            version: Version,
            name: name.to_owned(),
            tokens: BTreeMap::new(),
            text_styles: BTreeMap::new(),
            pages: vec![first_page(Vec::new(), |_| false)],
            nodes: BTreeMap::new(),
        })
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    /// Reads a saved document.
    ///
    /// # Errors
    /// Refuses anything that is not a complete, undamaged document, and says what is wrong and where.
    pub fn from_json(text: &str) -> Result<Self, EditError> {
        let document = |e: serde_json::Error| EditError::Document(e.to_string());
        let json: Value = json::parse(text).map_err(document)?;
        // First, because a newer file can have anything else in it.
        if let Some(version) = json.get("version") {
            Version::deserialize(version).map_err(document)?;
        }
        let Object(Unchecked {
            version,
            name,
            tokens,
            text_styles,
            pages,
            roots,
            nodes,
        }) = located(json).map_err(document)?;
        let pages = match (pages, roots) {
            (Some(pages), None) => pages.into_iter().map(|Object(page)| page).collect(),
            (None, Some(roots)) => vec![first_page(roots, |id| nodes.contains_key(id))],
            (None, None) => return Err(EditError::Document("it has no pages".to_owned())),
            (Some(_), Some(_)) => {
                return Err(EditError::Document(
                    "it has both pages and roots; an older file has only roots".to_owned(),
                ));
            }
        };
        let doc = Self {
            version,
            name,
            tokens,
            text_styles: text_styles
                .into_iter()
                .map(|(name, Object(style))| (name, style))
                .collect(),
            pages,
            nodes,
        };
        doc.check_pages().map_err(EditError::Document)?;
        doc.check_tree().map_err(EditError::Document)?;
        doc.check_depth().map_err(EditError::Document)?;
        doc.check_shared()?;
        Ok(doc)
    }

    /// The document as it is saved: two spaces, one property per line.
    pub fn to_json(&self) -> String {
        let mut text = serde_json::to_string_pretty(self).expect("a document has only string keys and finite numbers");
        text.push('\n');
        text
    }

    /// Every node must be in the tree exactly once, under its own id.
    fn check_tree(&self) -> Result<(), String> {
        for (key, node) in &self.nodes {
            if key != node.id() {
                return Err(format!("the node stored as \"{key}\" has the id \"{}\"", node.id()));
            }
        }
        // A list of what is left to visit instead of recursion, so a very deep tree cannot overflow the stack.
        let mut left: Vec<&Id> = self.pages.iter().flat_map(|page| &page.roots).collect();
        let mut seen = BTreeSet::new();
        while let Some(id) = left.pop() {
            if !seen.insert(id) {
                return Err(format!("\"{id}\" is in two places, or inside itself"));
            }
            let node = self
                .nodes
                .get(id)
                .ok_or_else(|| format!("\"{id}\" is listed, but there is no such node"))?;
            left.extend(node.children());
        }
        match self.nodes.keys().find(|id| !seen.contains(id)) {
            Some(id) => Err(format!("\"{id}\" is not on a page, or in anything there")),
            None => Ok(()),
        }
    }

    /// Only for a tree that is whole: a node inside itself would never end.
    pub(crate) fn check_depth(&self) -> Result<(), String> {
        let tops = self.pages.iter().flat_map(|page| &page.roots);
        let mut left: Vec<(&Id, usize)> = tops.map(|id| (id, 1)).collect();
        while let Some((id, depth)) = left.pop() {
            if depth > MAX_DEPTH {
                return Err(format!(
                    "\"{id}\" is more than {MAX_DEPTH} levels deep, which is too deep to draw"
                ));
            }
            let children = self.nodes.get(id).map_or(&[][..], |node| node.children());
            left.extend(children.iter().map(|child| (child, depth + 1)));
        }
        Ok(())
    }

    /// Every token and text style that is used must exist, and a token must hold the kind of value its property needs.
    pub(crate) fn check_shared(&self) -> Result<(), EditError> {
        for (name, style) in &self.text_styles {
            self.check_token(
                &format_args!("textStyles.{name}"),
                "size",
                &StyleValue::Measure(&style.size),
            )?;
        }
        for node in self.nodes.values() {
            for Style { property, value } in styles(node) {
                self.check_token(node.id(), &property, &value)?;
            }
            if let Node::Text(TextNode {
                id, style: Some(style), ..
            }) = &**node
                && !self.text_styles.contains_key(style)
            {
                return Err(EditError::Shared(format!("{id} uses missing text style \"{style}\"")));
            }
        }
        Ok(())
    }

    fn check_token(&self, holder: &dyn Display, property: &str, value: &StyleValue<'_>) -> Result<(), EditError> {
        let (name, wanted) = match value {
            StyleValue::Color(Color::Token(name)) => (name, "color"),
            StyleValue::Measure(Measure::Token(name)) => (name, "number"),
            StyleValue::Color(Color::Hex(_)) | StyleValue::Measure(Measure::Px(_)) => return Ok(()),
        };
        let is = match self.tokens.get(name) {
            None => {
                let message = format!("{holder}.{property} uses missing token ${name}");
                return Err(EditError::Shared(message));
            }
            Some(TokenValue::Color(_)) => "color",
            Some(TokenValue::Number(_)) => "number",
        };
        if is == wanted {
            Ok(())
        } else {
            let message = format!("{holder}.{property} needs a {wanted}, but ${name} is not one");
            Err(EditError::Shared(message))
        }
    }

    /// How the letters of a text look: as its style says, or its own properties.
    pub(crate) fn letters<'a>(&'a self, text: &'a TextNode) -> Cow<'a, TextStyle> {
        match &text.style {
            Some(name) => match self.text_styles.get(name) {
                Some(style) => Cow::Borrowed(style),
                None => unreachable!("check_shared accepted the text style {name}"),
            },
            None => Cow::Owned(text.letters().unwrap_or_default()),
        }
    }

    /// The color itself, or the one its token holds.
    pub(crate) fn color<'a>(&'a self, color: &'a Color) -> &'a HexColor {
        match color {
            Color::Hex(hex) => hex,
            Color::Token(name) => match self.tokens.get(name) {
                Some(TokenValue::Color(hex)) => hex,
                _ => unreachable!("check_shared accepted ${name} as a color"),
            },
        }
    }

    /// The one color of a fill, or that of each stop, without the names of tokens.
    pub(crate) fn colors<'a>(&'a self, fill: &'a Fill) -> impl Iterator<Item = &'a HexColor> {
        fill.colors().map(|color| self.color(color))
    }

    /// The number itself, or the one its token holds.
    pub(crate) fn measure(&self, measure: &Measure) -> f64 {
        match measure {
            Measure::Px(number) => number.get(),
            Measure::Token(name) => match self.tokens.get(name) {
                Some(TokenValue::Number(number)) => number.get(),
                _ => unreachable!("check_shared accepted ${name} as a number"),
            },
        }
    }
}

/// A property that accepts tokens.
pub(crate) struct Style<'a> {
    pub(crate) property: Cow<'static, str>,
    pub(crate) value: StyleValue<'a>,
}

pub(crate) enum StyleValue<'a> {
    Color(&'a Color),
    Measure(&'a Measure),
}

/// Every property of a node that accepts tokens. A new one must be added here.
pub(crate) fn styles<'a>(node: &'a Node) -> Vec<Style<'a>> {
    let measure = |property: &'static str, measure| Style {
        property: property.into(),
        value: StyleValue::Measure(measure),
    };
    let filled = |property: &'static str, fill: Option<&'a Fill>| {
        let one = fill.and_then(|fill| match fill {
            Fill::Color(color) => Some(Style {
                property: property.into(),
                value: StyleValue::Color(color),
            }),
            Fill::Gradient(_) => None,
        });
        let stops = fill.map(Fill::stops).unwrap_or_default().iter().enumerate();
        one.into_iter().chain(stops.map(move |(i, stop)| Style {
            property: format!("{property}.stops[{i}].color").into(),
            value: StyleValue::Color(&stop.color),
        }))
    };
    let shaded = |shadows: &'a [Shadow]| {
        shadows.iter().enumerate().map(|(i, shadow)| Style {
            property: format!("shadows[{i}].color").into(),
            value: StyleValue::Color(&shadow.color),
        })
    };
    let boxed = |x, y, w: &'a Size, h: Option<&'a Size>| {
        let size = |property, size: &'a Size| match size {
            Size::Measure(size) => Some(measure(property, size)),
            Size::Word(_) => None,
        };
        let h = h.and_then(|h| size("h", h));
        [Some(measure("x", x)), Some(measure("y", y)), size("w", w), h]
            .into_iter()
            .flatten()
    };
    match node {
        Node::Frame(n) => boxed(&n.x, &n.y, &n.w, Some(&n.h))
            .chain(filled("fill", n.fill.as_ref()))
            .chain(filled("stroke", n.stroke.as_ref()))
            .chain([
                measure("strokeWidth", &n.stroke_width),
                measure("radius", &n.radius),
                measure("gap", &n.gap),
            ])
            .chain(
                n.padding
                    .measures()
                    .into_iter()
                    .map(|(property, side)| measure(property, side)),
            )
            .chain(shaded(&n.shadows))
            .collect(),
        Node::Text(n) => {
            let size = n.size.iter().map(|size| measure("size", size));
            let accents = n.accents.iter().enumerate().filter_map(|(i, accent)| {
                Some(Style {
                    property: format!("accents[{i}].color").into(),
                    value: StyleValue::Color(accent.color.as_ref()?),
                })
            });
            boxed(&n.x, &n.y, &n.w, Some(&n.h))
                .chain(filled("color", Some(&n.color)))
                .chain(size)
                .chain(accents)
                .collect()
        }
        Node::Vector(n) => boxed(&n.x, &n.y, &n.w, Some(&n.h))
            .chain(filled("fill", n.fill.as_ref()))
            .chain(filled("stroke", n.stroke.as_ref()))
            .chain([measure("strokeWidth", &n.stroke_width)])
            .collect(),
        Node::Shape(n) => boxed(&n.x, &n.y, &n.w, Some(&n.h))
            .chain(filled("fill", n.fill.as_ref()))
            .chain(filled("stroke", n.stroke.as_ref()))
            .chain([measure("strokeWidth", &n.stroke_width), measure("radius", &n.radius)])
            .chain(shaded(&n.shadows))
            .collect(),
        Node::Line(n) => boxed(&n.x, &n.y, &n.w, None)
            .chain(filled("stroke", Some(&n.stroke)))
            .chain([measure("strokeWidth", &n.stroke_width)])
            .collect(),
        // Its box is measured around what is in it.
        Node::Group(_) => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn frame(id: &str, children: &[&str]) -> Value {
        json!({ "id": id, "name": id, "type": "frame", "children": children })
    }

    fn doc(roots: &[&str], nodes: Value) -> Value {
        json!({ "version": 1, "name": "Test", "tokens": { "brand": "#D6006C", "space": 16 }, "roots": roots, "nodes": nodes })
    }

    fn load(json: &Value) -> Result<Doc, String> {
        Doc::from_json(&json.to_string()).map_err(|e| e.to_string())
    }

    fn refused(json: &Value) -> String {
        load(json).expect_err("should be refused")
    }

    #[test]
    fn an_empty_document_survives_a_round_trip() {
        let doc = Doc::empty("Untitled").expect("has a name");
        let text = doc.to_json();
        assert_eq!(
            serde_json::from_str::<Value>(&text).expect("json"),
            json!({ "version": VERSION, "name": "Untitled", "tokens": {}, "textStyles": {}, "pages": [{ "id": "page-1", "name": "Page 1", "roots": [] }], "nodes": {} })
        );
        assert!(
            text.ends_with("}\n") && text.contains("\n  \"version\": 15"),
            "readable, one property per line: {text}"
        );
        assert_eq!(Doc::from_json(&text).expect("loads"), doc);
    }

    #[test]
    fn a_design_needs_a_name() {
        assert!(Doc::empty("").is_err());
        assert_eq!(Doc::empty("Brand").expect("has a name").name(), "Brand");
    }

    /// Written the way the TypeScript version saves: every default present, no shadows.
    #[test]
    fn opens_a_file_from_the_typescript_version() {
        let mut card = frame("card", &["title"]);
        for (key, value) in [
            ("gap", json!(16)),
            ("w", json!(360)),
            ("h", json!("hug")),
            ("opacity", json!(1)),
            ("fill", json!("$brand")),
        ] {
            card[key] = value;
        }
        let title =
            json!({ "id": "title", "name": "Title", "type": "text", "text": "Hi", "lineHeight": 1.4, "size": 16 });
        let doc = load(&doc(&["card"], json!({ "title": title, "card": card }))).expect("opens");
        let saved = doc.to_json();
        assert!(saved.contains("\"gap\": 16,"), "whole numbers stay whole: {saved}");
        assert!(saved.contains("\"lineHeight\": 1.4"));
        assert_eq!(Doc::from_json(&saved).expect("opens again"), doc);
    }

    #[test]
    fn refuses_damaged_json_and_other_versions() {
        let error = Doc::from_json(r#"{ "version": 1"#).expect_err("cut off").to_string();
        assert!(error.starts_with("This is not a valid Magenta document"), "{error}");
        let mut newer = doc(&[], json!({}));
        newer["version"] = json!(VERSION + 1);
        assert!(refused(&newer).contains("newer version of Magenta"));
        newer["version"] = json!(0);
        assert!(refused(&newer).contains("0 is not a version"));
    }

    /// A newer file has things this version does not know. The version is the reason, so it comes first.
    #[test]
    fn a_newer_file_says_so_before_anything_else() {
        let mut newer = doc(&["a"], json!({ "a": { "id": "a", "name": "A", "type": "ellipse" } }));
        newer["version"] = json!(VERSION + 1);
        newer["components"] = json!({});
        assert!(
            refused(&newer).contains(&format!("version {} needs a newer version of Magenta", VERSION + 1)),
            "{}",
            refused(&newer)
        );
    }

    #[test]
    fn a_document_is_an_object() {
        let error = Doc::from_json(r#"[1, "Test", {}, [], {}]"#)
            .expect_err("a list")
            .to_string();
        assert!(error.contains("named properties"), "{error}");
    }

    /// A badly merged file can hold a node twice. Keeping one would lose the other at the next save.
    #[test]
    fn refuses_anything_written_twice() {
        let card = r#"{ "id": "card", "name": "Card", "type": "frame" }"#;
        let file = |tokens: &str, nodes: &str| {
            format!(
                r#"{{ "version": 1, "name": "T", "tokens": {{ {tokens} }}, "roots": ["card"], "nodes": {{ {nodes} }} }}"#
            )
        };
        assert!(Doc::from_json(&file("", &format!(r#""card": {card}"#))).is_ok());
        let cases = [
            ("card", file("", &format!(r#""card": {card}, "card": {card}"#))),
            (
                "space",
                file(r#""space": 4, "space": 8"#, &format!(r#""card": {card}"#)),
            ),
            (
                "gap",
                file(
                    "",
                    r#""card": { "id": "card", "name": "Card", "type": "frame", "gap": 4, "gap": 8 }"#,
                ),
            ),
        ];
        for (key, text) in cases {
            let error = Doc::from_json(&text).expect_err(key).to_string();
            assert!(
                error.contains(&format!("\"{key}\" is written twice")) && error.contains("line 1"),
                "{error}"
            );
        }
    }

    #[test]
    fn long_decimals_do_not_change_on_reopening() {
        let mut a = frame("a", &[]);
        a["x"] = json!(0.010030090270812437);
        let saved = load(&doc(&["a"], json!({ "a": a }))).expect("opens").to_json();
        assert!(saved.contains("0.010030090270812437"));
        assert_eq!(Doc::from_json(&saved).expect("opens again").to_json(), saved);
    }

    #[test]
    fn refuses_unknown_properties_and_says_where() {
        let mut extra = doc(&[], json!({}));
        extra["components"] = json!([]);
        assert!(refused(&extra).contains("components"));
        let mut card = frame("card", &[]);
        card["colour"] = json!("red");
        let error = refused(&doc(&["card"], json!({ "card": card })));
        assert!(error.contains("nodes.card") && error.contains("colour"), "{error}");
    }

    #[test]
    fn refuses_a_damaged_tree_and_names_the_node() {
        let cases = [
            (
                "a key that is not the node's id",
                doc(&["a"], json!({ "a": frame("b", &[]) })),
                "\"b\"",
            ),
            ("a missing top-level node", doc(&["gone"], json!({})), "\"gone\""),
            (
                "a missing child",
                doc(&["a"], json!({ "a": frame("a", &["gone"]) })),
                "\"gone\"",
            ),
            (
                "a node with two parents",
                doc(
                    &["a", "b"],
                    json!({ "a": frame("a", &["c"]), "b": frame("b", &["c"]), "c": frame("c", &[]) }),
                ),
                "\"c\"",
            ),
            (
                "a frame inside itself",
                doc(&["a"], json!({ "a": frame("a", &["a"]) })),
                "\"a\"",
            ),
            (
                "a loop nothing refers to",
                doc(&[], json!({ "a": frame("a", &["b"]), "b": frame("b", &["a"]) })),
                "\"a\"",
            ),
            (
                "a node nothing refers to",
                doc(&["a"], json!({ "a": frame("a", &[]), "lost": frame("lost", &[]) })),
                "\"lost\"",
            ),
        ];
        for (what, json, id) in cases {
            let error = refused(&json);
            assert!(error.contains(id), "{what}: {error:?} should name {id}");
        }
    }

    #[test]
    fn a_tree_too_deep_to_draw_is_refused_without_a_crash() {
        let id = |i: usize| format!("n{i}");
        let nested = |levels: usize| {
            let node = |i: usize| {
                (
                    id(i),
                    if i + 1 < levels {
                        frame(&id(i), &[&id(i + 1)])
                    } else {
                        frame(&id(i), &[])
                    },
                )
            };
            let nodes: serde_json::Map<String, Value> = (0..levels).map(node).collect();
            load(&doc(&["n0"], Value::Object(nodes)))
        };
        assert!(nested(500).is_ok());
        for levels in [501, 50_000] {
            let error = nested(levels).expect_err("too deep").to_string();
            assert!(error.contains("500"), "{error}");
        }
    }

    #[test]
    fn tokens_must_exist_and_fit() {
        let with = |props: Value| {
            let mut card = frame("card", &[]);
            for (key, value) in props.as_object().expect("object") {
                card[key] = value.clone();
            }
            doc(&["card"], json!({ "card": card }))
        };
        let cases = [
            (json!({ "fill": "$nope" }), "card.fill uses missing token $nope"),
            (
                json!({ "shadows": [{ "color": "$nope" }] }),
                "card.shadows[0].color uses missing token $nope",
            ),
            (
                json!({ "strokeWidth": "$nope" }),
                "card.strokeWidth uses missing token $nope",
            ),
            (
                json!({ "gap": "$brand" }),
                "card.gap needs a number, but $brand is not one",
            ),
            (
                json!({ "padding": { "left": "$nope" } }),
                "card.padding.left uses missing token $nope",
            ),
            (
                json!({ "stroke": "$space" }),
                "card.stroke needs a color, but $space is not one",
            ),
        ];
        for (props, wanted) in cases {
            assert!(refused(&with(props)).ends_with(wanted), "{wanted}");
        }
        assert!(
            load(&with(
                json!({ "fill": "$brand", "gap": "$space", "radius": "$space", "padding": ["$space", 8] })
            ))
            .is_ok()
        );
    }

    #[test]
    fn text_and_vector_tokens_are_checked_too() {
        let text = json!({ "id": "t", "name": "T", "type": "text", "text": "", "color": "$space" });
        assert!(refused(&doc(&["t"], json!({ "t": text }))).contains("t.color needs a color"));
        let text = json!({ "id": "t", "name": "T", "type": "text", "text": "", "size": "$nope" });
        assert!(refused(&doc(&["t"], json!({ "t": text }))).contains("t.size uses missing token $nope"));
        let vector =
            json!({ "id": "v", "name": "V", "type": "vector", "viewBox": [0, 0, 1, 1], "path": "", "fill": "$nope" });
        assert!(refused(&doc(&["v"], json!({ "v": vector }))).contains("v.fill uses missing token $nope"));
    }
}
