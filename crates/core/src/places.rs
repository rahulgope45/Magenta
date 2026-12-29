//! Where layers ended up. Only the window knows, because a layout and the letters decide it.

use crate::{
    doc::Doc,
    drawing::{Drawing, Letters},
    error::EditError,
    node::Node,
    value::Id,
};
use serde::{Serialize, Serializer, ser::SerializeMap};
use std::collections::HashSet;

/// For an agent, which can use these numbers in an operation: they are in the frame that the layer is in.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Places {
    /// The x, y, width and height of each layer before it is turned. Those with the fewest frames around them come first.
    #[serde(serialize_with = "by_id")]
    layers: Vec<(Id, [Short; 4])>,
    /// Around the letters that can be seen, without the empty part of their lines.
    #[serde(serialize_with = "by_id", skip_serializing_if = "Vec::is_empty")]
    letters: Vec<(Id, Seen)>,
    /// How many more there are.
    #[serde(skip_serializing_if = "is_zero")]
    layers_not_shown: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
struct Seen {
    x: Short,
    y: Short,
    w: Short,
    h: Short,
    /// The line under the letters of the first line.
    #[serde(skip_serializing_if = "Option::is_none")]
    baseline: Option<Short>,
}

/// At most one decimal, and none for whole pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
struct Short(f64);

impl Serialize for Short {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let tenths = (self.0 * 10.0).round();
        if tenths % 10.0 == 0.0 {
            serializer.serialize_i64((tenths / 10.0) as i64)
        } else {
            serializer.serialize_f64(tenths / 10.0)
        }
    }
}

fn by_id<T: Serialize, S: Serializer>(list: &[(Id, T)], serializer: S) -> Result<S::Ok, S::Error> {
    let mut map = serializer.serialize_map(Some(list.len()))?;
    for (id, value) in list {
        map.serialize_entry(id.as_str(), value)?;
    }
    map.end()
}

#[expect(clippy::trivially_copy_pass_by_ref, reason = "serde asks for a reference")]
fn is_zero(count: &usize) -> bool {
    *count == 0
}

impl Doc {
    /// Where these nodes with what is in them ended up, or everything when there are none, in about `room` characters.
    /// Nodes that were not drawn are skipped.
    ///
    /// # Errors
    /// When a node does not exist.
    pub fn places(&self, nodes: &[String], drawing: &Drawing, room: usize) -> Result<Places, EditError> {
        let mut level: Vec<&Id> = if nodes.is_empty() {
            self.roots().iter().collect()
        } else {
            let found = nodes.iter().map(|id| Ok(self.find(id)?.id()));
            found.collect::<Result<_, EditError>>()?
        };
        // One can be in another one that was asked for too.
        let mut seen = HashSet::new();
        let mut places = Places {
            layers: Vec::new(),
            letters: Vec::new(),
            layers_not_shown: 0,
        };
        let mut length = 0;
        while !level.is_empty() {
            level.retain(|id| seen.insert(*id));
            let drawn = level.iter().filter_map(|id| Some((*id, drawing.get(id.as_str())?)));
            for (id, drawn) in drawn {
                let Some(place) = drawn.place else { continue };
                let letters = drawn.text.as_ref().and_then(|text| text.letters.as_ref());
                let id_length = id.as_str().len();
                length += id_length + PLACE;
                if letters.is_some() {
                    length += id_length + LETTERS;
                }
                // Once one does not fit, a shorter one that is deeper would only be confusing.
                if length > room {
                    places.layers_not_shown += 1;
                    continue;
                }
                places.layers.push((id.clone(), place.map(Short)));
                places
                    .letters
                    .extend(letters.map(|letters| (id.clone(), Seen::new(place, letters))));
            }
            let nodes = level.into_iter().map(|id| &*self.nodes[id]);
            level = nodes.flat_map(Node::children).collect();
        }
        Ok(places)
    }
}

/// About as many characters as the numbers of a layer take, and those of its letters.
const PLACE: usize = 25;
const LETTERS: usize = 60;

impl Seen {
    fn new([x, y, ..]: [f64; 4], letters: &Letters) -> Self {
        Self {
            x: Short(x + letters.x),
            y: Short(y + letters.y),
            w: Short(letters.w),
            h: Short(letters.h),
            baseline: letters.baseline.map(|baseline| Short(y + baseline)),
        }
    }
}
