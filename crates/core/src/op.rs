//! Every change to a design, from a person or an agent, is a list of these operations.

use crate::{
    accent,
    doc::Doc,
    error::EditError,
    json::located,
    nested::child_of,
    node::{LETTERS, Node, TextStyle, comes_from},
    page::{Page, page_name},
    value::{Id, StyleName, TokenName, TokenValue, shown},
};
use serde::{
    Deserialize, Deserializer,
    de::{DeserializeOwned, Error},
};
use serde_json::{Map, Value};
use std::{collections::BTreeSet, sync::Arc};

/// Properties with an operation of their own, or none at all.
const FIXED: [&str; 3] = ["id", "type", "children"];

#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, tag = "op", rename_all = "snake_case"))]
pub enum Op {
    Create(Create),
    Update(Update),
    Move(Move),
    Delete(Delete),
    SetToken(SetToken),
    SetTextStyle(SetTextStyle),
    SetPage(SetPage),
}

/// Adds a node, with what is in it. More can come after it, in operations of their own.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Create {
    /// A frame, a group or a page. Null is the top level of the only page, or of the open one.
    #[serde(default)]
    #[cfg_attr(test, ts(optional = nullable))]
    pub(crate) parent: Option<Id>,
    /// The place among its siblings; last when left out.
    #[serde(default, deserialize_with = "place")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) index: Option<usize>,
    pub(crate) node: Arc<Node>,
    /// Those that were given in the node itself, which has a list of ids instead. The window never does that.
    #[serde(skip)]
    #[cfg_attr(test, ts(skip))]
    pub(crate) children: Vec<Child>,
}

/// A new node in another new one.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Child {
    node: Arc<Node>,
    children: Vec<Child>,
}

/// Changes properties. Null clears an optional one and resets the others.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Update {
    pub(crate) id: Id,
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))]
    pub(crate) props: Map<String, Value>,
}

/// Moves a node, with everything inside it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Move {
    pub(crate) id: Id,
    /// A frame, a group or a page. Null is the top level of the only page, or of the open one.
    #[serde(deserialize_with = "required")]
    pub(crate) parent: Option<Id>,
    /// The place among its new siblings, not counting itself; last when left out.
    #[serde(default, deserialize_with = "place")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) index: Option<usize>,
}

/// Deletes a node and everything inside it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Delete {
    pub(crate) id: Id,
}

/// Creates or changes a token. Null deletes it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SetToken {
    pub(crate) name: TokenName,
    #[serde(deserialize_with = "required")]
    pub(crate) value: Option<TokenValue>,
}

/// Creates a text style, or changes the given properties of one. Null for a property is its default, and null for the
/// whole style deletes it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SetTextStyle {
    pub(crate) name: StyleName,
    #[serde(deserialize_with = "required")]
    #[cfg_attr(test, ts(type = "Record<string, unknown> | null"))]
    pub(crate) style: Option<Map<String, Value>>,
}

/// Creates a page, or changes the given properties of one. Null deletes it with everything on it.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct SetPage {
    pub(crate) id: Id,
    #[serde(deserialize_with = "required")]
    pub(crate) page: Option<PageProps>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct PageProps {
    /// A new page needs one.
    #[serde(default, deserialize_with = "some_name")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) name: Option<String>,
    /// The place in the list of pages, not counting itself; a new one is last when left out.
    #[serde(default, deserialize_with = "place")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) index: Option<usize>,
}

fn some_name<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    page_name(deserializer).map(Some)
}

/// A place in a list of siblings.
fn place<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<usize>, D::Error> {
    let value = Value::deserialize(deserializer)?;
    let index = value.as_u64().and_then(|index| usize::try_from(index).ok());
    index.map(Some).ok_or_else(|| {
        D::Error::custom(format!(
            "{} is not a place in a list; use a whole number from 0",
            shown(&value)
        ))
    })
}

/// Null is allowed, but leaving the property out is not.
fn required<'de, D: Deserializer<'de>, T: Deserialize<'de>>(deserializer: D) -> Result<Option<T>, D::Error> {
    Option::deserialize(deserializer)
}

