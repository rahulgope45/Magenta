//! The contrast between a text and what is behind it.

use crate::{
    accent,
    doc::Doc,
    drawing::{Drawing, Rect},
    node::{Node, ShapeKind, TextNode},
    value::{HexColor, Id},
};
use std::{collections::HashMap, fmt, iter};

/// Where every node is in the tree, and how far what is drawn of it reaches.
pub(crate) struct Layers<'doc> {
    /// The frame or group a node is in, if any, and its place there.
    places: HashMap<&'doc Id, (Option<&'doc Node>, usize)>,
    /// By frame or group, or `None` for the top level.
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
        let mut left: Vec<(Option<&'doc Node>, &'doc [Id])> = vec![(None, doc.roots())];
        while let Some((frame, ids)) = left.pop() {
            let list = List {
                ids,
                reach: vec![None; ids.len()],
            };
            layers.lists.insert(frame.map(Node::id), list);
            for (place, id) in ids.iter().enumerate() {
                layers.places.insert(id, (frame, place));
                order.push(id);
                let node = &*doc.nodes[id];
                if !node.children().is_empty() {
                    left.push((Some(node), node.children()));
                }
            }
        }
        for id in order.into_iter().rev() {
            let node = &*doc.nodes[id];
            if node.opacity() == 0.0 {
                continue;
            }
            let area = doc.painted(node, drawing);
            let inside = layers.lists.get(&Some(id)).filter(|_| !node.cuts());
            let all = inside.into_iter().flat_map(|list| &list.reach).copied().chain([area]);
            let reach = all
                .flatten()
                .reduce(Rect::union)
                .map(|reach| reach.blurred(node.blur()));
            let (parent, place) = layers.places[id];
            if let Some(list) = layers.lists.get_mut(&parent.map(Node::id)) {
                list.reach[place] = reach;
            }
        }
        layers
    }

    /// The frames and groups a node is in, from the inside out.
    pub(crate) fn around(&self, id: &Id) -> impl Iterator<Item = &'doc Node> {
        iter::successors(self.places[id].0, |holder| self.places[holder.id()].0)
    }

    /// The nodes in a frame, or at the top level, that reach the words. The nearest to `end` first, without it.
    fn touching(&self, frame: Option<&'doc Id>, end: usize, words: Rect) -> impl Iterator<Item = &'doc Id> {
        let nodes = self.lists.get(&frame).into_iter();
        let nodes = nodes.flat_map(move |list| list.ids.iter().zip(&list.reach).take(end).rev());
        nodes.filter_map(move |(id, reach)| reach.is_some_and(|reach| reach.overlap(words).is_some()).then_some(id))
    }
}

#[derive(Clone, Copy)]
pub(crate) enum Contrast<'doc> {
    /// Easy to read, or without words.
    Fine,
    Low {
        /// The words of an accent, or `None` for the rest of the text.
        of: Option<&'doc str>,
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

    fn from_pixel(rgb: [u8; 3]) -> Self {
        Self {
            rgb: rgb.map(|part| f64::from(part) / 255.0),
            alpha: 1.0,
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
    alpha(hex) > 0.0
}

/// From 0 for clear to 1 for opaque.
pub(crate) fn alpha(hex: &HexColor) -> f64 {
    Paint::new(hex).alpha
}

/// Letters of a text that have the same color.
struct Ink<'doc> {
    /// The words of an accent, or `None` for the rest of the text.
    of: Option<&'doc str>,
    /// More than one for a gradient.
    colors: Vec<&'doc HexColor>,
    /// The least contrast that is easy to read.
    needs: f64,
}

/// What of a text can be harder or easier to read than the rest.
fn inks<'doc>(doc: &'doc Doc, text: &'doc TextNode) -> Vec<Ink<'doc>> {
    let letters = doc.letters(text);
    let size = doc.measure(&letters.size);
    let rest = accent::leave_words(&text.accents, &text.text) || text.accents.is_empty();
    let rest = rest.then(|| Ink {
        of: None,
        colors: doc.colors(&text.color).collect(),
        needs: needs(size, letters.weight),
    });
    let others = text.accents.iter().filter(|accent| accent.can_be_harder_to_read());
    let accents = others.map(|accent| Ink {
        of: Some(&accent.words),
        colors: match &accent.color {
            Some(color) => vec![doc.color(color)],
            None => doc.colors(&text.color).collect(),
        },
        needs: needs(size, accent.weight.unwrap_or(letters.weight)),
    });
    rest.into_iter().chain(accents).collect()
}

/// The worst of the text and its accents.
pub(crate) fn contrast<'doc>(
    doc: &'doc Doc,
    text: &'doc TextNode,
    words: Rect,
    layers: &Layers<'doc>,
    drawing: &Drawing,
) -> Contrast<'doc> {
    let mut worst = Contrast::Fine;
    for ink in inks(doc, text) {
        let next = contrast_of(&ink, doc, text, words, layers, drawing);
        worst = match (worst, next) {
            (
                Contrast::Low { ratio, needs, .. },
                Contrast::Low {
                    ratio: other,
                    needs: wanted,
                    ..
                },
            ) if other / wanted < ratio / needs => next,
            (Contrast::Low { .. }, _) => worst,
            (_, Contrast::Low { .. }) => next,
            (Contrast::Unclear, _) => worst,
            (Contrast::Fine, _) => next,
        };
    }
    worst
}

