//! New layers that are given together with what is in them, as JSON that has not been checked yet.

use crate::{doc::Doc, error::EditError, value::Id};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

/// How much of a name an id that is made of it can have. There is room for a number behind it.
const MAX_BASE: usize = 40;

/// Visits every new layer, each before what is in it, with the number of its operation and its place there, such as
/// `node.children[1]`.
///
/// # Errors
/// Stops at the first error of `visit`.
pub fn new_layers<E>(
    ops: &mut Value,
    mut visit: impl FnMut(usize, &str, &mut Map<String, Value>) -> Result<(), E>,
) -> Result<(), E> {
    fn go<E>(
        index: usize,
        place: &str,
        layer: &mut Value,
        visit: &mut impl FnMut(usize, &str, &mut Map<String, Value>) -> Result<(), E>,
    ) -> Result<(), E> {
        let Value::Object(layer) = layer else { return Ok(()) };
        visit(index, place, layer)?;
        let children = layer.get_mut("children").and_then(Value::as_array_mut);
        for (i, child) in children.into_iter().flatten().enumerate() {
            go(index, &child_of(place, i), child, visit)?;
        }
        Ok(())
    }
    for (index, op) in ops.as_array_mut().into_iter().flatten().enumerate() {
        if op.get("op").and_then(Value::as_str) == Some("create")
            && let Some(node) = op.get_mut("node")
        {
            go(index, "node", node, &mut visit)?;
        }
    }
    Ok(())
}

/// The place of a child, for a message.
pub(crate) fn child_of(place: &str, index: usize) -> String {
    format!("{place}.children[{index}]")
}

/// How many operations these are, when a new layer in another one counts as one too.
pub fn count_ops(ops: &Value) -> usize {
    fn inside(layer: &Value) -> usize {
        let children = layer.get("children").and_then(Value::as_array);
        children.into_iter().flatten().map(|child| 1 + inside(child)).sum()
    }
    let ops = ops.as_array().into_iter().flatten();
    ops.map(|op| 1 + op.get("node").map_or(0, inside)).sum()
}

/// Gives every new layer without an id one that is made from its name, and returns those in the order of the layers.
/// They are different from all others in the design and in these operations.
///
/// # Errors
/// When a later operation names the id that a new layer would have had, if it was not that of another one.
pub fn name_layers(doc: &Doc, ops: &mut Value) -> Result<Vec<Id>, EditError> {
    let id_of = |json: &Map<String, Value>| json.get("id").and_then(Value::as_str).map(str::to_owned);
    // Only a page is new by its id. In an update, a move or a delete, it can mean a layer that gets its id here.
    let new_pages = ops.as_array().into_iter().flatten().filter_map(Value::as_object);
    let new_pages = new_pages.filter(|op| op.get("op").and_then(Value::as_str) == Some("set_page"));
    let mut given: HashSet<String> = new_pages.filter_map(id_of).collect();
    let Ok(()) = new_layers(ops, |_, _, layer| {
        given.extend(id_of(layer));
        Ok::<_, std::convert::Infallible>(())
    });
    let mut made = Vec::new();
    let mut taken = given.clone();
    // The first operation that wanted an id which another layer has, and the id that it got.
    let mut unclear: HashMap<String, (usize, Id)> = HashMap::new();
    let Ok(()) = new_layers(ops, |index, _, layer| {
        if !layer.contains_key("id") {
            let base = base_of(layer);
            let id = free_id(&base, |id| {
                taken.contains(id) || doc.contains(id) || doc.page(id).is_some()
            });
            // One that is given in these operations is meant by them.
            if id.as_str() != base && !given.contains(&base) {
                unclear.entry(base).or_insert_with(|| (index, id.clone()));
            }
            taken.insert(id.to_string());
            layer.insert("id".to_owned(), id.as_str().into());
            made.push(id);
        }
        Ok::<_, std::convert::Infallible>(())
    });
    for (index, op) in ops.as_array().into_iter().flatten().enumerate() {
        for named in ["id", "parent"].iter().filter_map(|key| op.get(key)?.as_str()) {
            if let Some((_, id)) = unclear.get(named).filter(|(created, _)| *created < index) {
                return Err(EditError::Batch(format!(
                    "Operation {index}: \"{named}\" can be a layer that has this id already, or a new one with that \
                     name, which would be \"{id}\". Give the new one an id of its own, and use the id that you mean."
                )));
            }
        }
    }
    Ok(made)
}

/// "Heart rate card" is heart-rate-card. A name without any letter that an id can have gives way to the type.
fn base_of(layer: &Map<String, Value>) -> String {
    let plain = |key: &str| {
        let text = layer.get(key).and_then(Value::as_str).unwrap_or_default();
        let words = text
            .split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|word| !word.is_empty());
        let mut base = words.collect::<Vec<_>>().join("-").to_ascii_lowercase();
        base.truncate(MAX_BASE);
        base.trim_end_matches('-').to_owned()
    };
    let found = ["name", "type"].map(plain).into_iter().find(|base| !base.is_empty());
    found.unwrap_or_else(|| "layer".to_owned())
}

fn free_id(base: &str, is_taken: impl Fn(&str) -> bool) -> Id {
    let numbered = (2_usize..).map(|number| format!("{base}-{number}"));
    let mut ids = std::iter::once(base.to_owned()).chain(numbered);
    let free = ids.find(|id| !is_taken(id)).unwrap_or_default();
    Id::try_from(free).expect("letters, digits and - only, and not too long")
}
