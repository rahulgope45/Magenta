//! A design as an agent reads it: nested, without the values that are the default, and never too long.

use crate::{
    doc::Doc,
    error::EditError,
    node::{Node, TextStyle},
    page::Page,
    value::{Id, StyleName, TokenName, TokenValue},
};
use serde::{Deserialize, Serialize, Serializer, ser::SerializeMap};
use serde_json::{Map, Value, json};
use std::{collections::BTreeMap, ops::Range, slice};

/// The most ids that are named when nodes are left out.
const MAX_IDS: usize = 100;

/// What to read of a design.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Part {
    /// The first page.
    All,
    /// Only this node with what is in it, or all of the page with this id.
    Node(String),
    /// The nodes that come after this one in the same frame, or at the top level.
    After(String),
}

/// `{ "tokens", "textStyles", "pages", "nodes", "notShown" }`. Not a [`Value`], which would put a frame's id after all that is in it.
#[derive(Debug)]
pub struct Outline<'doc> {
    tokens: &'doc BTreeMap<TokenName, TokenValue>,
    text_styles: &'doc BTreeMap<StyleName, TextStyle>,
    pages: Vec<PageName<'doc>>,
    top: Group<'doc>,
    /// Level by level, so the ones in the same frame are next to each other.
    items: Vec<Item<'doc>>,
}

/// Every page is named, whichever one is read.
#[derive(Debug, Serialize)]
struct PageName<'doc> {
    id: &'doc Id,
    name: &'doc str,
}

/// The nodes in one frame, or at the top.
#[derive(Debug)]
struct Group<'doc> {
    ids: &'doc [Id],
    /// Where the ones that are shown are in `items`. The rest of `ids` is left out.
    shown: Range<usize>,
}

#[derive(Debug)]
struct Item<'doc> {
    props: Vec<(&'static str, Value)>,
    inside: Group<'doc>,
}

impl Doc {
    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    /// The name of a node, or nothing if it does not exist.
    pub fn name_of(&self, id: &str) -> Option<&str> {
        self.find(id).ok().map(Node::name)
    }

    pub fn contains(&self, id: &str) -> bool {
        self.find(id).is_ok()
    }

    /// A design as nested nodes. Upper levels come first. What would make the text longer than `limit` characters
    /// is left out and counted, except for tokens, text styles and the first node of a part that was asked for.
    ///
    /// # Errors
    /// When the node that `part` names does not exist.
    pub fn outline(&self, part: Part, limit: usize) -> Result<Outline<'_>, EditError> {
        let page = match &part {
            Part::All => self.pages.first(),
            Part::Node(id) => self.page(id),
            Part::After(_) => None,
        };
        let ids = match (&part, page) {
            (_, Some(page)) => &page.roots[..],
            (Part::All, None) => &[],
            (Part::Node(id), None) => slice::from_ref(self.find(id)?.id()),
            (Part::After(id), None) => self.after(self.find(id)?.id()),
        };
        let pages = self.pages.iter().map(|Page { id, name, .. }| PageName { id, name });
        let pages: Vec<PageName<'_>> = pages.collect();
        let defaults = Defaults::new();
        let mut items: Vec<Item> = Vec::new();
        let mut top = Group::hidden(ids);
        let around = r#"{"tokens":,"textStyles":,"pages":,"nodes":[]}"#.len();
        let mut length =
            around + characters(&self.tokens) + characters(&self.text_styles) + characters(&pages) + left_out(ids);

        // First the top, then every item in turn, whose own items are added at the end.
        let mut full = false;
        let mut next: Option<usize> = None;
        while !full {
            let ids = match next {
                None => top.ids,
                Some(index) if index < items.len() => items[index].inside.ids,
                Some(_) => break,
            };
            let start = items.len();
            for (place, id) in ids.iter().enumerate() {
                let node = &self.nodes[id];
                let props = defaults.differences(node);
                let list = if place == 0 { r#","children":[]"#.len() } else { 0 };
                // As it would be if this were the last one shown.
                let instead = left_out(node.children()) + left_out(&ids[place + 1..]);
                let longer = length + own_length(&props) + list + instead - left_out(&ids[place..]);
                let asked_for = page.is_none() && items.is_empty();
                if longer > limit && !asked_for {
                    full = true;
                    break;
                }
                length = longer;
                items.push(Item {
                    props,
                    inside: Group::hidden(node.children()),
                });
            }
            let shown = start..items.len();
            match next {
                None => top.shown = shown,
                Some(index) => items[index].inside.shown = shown,
            }
            next = Some(next.map_or(0, |index| index + 1));
        }
        Ok(Outline {
            tokens: &self.tokens,
            text_styles: &self.text_styles,
            pages,
            top,
            items,
        })
    }