impl Op {
    /// The operation's name as the format spells it.
    fn name(&self) -> &'static str {
        match self {
            Self::Create(_) => "create",
            Self::Update(_) => "update",
            Self::Move(_) => "move",
            Self::Delete(_) => "delete",
            Self::SetToken(_) => "set_token",
            Self::SetTextStyle(_) => "set_text_style",
            Self::SetPage(_) => "set_page",
        }
    }

    /// Puts what would go to the top level on this page. Only the app knows which one is open.
    pub fn put_on(&mut self, page: &Id) {
        if let Self::Create(Create { parent, .. }) | Self::Move(Move { parent, .. }) = self {
            parent.get_or_insert_with(|| page.clone());
        }
    }
}

/// Reads a batch of operations.
///
/// # Errors
/// Names the first operation that is wrong, the property, and what is allowed there.
pub fn parse_ops(json: Value) -> Result<Vec<Op>, EditError> {
    let Value::Array(items) = json else {
        return Err(EditError::Batch("Send a list of operations".to_owned()));
    };
    if items.is_empty() {
        return Err(EditError::Batch("Send at least one operation".to_owned()));
    }
    items
        .into_iter()
        .enumerate()
        .map(|(index, item)| parse_op(index, item))
        .collect()
}

fn parse_op(index: usize, json: Value) -> Result<Op, EditError> {
    fn read<T: DeserializeOwned>(index: usize, op: &'static str, rest: Map<String, Value>) -> Result<T, EditError> {
        located(Value::Object(rest)).map_err(|e: serde_json::Error| EditError::Operation {
            index,
            op,
            message: e.to_string(),
        })
    }
    let Value::Object(mut rest) = json else {
        return Err(unknown_op(index, &json));
    };
    let kind = rest.remove("op").unwrap_or(Value::Null);
    match kind.as_str() {
        Some("create") => {
            let inside = rest.get_mut("node").map(take_children).unwrap_or_default();
            let mut op: Create = read(index, "create", rest)?;
            op.children = children("node", inside).map_err(|message| EditError::Operation {
                index,
                op: "create",
                message,
            })?;
            Ok(Op::Create(op))
        }
        Some("update") => read(index, "update", rest).map(Op::Update),
        Some("move") => read(index, "move", rest).map(Op::Move),
        Some("delete") => read(index, "delete", rest).map(Op::Delete),
        Some("set_token") => read(index, "set_token", rest).map(Op::SetToken),
        Some("set_text_style") => read(index, "set_text_style", rest).map(Op::SetTextStyle),
        Some("set_page") => read(index, "set_page", rest).map(Op::SetPage),
        _ => Err(unknown_op(index, &kind)),
    }
}

/// Only a frame or a group can have them. In another node they stay, and are refused with it.
fn take_children(node: &mut Value) -> Vec<Value> {
    let holds = matches!(node.get("type").and_then(Value::as_str), Some("frame" | "group"));
    match node.get_mut("children") {
        Some(Value::Array(children)) if holds => std::mem::take(children),
        _ => Vec::new(),
    }
}

/// Reads the nodes in the node at this place, with what is in them.
fn children(place: &str, list: Vec<Value>) -> Result<Vec<Child>, String> {
    let read = |(index, mut json): (usize, Value)| {
        let place = child_of(place, index);
        if !json.is_object() {
            return Err(format!(
                "{place}: {} is not a node; write the whole node here, or put one that exists in it with move",
                shown(&json)
            ));
        }
        let inside = take_children(&mut json);
        let node: Node = located(json).map_err(|e: serde_json::Error| format!("{place}: {e}"))?;
        Ok(Child {
            node: Arc::new(node),
            children: children(&place, inside)?,
        })
    };
    list.into_iter().enumerate().map(read).collect()
}

fn unknown_op(index: usize, got: &Value) -> EditError {
    EditError::Batch(format!(
        "Operation {index}: {} is not an operation; set \"op\" to create, update, move, delete, set_token, set_text_style or set_page",
        shown(got)
    ))
}