/// Goes outward from the text. Each fill is put under both the text and what is behind it so far, and the opacity
/// of a frame applies to both, because it applies to everything in the frame together.
fn contrast_of<'doc>(
    ink: &Ink<'doc>,
    doc: &'doc Doc,
    text: &'doc TextNode,
    mut words: Rect,
    layers: &Layers<'doc>,
    drawing: &Drawing,
) -> Contrast<'doc> {
    let mut pairs: Vec<Pair> = ink
        .colors
        .iter()
        .map(|color| Pair {
            front: Paint::new(color).faded(text.opacity.get()),
            behind: Paint::default(),
        })
        .collect();
    let mut id = &text.id;
    let mut grainy = false;
    loop {
        let (parent, place) = layers.places[id];
        // Grain behind the words counts as far as it can be seen, and grain over them always.
        let hidden = are_opaque(&pairs);
        grainy = grainy
            || layers.touching(parent.map(Node::id), usize::MAX, words).any(|near| {
                let at = layers.places[near].1;
                (at > place || at < place && !hidden) && lays_grain(doc, near, words, layers, drawing)
            });
        if !hidden {
            // The boxes in a tilted frame are larger than what is in them, so one can have words in it that are beside it.
            let tilted = layers.around(id).any(Node::is_tilted);
            for sibling in layers.touching(parent.map(Node::id), place, words) {
                match background(doc, sibling, words, layers, drawing) {
                    Behind::Nothing => {}
                    Behind::Fill(paints) if !tilted => pairs = put_under(&pairs, &paints),
                    Behind::Fill(_) | Behind::Unclear => return Contrast::Unclear,
                }
                if pairs.len() > MAX_PAIRS {
                    return Contrast::Unclear;
                }
                if are_opaque(&pairs) {
                    break;
                }
            }
        }
        if doc.nodes[id].mixes_colors() {
            return Contrast::Unclear;
        }
        let Some(holder) = parent else { break };
        grainy = grainy || holder.has_grain() && !are_opaque(&pairs);
        if holder.has_picture() && !are_opaque(&pairs) {
            return Contrast::Unclear;
        }
        if let Some(fill) = holder
            .surface()
            .and_then(|own| own.fill)
            .filter(|fill| doc.colors(fill).any(shows) && !are_opaque(&pairs))
        {
            if !doc.area(holder.id(), drawing).is_some_and(|area| area.contains(words)) {
                return Contrast::Unclear;
            }
            pairs = put_under(&pairs, &doc.colors(fill).map(Paint::new).collect::<Vec<_>>());
            if pairs.len() > MAX_PAIRS {
                return Contrast::Unclear;
            }
        }
        for Pair { front, behind } in &mut pairs {
            (*front, *behind) = (front.faded(holder.opacity()), behind.faded(holder.opacity()));
        }
        id = holder.id();
        // Glass spreads what is next to the words under them.
        words = words.blurred(holder.glass());
    }
    if !are_opaque(&pairs) {
        return Contrast::Unclear;
    }
    let needs = ink.needs;
    let fine = pairs.iter().filter(|pair| pair.ratio() >= needs).count();
    // Between a lighter and a darker color there is one that is as light as the text.
    let lighter = pairs.iter().filter(|pair| pair.is_lighter()).count();
    let best = pairs.iter().max_by(|a, b| a.ratio().total_cmp(&b.ratio()));
    match best {
        Some(best) if fine == 0 => Contrast::Low {
            of: ink.of,
            ratio: best.ratio(),
            needs,
            text: best.front,
            background: best.behind,
        },
        // The colors would do without the grain. With it, only the picture can say.
        _ if fine == pairs.len() && !grainy && (lighter == 0 || lighter == pairs.len()) => Contrast::Fine,
        _ => Contrast::Unclear,
    }
}