    /// The siblings that come after this node.
    fn after(&self, id: &Id) -> &[Id] {
        let frames = self.nodes.values().map(|node| node.children());
        let mut lists = self.pages.iter().map(|page| &page.roots[..]).chain(frames);
        lists
            .find_map(|list| {
                let place = list.iter().position(|sibling| sibling == id)?;
                Some(&list[place + 1..])
            })
            .unwrap_or_default()
    }

    pub(crate) fn find(&self, id: &str) -> Result<&Node, EditError> {
        let id = Id::try_from(id.to_owned()).map_err(EditError::Batch)?;
        let node = self.nodes.get(&id).map(AsRef::as_ref);
        node.ok_or_else(|| EditError::Batch(format!("No node \"{id}\"")))
    }
}

/// The value of every property that can be left out, for each type of node.
struct Defaults([(&'static str, Map<String, Value>); 6]);

impl Defaults {
    /// Taken from the smallest node of each type, so that they are defined in one place.
    fn new() -> Self {
        let required = [
            ("frame", json!({})),
            ("group", json!({ "w": 0, "h": 0 })),
            ("shape", json!({})),
            ("line", json!({})),
            ("text", json!({ "text": "" })),
            ("vector", json!({ "viewBox": [0, 0, 1, 1], "path": "" })),
        ];
        Self(required.map(|(kind, mut json)| {
            for (key, value) in [("id", "n"), ("name", "n"), ("type", kind)] {
                json[key] = value.into();
            }
            let node: Node = serde_json::from_value(json.clone()).expect("the smallest node is valid");
            let mut defaults = properties(&node);
            defaults.retain(|key, _| json.get(key).is_none());
            (kind, defaults)
        }))
    }

    /// The properties that are not the default, in the order of the format. Children are not among them.
    fn differences(&self, node: &Node) -> Vec<(&'static str, Value)> {
        let defaults = self.0.iter().find(|(kind, _)| *kind == node.kind());
        let (_, defaults) = defaults.expect("every type has its defaults");
        let mut all = properties(node);
        let names = node.property_names().iter().filter(|name| **name != "children");
        names
            .filter_map(|name| all.remove(*name).map(|value| (*name, value)))
            .filter(|(name, value)| defaults.get(*name) != Some(value))
            .collect()
    }
}

fn properties(node: &Node) -> Map<String, Value> {
    match serde_json::to_value(node) {
        Ok(Value::Object(map)) => map,
        other => unreachable!("a node is written as an object, not as {other:?}"),
    }
}

fn characters(value: &impl Serialize) -> usize {
    let text = serde_json::to_string(value).expect("only string keys and finite numbers");
    text.chars().count()
}

/// The length of a node without its children, with the comma after it.
fn own_length(props: &[(&'static str, Value)]) -> usize {
    let props: usize = props
        .iter()
        .map(|(name, value)| name.len() + 4 + characters(value))
        .sum();
    props + "{},".len()
}

/// At least the length of "notShown" for these ids.
fn left_out(ids: &[Id]) -> usize {
    if ids.is_empty() {
        return 0;
    }
    let named: usize = ids.iter().take(MAX_IDS).map(|id| id.as_str().len() + 3).sum();
    named + r#","notShown":{"count":1000000,"ids":[]}"#.len()
}

impl<'doc> Group<'doc> {
    fn hidden(ids: &'doc [Id]) -> Self {
        Self { ids, shown: 0..0 }
    }

    fn write_left_out<M: SerializeMap>(&self, map: &mut M) -> Result<(), M::Error> {
        #[derive(Serialize)]
        struct NotShown<'a> {
            count: usize,
            ids: &'a [Id],
        }
        let ids = &self.ids[self.shown.len()..];
        if ids.is_empty() {
            return Ok(());
        }
        let not_shown = NotShown {
            count: ids.len(),
            ids: &ids[..ids.len().min(MAX_IDS)],
        };
        map.serialize_entry("notShown", &not_shown)
    }
}

impl Serialize for Outline<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(None)?;
        map.serialize_entry("tokens", self.tokens)?;
        map.serialize_entry("textStyles", self.text_styles)?;
        map.serialize_entry("pages", &self.pages)?;
        map.serialize_entry("nodes", &Items(&self.items, &self.top.shown))?;
        self.top.write_left_out(&mut map)?;
        map.end()
    }
}

/// Some of the items, each with what is in it.
struct Items<'a>(&'a [Item<'a>], &'a Range<usize>);

impl Serialize for Items<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let Self(all, shown) = *self;
        serializer.collect_seq(shown.clone().map(|index| Nested(all, &all[index])))
    }
}

struct Nested<'a>(&'a [Item<'a>], &'a Item<'a>);

impl Serialize for Nested<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let Self(all, item) = *self;
        let mut map = serializer.serialize_map(None)?;
        for (name, value) in &item.props {
            map.serialize_entry(name, value)?;
        }
        if !item.inside.shown.is_empty() {
            map.serialize_entry("children", &Items(all, &item.inside.shown))?;
        }
        item.inside.write_left_out(&mut map)?;
        map.end()
    }
}