/// Applies a batch: all of it, or none.
///
/// # Errors
/// Names the operation that failed and why. `doc` is never changed.
pub fn apply_ops(doc: &Doc, ops: &[Op]) -> Result<Doc, EditError> {
    let mut next = doc.clone();
    for (index, op) in ops.iter().enumerate() {
        apply(&mut next, op).map_err(|message| EditError::Operation {
            index,
            op: op.name(),
            message,
        })?;
    }
    drop_emptied_groups(doc, &mut next);
    next.check_pages().map_err(EditError::Batch)?;
    next.check_depth().map_err(EditError::Batch)?;
    next.check_shared()?;
    Ok(next)
}

/// A group goes with the last layer in it. One that was empty before stays: an agent may fill it in its next call.
fn drop_emptied_groups(before: &Doc, doc: &mut Doc) {
    let had_children = |id: &Id| before.nodes.get(id).is_some_and(|node| !node.children().is_empty());
    // Again after each one, because the group around it can be empty then.
    while let Some(id) = doc
        .nodes
        .iter()
        .find(|(id, node)| matches!(***node, Node::Group(_)) && node.children().is_empty() && had_children(id))
        .map(|(id, _)| id.clone())
    {
        detach(doc, &id);
        doc.nodes.remove(&id);
    }
}

fn apply(doc: &mut Doc, op: &Op) -> Result<(), String> {
    match op {
        Op::Create(op) => create(doc, op),
        Op::Update(op) => update(doc, op),
        Op::Move(op) => move_node(doc, op),
        Op::Delete(op) => delete(doc, op),
        Op::SetToken(SetToken { name, value }) => {
            match value {
                Some(value) => doc.tokens.insert(name.clone(), value.clone()),
                None => doc.tokens.remove(name),
            };
            Ok(())
        }
        Op::SetTextStyle(op) => set_text_style(doc, op),
        Op::SetPage(op) => set_page(doc, op),
    }
}

fn create(doc: &mut Doc, op: &Create) -> Result<(), String> {
    add(doc, &op.node, op.parent.as_ref(), op.index)?;
    create_inside(doc, op.node.id(), &op.children)
}

fn create_inside(doc: &mut Doc, parent: &Id, children: &[Child]) -> Result<(), String> {
    for Child { node, children } in children {
        add(doc, node, Some(parent), None)?;
        create_inside(doc, node.id(), children)?;
    }
    Ok(())
}

fn add(doc: &mut Doc, node: &Arc<Node>, parent: Option<&Id>, index: Option<usize>) -> Result<(), String> {
    let id = node.id();
    if doc.nodes.contains_key(id) || doc.page(id.as_str()).is_some() {
        return Err(format!("\"{id}\" already exists"));
    }
    insert(siblings(doc, parent)?, index, id);
    doc.nodes.insert(id.clone(), Arc::clone(node));
    Ok(())
}

fn update(doc: &mut Doc, op: &Update) -> Result<(), String> {
    let node = get(doc, &op.id)?;
    let names = node.property_names();
    for key in op.props.keys() {
        if FIXED.contains(&key.as_str()) {
            return Err(format!("\"{key}\" cannot be updated; use move, create or delete"));
        }
        // Checked here because a null is dropped below, before anything could notice a misspelled name.
        if !names.contains(&key.as_str()) {
            let allowed: Vec<&str> = names.iter().copied().filter(|name| !FIXED.contains(name)).collect();
            return Err(format!(
                "a {} has no property \"{key}\"; it has {}",
                node.kind(),
                allowed.join(", ")
            ));
        }
    }
    let mut json = serde_json::to_value(node).map_err(|e| e.to_string())?;
    if let Value::Object(map) = &mut json {
        change_style(doc, node, op, map)?;
        if let (Node::Text(text), Some(Value::String(new))) = (node, op.props.get("text")) {
            let lines = accent::with_line_ends(new);
            // Accents that are given as well replace these, and are refused when they do not fit.
            let kept =
                serde_json::to_value(accent::kept(&text.accents, &text.text, &lines)).map_err(|e| e.to_string())?;
            map.insert("accents".to_owned(), kept);
        }
        let old = map.get("picture").cloned();
        merge(map, &op.props);
        if let (Some(Value::Object(old)), Some(Value::Object(new))) = (old, map.get_mut("picture")) {
            keep_front(old, new);
        }
    }
    let node: Node = serde_json::from_value(json).map_err(|e| e.to_string())?;
    doc.nodes.insert(op.id.clone(), Arc::new(node));
    Ok(())
}