/// Whether a node or something in it has grain where the words are.
fn lays_grain<'doc>(doc: &'doc Doc, id: &'doc Id, words: Rect, layers: &Layers<'doc>, drawing: &Drawing) -> bool {
    let node = &*doc.nodes[id];
    // What is in a soft frame is soft too, and reaches further.
    let near = words.blurred(node.blur());
    let own = || {
        doc.painted(node, drawing)
            .is_some_and(|area| area.overlap(near).is_some())
    };
    let mut inside = layers.touching(Some(id), usize::MAX, near);
    node.has_grain() && own() || inside.any(|child| lays_grain(doc, child, near, layers, drawing))
}

/// Large words need less, as WCAG 2 says.
fn needs(size: f64, weight: u16) -> f64 {
    let large = size >= 24.0 || (size >= 18.66 && weight >= 700);
    if large { 3.0 } else { 4.5 }
}

/// How much of what is behind a text may have too little contrast. A thin line or a few bright leaves are no trouble.
const MAX_HARD: f64 = 0.2;

#[derive(Clone, Copy)]
pub(crate) enum OnPicture<'doc> {
    Fine,
    Hard {
        /// The words of an accent, or `None` for the rest of the text.
        of: Option<&'doc str>,
        /// The part of what is behind the text that has too little contrast, from 0 to 1.
        share: f64,
        needs: f64,
        text: Paint,
        /// One of the colors there that have too little.
        such_as: Paint,
    },
    /// Its colors mix with others, or nothing of what is behind it was seen.
    Unclear,
}

/// Compares a text with the pixels behind it, from a picture without the text.
pub(crate) fn contrast_on_picture<'doc>(
    doc: &'doc Doc,
    text: &'doc TextNode,
    layers: &Layers<'doc>,
    pixels: &[[u8; 3]],
) -> OnPicture<'doc> {
    let changed = |node: &Node| node.mixes_colors() || node.is_tilted();
    // A frame that can be seen through fades the words together with what is behind them in it. Only the result is in the
    // pixels, and not how much of it is the frame.
    let unclear = |holder: &Node| holder.opacity() < 1.0 || changed(holder);
    if pixels.is_empty() || changed(&doc.nodes[&text.id]) || layers.around(&text.id).any(unclear) {
        return OnPicture::Unclear;
    }
    let mut worst = OnPicture::Fine;
    for ink in inks(doc, text) {
        let next = on_pixels(&ink, text.opacity.get(), pixels);
        worst = match (worst, next) {
            (OnPicture::Hard { share, .. }, OnPicture::Hard { share: other, .. }) if other > share => next,
            (OnPicture::Hard { .. }, _) => worst,
            (_, OnPicture::Hard { .. }) => next,
            (OnPicture::Unclear, _) => worst,
            (OnPicture::Fine, _) => next,
        };
    }
    worst
}

