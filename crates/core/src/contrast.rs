//! The contrast between a text and what is behind it.

use crate::{
    doc::Doc,
    drawing::{Drawing, Rect},
    node::{FrameNode, Node, TextNode},
    value::{HexColor, Id},
};
use std::{collections::HashMap, fmt};

/// Where every node is in the tree, and how far what is drawn of it reaches.
pub(crate) struct Layers<'doc> {
    /// The frame a node is in, if any, and its place there.
    places: HashMap<&'doc Id, (Option<&'doc FrameNode>, usize)>,
    /// By frame, or `None` for the top level.
    lists: HashMap<Option<&'doc Id>, List<'doc>>,
}

/// The nodes in one frame. In a list, because every text is compared with all the nodes before it.
struct List<'doc> {
    ids: &'doc [Id],
    /// How far each node goes, with everything in it. `None` for one that cannot be seen.
    reach: Vec<Option<Rect>>,
}

impl<'doc> Layers<'doc> {
    pub(crate) fn new(doc: &'doc Doc, drawing: &Drawing) -> Self {
        let mut layers = Self {
            places: HashMap::with_capacity(doc.nodes.len()),
            lists: HashMap::new(),
        };
        // Every frame comes before what is in it.
        let mut order: Vec<&'doc Id> = Vec::with_capacity(doc.nodes.len());
        let mut left: Vec<(Option<&'doc FrameNode>, &'doc [Id])> = vec![(None, &doc.roots)];
        while let Some((frame, ids)) = left.pop() {
            let list = List {
                ids,
                reach: vec![None; ids.len()],
            };
            layers.lists.insert(frame.map(|frame| &frame.id), list);
            for (place, id) in ids.iter().enumerate() {
                layers.places.insert(id, (frame, place));
                order.push(id);
                if let Node::Frame(inside) = &*doc.nodes[id] {
                    left.push((Some(inside), &inside.children));
                }
            }
        }
        for id in order.into_iter().rev() {
            let node = &*doc.nodes[id];
            if node.opacity() == 0.0 {
                continue;
            }
            let area = doc.painted(node, drawing);
            let clips = matches!(node, Node::Frame(frame) if frame.clip);
            let inside = layers.lists.get(&Some(id)).filter(|_| !clips);
            let all = inside.into_iter().flat_map(|list| &list.reach).copied().chain([area]);
            let reach = all.flatten().reduce(Rect::union);
            let (parent, place) = layers.places[id];
            if let Some(list) = layers.lists.get_mut(&parent.map(|frame| &frame.id)) {
                list.reach[place] = reach;
            }
        }
        layers
    }

    /// The nodes in a frame, or at the top level, that reach the words. The nearest to `end` first, without it.
    fn touching(&self, frame: Option<&'doc Id>, end: usize, words: Rect) -> impl Iterator<Item = &'doc Id> {
        let nodes = self.lists.get(&frame).into_iter();
        let nodes = nodes.flat_map(move |list| list.ids.iter().zip(&list.reach).take(end).rev());
        nodes.filter_map(move |(id, reach)| reach.is_some_and(|reach| reach.overlap(words).is_some()).then_some(id))
    }
}

pub(crate) enum Contrast {
    /// Easy to read, or without words.
    Fine,
    Low {
        ratio: f64,
        needs: f64,
        text: Paint,
        background: Paint,
    },
    /// What is behind the text is not one color, or not known.
    Unclear,
}

/// A color from 0 to 1, already multiplied by its opacity.
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct Paint {
    rgb: [f64; 3],
    alpha: f64,
}

impl Paint {
    fn new(hex: &HexColor) -> Self {
        let digits = hex.as_str();
        let part = |at: usize| {
            let byte = digits.get(at..at + 2).and_then(|two| u8::from_str_radix(two, 16).ok());
            f64::from(byte.unwrap_or(u8::MAX)) / 255.0
        };
        // Without the last two digits, a color is opaque.
        let alpha = part(7);
        Self {
            rgb: [part(1), part(3), part(5)].map(|c| c * alpha),
            alpha,
        }
    }

    fn over(self, below: Self) -> Self {
        let rest = 1.0 - self.alpha;
        Self {
            rgb: std::array::from_fn(|i| self.rgb[i] + below.rgb[i] * rest),
            alpha: self.alpha + below.alpha * rest,
        }
    }