/// Leaving a property out is how the format says "none" or "the default", so a null does that.
fn merge(json: &mut Map<String, Value>, props: &Map<String, Value>) {
    for (key, value) in props {
        if value.is_null() {
            json.remove(key);
        } else {
            json.insert(key.clone(), value.clone());
        }
    }
}

/// A new picture takes the place of the old one as a whole. But the part in front was drawn by hand, and is easily
/// forgotten by whoever only makes the photo lighter. So of the same photo it stays, until it is null.
fn keep_front(mut old: Map<String, Value>, new: &mut Map<String, Value>) {
    match new.get("front") {
        Some(Value::Null) => {
            new.remove("front");
        }
        None if old.get("file") == new.get("file") => {
            if let Some(front) = old.remove("front") {
                new.insert("front".to_owned(), front);
            }
        }
        Some(_) | None => {}
    }
}

fn set_text_style(doc: &mut Doc, SetTextStyle { name, style }: &SetTextStyle) -> Result<(), String> {
    let Some(props) = style else {
        doc.text_styles.remove(name);
        return Ok(());
    };
    // As in `update`, before a null with a misspelled name is dropped.
    if let Some(key) = props.keys().find(|key| !LETTERS.contains(&key.as_str())) {
        return Err(format!(
            "a text style has no property \"{key}\"; it has {}",
            LETTERS.join(", ")
        ));
    }
    let mut json = match doc.text_styles.get(name).map(serde_json::to_value).transpose() {
        Ok(Some(Value::Object(old))) => old,
        Ok(_) => Map::new(),
        Err(e) => return Err(e.to_string()),
    };
    merge(&mut json, props);
    let style: TextStyle = located(Value::Object(json)).map_err(|e: serde_json::Error| format!("style.{e}"))?;
    doc.text_styles.insert(name.clone(), style);
    Ok(())
}

fn set_page(doc: &mut Doc, SetPage { id, page }: &SetPage) -> Result<(), String> {
    let place = doc.pages.iter().position(|page| page.id == *id);
    let Some(PageProps { name, index }) = page else {
        let place = place.ok_or_else(|| format!("No page \"{id}\"; there is {}", doc.list_pages()))?;
        let page = doc.pages.remove(place);
        let gone = doc.inside(&page);
        doc.nodes.retain(|id, _| !gone.contains(id));
        return Ok(());
    };
    if let Some(node) = doc.nodes.get(id) {
        return Err(format!("\"{id}\" is a {}, not a page", node.kind()));
    }
    let mut page = match (place, name) {
        (Some(place), _) => doc.pages.remove(place),
        (None, Some(name)) => Page {
            id: id.clone(),
            name: name.clone(),
            roots: Vec::new(),
        },
        (None, None) => return Err(format!("\"{id}\" is a new page, and a new page needs a name")),
    };
    if let Some(name) = name {
        page.name.clone_from(name);
    }
    let last = doc.pages.len();
    doc.pages.insert(index.or(place).unwrap_or(last).min(last), page);
    Ok(())
}