fn on_pixels<'doc>(ink: &Ink<'doc>, opacity: f64, pixels: &[[u8; 3]]) -> OnPicture<'doc> {
    let needs = ink.needs;
    // For each color of the text, the pixels that it has too little contrast with.
    let hard = ink.colors.iter().map(|color| {
        let paint = Paint::new(color).faded(opacity);
        let pairs = pixels.iter().map(|pixel| {
            let behind = Paint::from_pixel(*pixel);
            Pair {
                front: paint.over(behind),
                behind,
            }
        });
        (
            Paint::new(color),
            pairs.filter(|pair| pair.ratio() < needs).collect::<Vec<_>>(),
        )
    });
    let hard: Vec<(Paint, Vec<Pair>)> = hard.collect();
    let share = |pairs: &Vec<Pair>| pairs.len() as f64 / pixels.len() as f64;
    if hard.iter().all(|(_, pairs)| share(pairs) <= MAX_HARD) {
        return OnPicture::Fine;
    }
    let best = hard.iter().min_by_key(|(_, pairs)| pairs.len());
    match best {
        Some((text, pairs)) if share(pairs) > MAX_HARD => {
            let mut behind: Vec<Paint> = pairs.iter().map(|pair| pair.behind).collect();
            behind.sort_by(|a, b| a.luminance().total_cmp(&b.luminance()));
            OnPicture::Hard {
                of: ink.of,
                share: share(pairs),
                needs,
                text: *text,
                such_as: behind[behind.len() / 2],
            }
        }
        // One end of a gradient can be read, and the other cannot.
        _ => OnPicture::Unclear,
    }
}

/// More than two gradients over each other, with many stops, are not worth the time.
const MAX_PAIRS: usize = 64;

/// A color of the text on a color behind it. There is one of each, unless there are gradients.
#[derive(Debug, Clone, Copy)]
struct Pair {
    front: Paint,
    behind: Paint,
}

impl Pair {
    fn is_lighter(&self) -> bool {
        self.front.luminance() > self.behind.luminance()
    }

    fn ratio(&self) -> f64 {
        let (a, b) = (self.front.luminance() + 0.05, self.behind.luminance() + 0.05);
        a.max(b) / a.min(b)
    }
}

fn are_opaque(pairs: &[Pair]) -> bool {
    pairs.iter().all(|pair| pair.behind.is_opaque())
}

/// Each pair on each of the colors.
fn put_under(pairs: &[Pair], paints: &[Paint]) -> Vec<Pair> {
    let on = |pair: &Pair, paint: Paint| Pair {
        front: pair.front.over(paint),
        behind: pair.behind.over(paint),
    };
    let all = pairs
        .iter()
        .flat_map(|pair| paints.iter().map(move |paint| on(pair, *paint)));
    all.collect()
}

enum Behind {
    Nothing,
    /// The color, or each one of a gradient.
    Fill(Vec<Paint>),
    Unclear,
}

/// What an earlier node next to the text, or next to a frame around it, puts behind the words.
fn background<'doc>(doc: &'doc Doc, id: &'doc Id, words: Rect, layers: &Layers<'doc>, drawing: &Drawing) -> Behind {
    let node = &*doc.nodes[id];
    let area = doc.painted(node, drawing).map(|area| area.blurred(node.blur()));
    let touches = area.is_some_and(|area| area.overlap(words).is_some());
    let Some(own) = node.surface() else {
        return if touches { Behind::Unclear } else { Behind::Nothing };
    };
    // Its own fill is the background only when nothing in it is behind the words too.
    // What is in a soft frame is soft too, and reaches further.
    let near = words.blurred(node.blur());
    let inside = |child| !matches!(background(doc, child, near, layers, drawing), Behind::Nothing);
    if layers.touching(Some(id), usize::MAX, near).any(inside) {
        return Behind::Unclear;
    }
    if touches && own.covered {
        // Also without a fill, glass spreads what is next to the words under them.
        return Behind::Unclear;
    }
    let Some(fill) = own.fill.filter(|_| touches) else {
        return Behind::Nothing;
    };
    let faded = |color| Paint::new(color).faded(node.opacity());
    let paints: Vec<Paint> = doc.colors(fill).map(faded).collect();
    if paints.iter().all(|paint| paint.alpha == 0.0) {
        Behind::Nothing
    } else if node.is_artwork() {
        // Mixed with other colors, or its box says too little about where it is.
        Behind::Unclear
    } else if area.is_some_and(|area| match node {
        Node::Shape(shape) if shape.kind == ShapeKind::Ellipse => area.ellipse_contains(words),
        _ => area.contains(words),
    }) {
        Behind::Fill(paints)
    } else {
        Behind::Unclear
    }
}