    fn faded(self, opacity: f64) -> Self {
        Self {
            rgb: self.rgb.map(|c| c * opacity),
            alpha: self.alpha * opacity,
        }
    }

    fn is_opaque(self) -> bool {
        self.alpha > 0.999
    }

    /// As WCAG 2 defines it. Only for an opaque color.
    fn luminance(self) -> f64 {
        let [r, g, b] = self.rgb.map(|c| {
            if c <= 0.04045 {
                c / 12.92
            } else {
                ((c + 0.055) / 1.055).powf(2.4)
            }
        });
        0.2126 * r + 0.7152 * g + 0.0722 * b
    }
}

impl fmt::Display for Paint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let [r, g, b] = self.rgb.map(|c| (c * 255.0).round() as u8);
        write!(f, "#{r:02X}{g:02X}{b:02X}")
    }
}

/// True when the color can be seen at all.
pub(crate) fn shows(hex: &HexColor) -> bool {
    Paint::new(hex).alpha > 0.0
}

/// Goes outward from the text. Each fill is put under both the text and what is behind it so far, and the opacity
/// of a frame applies to both, because it applies to everything in the frame together.
pub(crate) fn contrast<'doc>(
    doc: &'doc Doc,
    text: &'doc TextNode,
    words: Rect,
    layers: &Layers<'doc>,
    drawing: &Drawing,
) -> Contrast {
    let mut front = Paint::new(doc.color(&text.color)).faded(text.opacity.get());
    let mut behind = Paint::default();
    let mut id = &text.id;
    loop {
        let (parent, place) = layers.places[id];
        if !behind.is_opaque() {
            for sibling in layers.touching(parent.map(|frame| &frame.id), place, words) {
                match background(doc, sibling, words, layers, drawing) {
                    Behind::Nothing => {}
                    Behind::Fill(paint) => (front, behind) = (front.over(paint), behind.over(paint)),
                    Behind::Unclear => return Contrast::Unclear,
                }
                if behind.is_opaque() {
                    break;
                }
            }
        }
        let Some(frame) = parent else { break };
        if let Some(fill) = frame
            .fill
            .as_ref()
            .map(|fill| doc.color(fill))
            .filter(|fill| shows(fill) && !behind.is_opaque())
        {
            if !doc.area(&frame.id, drawing).is_some_and(|area| area.contains(words)) {
                return Contrast::Unclear;
            }
            let paint = Paint::new(fill);
            (front, behind) = (front.over(paint), behind.over(paint));
        }
        (front, behind) = (front.faded(frame.opacity.get()), behind.faded(frame.opacity.get()));
        id = &frame.id;
    }
    if !behind.is_opaque() {
        return Contrast::Unclear;
    }
    let (a, b) = (front.luminance() + 0.05, behind.luminance() + 0.05);
    let ratio = a.max(b) / a.min(b);
    let letters = doc.letters(text);
    let size = doc.measure(&letters.size);
    let large = size >= 24.0 || (size >= 18.66 && letters.weight >= 700);
    let needs = if large { 3.0 } else { 4.5 };
    if ratio >= needs {
        return Contrast::Fine;
    }
    Contrast::Low {
        ratio,
        needs,
        text: front,
        background: behind,
    }
}

enum Behind {
    Nothing,
    Fill(Paint),
    Unclear,
}

/// What an earlier node next to the text, or next to a frame around it, puts behind the words.
fn background<'doc>(doc: &'doc Doc, id: &'doc Id, words: Rect, layers: &Layers<'doc>, drawing: &Drawing) -> Behind {
    let node = &*doc.nodes[id];
    let area = doc.painted(node, drawing);
    let touches = area.is_some_and(|area| area.overlap(words).is_some());
    let Node::Frame(frame) = node else {
        return if touches { Behind::Unclear } else { Behind::Nothing };
    };
    // Its own fill is the background only when nothing in it is behind the words too.
    let inside = |child| !matches!(background(doc, child, words, layers, drawing), Behind::Nothing);
    if layers.touching(Some(id), usize::MAX, words).any(inside) {
        return Behind::Unclear;
    }
    let Some(fill) = frame.fill.as_ref().filter(|_| touches) else {
        return Behind::Nothing;
    };
    let paint = Paint::new(doc.color(fill)).faded(frame.opacity.get());
    if paint.alpha == 0.0 {
        Behind::Nothing
    } else if area.is_some_and(|area| area.contains(words)) {
        Behind::Fill(paint)
    } else {
        Behind::Unclear
    }
}