/// Letters give way to a new style. A text whose style is taken off keeps its look, so they come back.
fn change_style(doc: &Doc, node: &Node, op: &Update, json: &mut Map<String, Value>) -> Result<(), String> {
    let Node::Text(text) = node else { return Ok(()) };
    let Some(new) = op.props.get("style") else {
        // A value is refused when the text is read again, but a null would be dropped without a word.
        let null = LETTERS
            .iter()
            .find(|name| op.props.get(**name).is_some_and(Value::is_null));
        return match (&text.style, null) {
            (Some(style), Some(name)) => Err(comes_from(style, name)),
            _ => Ok(()),
        };
    };
    if !new.is_null() {
        json.retain(|key, _| !LETTERS.contains(&key.as_str()));
        return Ok(());
    }
    let Some(old) = &text.style else { return Ok(()) };
    let style = doc.text_styles.get(old).ok_or_else(|| {
        format!("the look of this text is gone; delete the text style \"{old}\" after taking it off, not before")
    })?;
    if let Value::Object(letters) = serde_json::to_value(style).map_err(|e| e.to_string())? {
        json.extend(letters);
    }
    Ok(())
}

fn move_node(doc: &mut Doc, op: &Move) -> Result<(), String> {
    let inside = subtree(doc, &op.id)?;
    if op.parent.as_ref().is_some_and(|parent| inside.contains(parent)) {
        return Err(format!("Cannot move \"{}\" inside itself", op.id));
    }
    siblings(doc, op.parent.as_ref())?;
    detach(doc, &op.id);
    insert(siblings(doc, op.parent.as_ref())?, op.index, &op.id);
    Ok(())
}

fn delete(doc: &mut Doc, op: &Delete) -> Result<(), String> {
    let inside = subtree(doc, &op.id)?;
    detach(doc, &op.id);
    doc.nodes.retain(|id, _| !inside.contains(id));
    Ok(())
}

fn get<'a>(doc: &'a Doc, id: &Id) -> Result<&'a Node, String> {
    doc.nodes
        .get(id)
        .map(Arc::as_ref)
        .ok_or_else(|| match doc.page(id.as_str()) {
            Some(_) => format!("\"{id}\" is a page; change or delete it with set_page"),
            None => format!("No node \"{id}\""),
        })
}

/// The list a node with this parent belongs in.
fn siblings<'a>(doc: &'a mut Doc, parent: Option<&Id>) -> Result<&'a mut Vec<Id>, String> {
    let Some(parent) = parent else {
        if doc.pages.len() > 1 {
            let pages = doc.list_pages();
            return Err(format!(
                "This design has several pages; give the id of one as parent: {pages}"
            ));
        }
        let only = doc.pages.first_mut().map(|page| &mut page.roots);
        return only.ok_or_else(|| "a design needs at least one page".to_owned());
    };
    if let Some(place) = doc.pages.iter().position(|page| page.id == *parent) {
        return Ok(&mut doc.pages[place].roots);
    }
    let node = doc
        .nodes
        .get_mut(parent)
        .ok_or_else(|| format!("No node \"{parent}\""))?;
    let kind = node.kind();
    Arc::make_mut(node)
        .children_mut()
        .ok_or_else(|| format!("\"{parent}\" is a {kind}; only frames and groups have children"))
}

/// Puts the id at the index. Past the end means last.
fn insert(list: &mut Vec<Id>, index: Option<usize>, id: &Id) {
    let index = index.map_or(list.len(), |index| index.min(list.len()));
    list.insert(index, id.clone());
}

/// Takes the node out of the list it is in, and leaves the node itself.
fn detach(doc: &mut Doc, id: &Id) {
    for page in &mut doc.pages {
        page.roots.retain(|root| root != id);
    }
    for node in doc.nodes.values_mut() {
        // Looked at first, so that nodes which do not change stay shared with older documents.
        if node.children().contains(id)
            && let Some(children) = Arc::make_mut(node).children_mut()
        {
            children.retain(|child| child != id);
        }
    }
}

/// The node and everything inside it.
fn subtree(doc: &Doc, id: &Id) -> Result<BTreeSet<Id>, String> {
    let mut left = vec![id];
    let mut found = BTreeSet::new();
    while let Some(id) = left.pop() {
        left.extend(get(doc, id)?.children());
        found.insert(id.clone());
    }
    Ok(found)
}
