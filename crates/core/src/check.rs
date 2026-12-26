//! Likely mistakes in a drawn design. The rules are in `docs/features/checks.md`.

use crate::{
    contrast::{Contrast, Layers, OnPicture, alpha, contrast, contrast_on_picture, shows},
    doc::{Doc, Style, StyleValue, styles},
    drawing::{Area, Drawing, Rect},
    error::EditError,
    fill::{Fill, Gradient, Radial},
    node::{FrameNode, Layout, Node, TextNode, TextStyle, body_size, ink, one_px},
    value::{Color, Id, Measure, TokenName, TokenValue, shown},
};
use serde::{Serialize, Serializer};
use std::{
    cell::OnceCell,
    collections::{HashMap, HashSet},
    fmt::Write,
};

const MAX_FINDINGS: usize = 50;
const MAX_NOT_CHECKED: usize = 20;

/// What lies behind a fainter fill can still be seen through it, such as the edge of a button behind a label.
const CARD_ALPHA: f64 = 0.5;

/// What to look at again. Hints only: a design can break every rule on purpose.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Findings {
    /// The worst kind first, and in drawing order within a kind.
    pub findings: Vec<Finding>,
    /// How many more there are.
    pub not_shown: usize,
    /// Texts whose background is not one known color. Only the first ones are written.
    #[serde(serialize_with = "first_ids")]
    pub contrast_not_checked: Vec<Id>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Finding {
    pub check: Check,
    pub id: Id,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Check {
    Overflow,
    Overlap,
    Contrast,
    LastLine,
    FixedValue,
}

impl Findings {
    /// The message is only written when it is shown: two thousand nodes can overlap in two million ways.
    fn add(&mut self, check: Check, id: &Id, message: impl FnOnce() -> String) {
        if self.findings.len() < MAX_FINDINGS {
            self.findings.push(Finding {
                check,
                id: id.clone(),
                message: message(),
            });
        } else {
            self.not_shown += 1;
        }
    }
}

fn first_ids<S: Serializer>(ids: &[Id], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(ids.iter().take(MAX_NOT_CHECKED))
}

/// A node that can be seen, with the frame it is in.
struct Seen<'doc> {
    node: &'doc Node,
    parent: Option<&'doc FrameNode>,
    /// The node that was asked for, or something in it.
    asked_for: bool,
    /// It is tilted, or a frame around it is.
    tilted: bool,
}

/// A node that is compared with the others in the same frame.
struct Neighbor<'doc> {
    node: &'doc Node,
    asked_for: bool,
    /// It may lie over anything but words, and words may lie on its edge.
    is_drawing: bool,
    /// Only worked out when it touches another one, as are the lines.
    painted: OnceCell<Painted>,
    /// Where a drawing is cut off, though it has no box that can be seen.
    cut_lines: OnceCell<Vec<Rect>>,
}

impl Neighbor<'_> {
    fn paints(&self, doc: &Doc, drawing: &Drawing) -> &Painted {
        self.painted.get_or_init(|| doc.painted_in(self.node, drawing))
    }

    fn cut_lines(&self, doc: &Doc, drawing: &Drawing) -> &[Rect] {
        self.cut_lines.get_or_init(|| doc.cut_lines(self.node, drawing))
    }
}

/// Where a node with everything in it paints something that hides words or has a border, and where its own words are.
#[derive(Default)]
struct Painted {
    fills: Vec<Rect>,
    /// Those that hide what is behind them, or make it soft.
    cards: Vec<Rect>,
    borders: Vec<Rect>,
    words: Vec<Rect>,
}

impl Painted {
    /// Words on top of other words make both hard to read, as a fill does.
    fn hides_words_of(&self, below: &Self) -> bool {
        let mut over = self.fills.iter().chain(&self.words);
        over.any(|over| below.words.iter().any(|words| over.overlap(*words).is_some()))
    }

    /// Those that are not on a card of their own.
    fn loose_words(&self) -> impl Iterator<Item = Rect> {
        let on_a_card = |words: Rect| self.cards.iter().any(|card| card.contains(words));
        self.words.iter().copied().filter(move |words| !on_a_card(*words))
    }

    /// Such as a label that is too long for its button.
    fn has_loose_words_on_edge(&self, below: Rect) -> bool {
        self.loose_words().any(|words| words.crosses(below))
    }

    fn has_loose_words_on_line(&self, lines: &[Rect]) -> bool {
        self.loose_words()
            .any(|words| lines.iter().any(|line| words.is_cut_by(*line)))
    }

    fn has_border_through_words_of(&self, below: &Self) -> bool {
        let mut borders = self.borders.iter();
        borders.any(|border| below.words.iter().any(|words| words.crosses(*border)))
    }
}

impl Doc {
    /// Finds likely mistakes in one node with what is in it, or in everything. Nodes that were not drawn are skipped.
    ///
    /// # Errors
    /// When the node does not exist.
    pub fn check(&self, node: Option<&str>, drawing: &Drawing) -> Result<Findings, EditError> {
        let only = node.map(|id| self.find(id).map(Node::id)).transpose()?;
        let mut findings = Findings {
            findings: Vec::new(),
            not_shown: 0,
            contrast_not_checked: Vec::new(),
        };
        let seen = self.seen(only);
        let layers = Layers::new(self, drawing);
        let asked_for = || seen.iter().filter(|seen| seen.asked_for);
        for Seen { node, parent, .. } in asked_for() {
            self.overflow(node, *parent, drawing, &mut findings);
        }
        self.overlaps(&seen, drawing, &mut findings);
        for Seen { node, .. } in asked_for() {
            self.low_contrast(node, &layers, drawing, &mut findings);
        }
        for Seen { node, .. } in asked_for() {
            let written = drawing.get(node.id().as_str()).and_then(|drawn| drawn.text.as_ref());
            if written.is_some_and(|written| written.last_word_alone) {
                findings.add(Check::LastLine, node.id(), || {
                    format!("\"{}\" ends in a line of one word.", shown(node.name()))
                });
            }
        }
        let tokens = Tokens::new(self);
        for Seen { node, .. } in asked_for().filter(|seen| drawing.contains_key(seen.node.id().as_str())) {
            tokens.fixed_values(node, &mut findings);
            self.fixed_letters(node, &mut findings);
        }
        Ok(findings)
    }

    /// Checks the contrast of texts that [`Self::check`] could not, such as those on a photo. `pixels` gives the colors in
    /// a part of a picture of the design that does not have these texts, or none for a part it does not show.
    pub fn check_on_picture(&self, findings: &mut Findings, drawing: &Drawing, pixels: impl Fn(Area) -> Vec<[u8; 3]>) {
        let layers = Layers::new(self, drawing);
        let mut found = Vec::new();
        findings.contrast_not_checked.retain(|id| {
            let node = &*self.nodes[id];
            let (Node::Text(text), Some(words)) = (node, self.words(node, drawing)) else {
                return true;
            };
            match contrast_on_picture(self, text, &layers, &pixels(words.into())) {
                OnPicture::Fine => false,
                OnPicture::Unclear => true,
                OnPicture::Hard { of, share, needs, text: color, such_as } => {
                    let (name, percent) = (named(of, text), (share * 100.0).round());
                    found.push(Finding {
                        check: Check::Contrast,
                        id: id.clone(),
                        message: format!("{name} is hard to read: {percent}% of what is behind it has a contrast below {needs} with {color}, such as {such_as}."),
                    });
                    false
                }
            }
        });
        // Before the kinds that matter less, also when there is only room for some.
        let less = |finding: &Finding| matches!(finding.check, Check::LastLine | Check::FixedValue);
        let place = findings
            .findings
            .iter()
            .position(less)
            .unwrap_or(findings.findings.len());
        findings.findings.splice(place..place, found);
        findings.not_shown += findings.findings.len().saturating_sub(MAX_FINDINGS);
        findings.findings.truncate(MAX_FINDINGS);
    }

    /// Every node that is not made invisible by its opacity, in drawing order.
    fn seen(&self, only: Option<&Id>) -> Vec<Seen<'_>> {
        let mut seen = Vec::with_capacity(self.nodes.len());
        let mut left: Vec<(&Id, Option<&FrameNode>, bool, bool)> = Vec::new();
        left.extend(self.roots.iter().rev().map(|id| (id, None, only.is_none(), false)));
        while let Some((id, parent, asked_for, tilted)) = left.pop() {
            let node = &*self.nodes[id];
            let asked_for = asked_for || only == Some(id);
            if node.opacity() == 0.0 {
                continue;
            }
            let tilted = tilted || node.is_tilted();
            seen.push(Seen {
                node,
                parent,
                asked_for,
                tilted,
            });
            if let Node::Frame(frame) = node {
                let children = frame.children.iter().rev();
                left.extend(children.map(|child| (child, Some(frame), asked_for, tilted)));
            }
        }
        seen
    }

    fn overflow(&self, node: &Node, parent: Option<&FrameNode>, drawing: &Drawing, findings: &mut Findings) {
        let Some(area) = self.area(node.id(), drawing) else {
            return;
        };
        let name = shown(node.name());
        if let Some((frame, room)) = parent.and_then(|frame| Some((frame, self.area(&frame.id, drawing)?))) {
            let beyond = room.beyond(area);
            // A drawing may be cut off, but not words. In a row or column it is more likely that there is no room.
            let placed = frame.layout == Layout::None && frame.clip.cuts() && room.shows_some_of(area);
            let on_purpose = || (node.is_artwork() || placed) && self.painted_in(node, drawing).words.is_empty();
            if beyond != [None; 4] && !on_purpose() {
                findings.add(Check::Overflow, node.id(), || {
                    let (holder, id, sides) = (shown(&frame.name), &frame.id, sides(beyond));
                    if frame.clip.cuts() {
                        format!("\"{name}\" is cut off by \"{holder}\" ({id}): {sides}.")
                    } else {
                        format!("\"{name}\" sticks out {sides} of \"{holder}\" ({id}).")
                    }
                });
            }
        }
        let Some(words) = self.words(node, drawing) else { return };
        let [left, right, _, bottom] = area.beyond(words);
        if left.or(right).is_some() {
            findings.add(Check::Overflow, node.id(), || {
                let sides = sides([left, right, None, None]);
                format!("The text of \"{name}\" sticks out {sides} of its own box.")
            });
        }
        if bottom.is_some() {
            findings.add(Check::Overflow, node.id(), || {
                let (needs, has) = (px(words.bottom - words.top), px(area.bottom - area.top));
                format!("The text of \"{name}\" is {needs} px high, but its box is {has} px.")
            });
        }
    }

    /// Compares the nodes in each frame, and those at the top level, with each other.
    fn overlaps(&self, seen: &[Seen<'_>], drawing: &Drawing, findings: &mut Findings) {
        let asked_for: HashMap<&Id, bool> = seen.iter().map(|seen| (seen.node.id(), seen.asked_for)).collect();
        // In a tilted frame, the boxes of layers next to each other overlap.
        let upright = seen.iter().filter(|seen| !seen.tilted);
        let lists = upright.map(|seen| (seen.node.children(), false));
        for (list, pages) in [(&self.roots[..], true)].into_iter().chain(lists) {
            // Every node is compared with all those before it, and few touch. That is faster in a list of only their boxes.
            let (areas, nodes): (Vec<Rect>, Vec<Neighbor<'_>>) = list
                .iter()
                .filter_map(|id| {
                    let (node, asked_for) = (&*self.nodes[id], *asked_for.get(id)?);
                    if matches!(node, Node::Frame(frame) if !self.is_visible(frame)) {
                        return None;
                    }
                    let area = self.painted(node, drawing)?;
                    let neighbor = Neighbor {
                        node,
                        asked_for,
                        is_drawing: node.is_artwork() || !pages && self.has_no_edge(node, drawing),
                        painted: OnceCell::new(),
                        cut_lines: OnceCell::new(),
                    };
                    Some((area, neighbor))
                })
                .unzip();
            for (place, (over, &top)) in nodes.iter().zip(&areas).enumerate() {
                for (under, &bottom) in areas[..place].iter().enumerate() {
                    let Some((w, h)) = top.overlap(bottom) else { continue };
                    let under = &nodes[under];
                    if !(over.asked_for || under.asked_for) {
                        continue;
                    }
                    let (above, below) = (over.node, under.node);
                    if matches!((above, below), (Node::Vector(_), Node::Vector(_))) {
                        continue;
                    }
                    let (paints, under_it) = (over.paints(self, drawing), under.paints(self, drawing));
                    // One inside the other is how a badge lies on a card, and a picture is made of drawings over each
                    // other. Whole pages never lie over each other on purpose.
                    let inside = top.contains(bottom) || bottom.contains(top);
                    let partly = !inside && !over.is_drawing && !under.is_drawing;
                    let on_a_cut = || paints.has_loose_words_on_line(under.cut_lines(self, drawing));
                    let is_mistake = if pages || !(paints.words.is_empty() || under_it.words.is_empty()) {
                        partly
                    } else {
                        partly
                            && (paints.has_loose_words_on_edge(bottom) || paints.has_border_through_words_of(under_it))
                    };
                    let is_mistake = is_mistake || !inside && !over.is_drawing && under.is_drawing && on_a_cut();
                    if !(is_mistake || paints.hides_words_of(under_it)) {
                        continue;
                    }
                    findings.add(Check::Overlap, above.id(), || {
                        let (name, other, id) = (shown(above.name()), shown(below.name()), below.id());
                        if matches!(below, Node::Text(_)) && self.has_fill(above) && top.contains(bottom) {
                            format!("\"{name}\" lies over the text \"{other}\" ({id}).")
                        } else {
                            format!("\"{name}\" covers {} x {} px of \"{other}\" ({id}).", px(w), px(h))
                        }
                    });
                }
            }
        }
    }

    /// What a node paints with everything in it, without what a frame cuts off.
    fn painted_in(&self, node: &Node, drawing: &Drawing) -> Painted {
        let mut painted = Painted::default();
        let mut left: Vec<(&Node, Option<Rect>, f64)> = vec![(node, None, 1.0)];
        while let Some((node, clip, opacity)) = left.pop() {
            let opacity = opacity * node.opacity();
            if opacity == 0.0 {
                continue;
            }
            let cut = |area: Rect| clip.map_or(Some(area), |clip| clip.intersection(area));
            let area = self.painted(node, drawing).and_then(cut);
            if matches!(node, Node::Text(_)) {
                painted.words.extend(area);
            } else if self.has_fill(node) || node.glass() > 0.0 {
                painted.fills.extend(area);
                if self.is_card(node, opacity) {
                    painted.cards.extend(area);
                }
            }
            if matches!(node, Node::Frame(frame) if self.shows(&frame.stroke)) && !node.is_artwork() {
                painted.borders.extend(area);
            }
            let clip = match (node, area) {
                (Node::Frame(_), None) if node.cuts() => continue,
                (Node::Frame(_), Some(area)) if node.cuts() => Some(area),
                _ => clip,
            };
            left.extend(node.children().iter().map(|id| (&*self.nodes[id], clip, opacity)));
        }
        painted
    }

    /// Not what is soft or mixed with what is behind it. `opacity` is its own with that of the frames around it.
    fn is_card(&self, node: &Node, opacity: f64) -> bool {
        if node.mixes_colors() {
            return false;
        }
        let fill = match node {
            Node::Frame(frame) if frame.glass.get() > 0.0 || frame.picture.is_some() => return opacity >= CARD_ALPHA,
            Node::Frame(frame) => &frame.fill,
            Node::Vector(vector) => &vector.fill,
            Node::Text(_) => return false,
        };
        let hides = |fill: &Fill| self.colors(fill).all(|color| alpha(color) * opacity >= CARD_ALPHA);
        fill.as_ref().is_some_and(hides)
    }

    /// Nobody sees where its box ends: a path, artwork, a glow that fades out, or a frame with nothing but those. It can
    /// still be cut off somewhere, see [`Self::cut_lines`].
    fn has_no_edge(&self, node: &Node, drawing: &Drawing) -> bool {
        if node.opacity() == 0.0 {
            return true;
        }
        let frame = match node {
            Node::Vector(_) => return true,
            Node::Text(_) => return false,
            Node::Frame(frame) => frame,
        };
        if node.is_artwork() {
            return self.painted_in(node, drawing).words.is_empty();
        }
        (!self.has_paint(frame) || self.glow(frame).is_some())
            && frame
                .children
                .iter()
                .all(|id| self.has_no_edge(&self.nodes[id], drawing))
    }

    /// How far a glow can be seen from the top left of its box, as parts of the width and the height: left, top, right and
    /// bottom. That can be more than the box. `None` when it does not get clear, or the frame paints something else too.
    fn glow(&self, frame: &FrameNode) -> Option<[f64; 4]> {
        let only_fill = frame.glass.get() == 0.0
            && frame.picture.is_none()
            && !self.shows(&frame.stroke)
            && frame.shadows.is_empty();
        let Some(Fill::Gradient(Gradient::Radial(Radial { x, y, radius, stops }))) = &frame.fill else {
            return None;
        };
        let clear = stops.iter().rev().take_while(|stop| !shows(self.color(&stop.color)));
        let reach = radius.get() * clear.last()?.at.get();
        let (x, y) = (x.get(), y.get());
        only_fill.then_some([x - reach, y - reach, x + reach, y + reach])
    }

    /// The straight lines where something in a drawing stops, because a frame or its own box is too small for it. Each is
    /// a box without a width or without a height.
    fn cut_lines(&self, node: &Node, drawing: &Drawing) -> Vec<Rect> {
        let mut lines = Vec::new();
        // The first box ends in lines. The second does not, because it is that of artwork, such as a circle.
        let mut left = vec![(node, (Rect::EVERYTHING, Rect::EVERYTHING), false)];
        while let Some((node, around, in_artwork)) = left.pop() {
            let Some(area) = self.area(node.id(), drawing).filter(|_| node.opacity() > 0.0) else {
                continue;
            };
            let (room, limit) = around;
            let in_artwork = in_artwork || node.is_artwork();
            let own = if in_artwork {
                limit.intersection(area).map(|limit| (room, limit))
            } else {
                room.intersection(area).map(|room| (room, limit))
            };
            // What is painted, and where that can be seen. A glow can be larger than its own box.
            let painted = match node {
                Node::Frame(frame) if !self.has_paint(frame) => None,
                Node::Frame(frame) => match self.glow(frame) {
                    Some(parts) => own.map(|own| (area.part(parts), own)),
                    None => Some((area, around)),
                },
                Node::Text(_) | Node::Vector(_) => Some((area, around)),
            };
            let cuts = painted.and_then(|(all, (room, limit))| Some(room.cuts(limit.intersection(all)?)));
            lines.extend(cuts.into_iter().flatten());
            if let Some(around) = if node.cuts() { own } else { Some(around) } {
                let children = node.children().iter();
                left.extend(children.map(|id| (&*self.nodes[id], around, in_artwork)));
            }
        }
        lines
    }

    fn is_visible(&self, frame: &FrameNode) -> bool {
        self.has_paint(frame) || !frame.children.is_empty()
    }

    /// It paints something itself, and not only what is in it.
    fn has_paint(&self, frame: &FrameNode) -> bool {
        frame.glass.get() > 0.0
            || self.shows(&frame.fill)
            || frame.picture.is_some()
            || self.shows(&frame.stroke)
            || !frame.shadows.is_empty()
    }

    fn has_fill(&self, node: &Node) -> bool {
        let fill = match node {
            Node::Frame(node) if node.picture.is_some() => return true,
            Node::Frame(node) => &node.fill,
            Node::Vector(node) => &node.fill,
            Node::Text(_) => &None,
        };
        self.shows(fill)
    }

    fn shows(&self, fill: &Option<Fill>) -> bool {
        fill.as_ref().is_some_and(|fill| self.colors(fill).any(shows))
    }

    /// A text that looks as a text style says, but does not follow it.
    fn fixed_letters(&self, node: &Node, findings: &mut Findings) {
        let Node::Text(text) = node else { return };
        let Some(own) = text.letters().filter(|own| *own != TextStyle::default()) else {
            return;
        };
        let names: Vec<String> = self
            .text_styles
            .iter()
            .filter(|(_, style)| **style == own)
            .map(|(name, _)| name.to_string())
            .collect();
        if !names.is_empty() {
            findings.add(Check::FixedValue, node.id(), || {
                let (name, names) = (shown(node.name()), and(&names));
                format!("\"{name}\" has the letters of the text style {names}. Use the style if it means the same.")
            });
        }
    }

    fn low_contrast<'doc>(
        &'doc self,
        node: &'doc Node,
        layers: &Layers<'doc>,
        drawing: &Drawing,
        findings: &mut Findings,
    ) {
        let Node::Text(text) = node else { return };
        let Some(words) = self.words(node, drawing) else { return };
        match contrast(self, text, words, layers, drawing) {
            Contrast::Fine => {}
            Contrast::Unclear => {
                findings.contrast_not_checked.push(text.id.clone());
            }
            Contrast::Low {
                of,
                ratio,
                needs,
                text: color,
                background,
            } => findings.add(Check::Contrast, &text.id, || {
                // Cut, not rounded: 4.499 is not 4.5.
                let ratio = (ratio * 100.0).floor() / 100.0;
                let name = named(of, text);
                format!("{name} has a contrast of {ratio}, but needs {needs}: {color} on {background}.")
            }),
        }
    }
}

/// A text in a message, or some of its words.
fn named(words: Option<&str>, text: &TextNode) -> String {
    let name = shown(&text.name);
    match words {
        Some(words) => format!("\"{}\" in \"{name}\"", shown(words)),
        None => format!("\"{name}\""),
    }
}

/// What a measure is for. A radius says nothing about a gap of the same size.
fn purpose(property: &str) -> &str {
    match property {
        "gap" | "padding" => "space",
        other => other,
    }
}

/// The names of the tokens that hold each value.
struct Tokens<'doc> {
    /// What the tokens with numbers are used for.
    purposes: HashMap<&'doc TokenName, HashSet<String>>,
    colors: HashMap<String, Vec<&'doc TokenName>>,
    numbers: HashMap<u64, Vec<&'doc TokenName>>,
}

impl<'doc> Tokens<'doc> {
    fn new(doc: &'doc Doc) -> Self {
        let mut tokens = Self {
            purposes: HashMap::new(),
            colors: HashMap::new(),
            numbers: HashMap::new(),
        };
        let mut used = |property: &str, measure: &'doc Measure| {
            if let Measure::Token(name) = measure {
                let purposes = tokens.purposes.entry(name).or_default();
                purposes.insert(purpose(property).to_owned());
            }
        };
        for style in doc.text_styles.values() {
            used("size", &style.size);
        }
        for Style { property, value } in doc.nodes.values().flat_map(|node| styles(node)) {
            if let StyleValue::Measure(measure) = value {
                used(&property, measure);
            }
        }
        for (name, value) in &doc.tokens {
            match value {
                TokenValue::Color(hex) => tokens.colors.entry(same(hex.as_str())).or_default().push(name),
                TokenValue::Number(n) => tokens.numbers.entry(n.get().to_bits()).or_default().push(name),
            }
        }
        tokens
    }

    fn fixed_values(&self, node: &Node, findings: &mut Findings) {
        for Style { property, value } in styles(node) {
            // Nobody chose a default, and it is left out when an agent reads the design.
            let is_default = match value {
                StyleValue::Color(color) => property == "color" && ink() == Fill::Color(color.clone()),
                StyleValue::Measure(size) if property == "size" => *size == body_size(),
                StyleValue::Measure(width) if property == "strokeWidth" => *width == one_px(),
                StyleValue::Measure(_) => false,
            };
            if is_default {
                continue;
            }
            let (names, value): (Vec<&TokenName>, String) = match value {
                StyleValue::Color(Color::Hex(hex)) => {
                    let names = self.colors.get(&same(hex.as_str()));
                    (names.cloned().unwrap_or_default(), hex.as_str().to_owned())
                }
                StyleValue::Measure(Measure::Px(number)) => {
                    let n = number.get();
                    // Zero says "none", which is not a value to share.
                    if n == 0.0 {
                        continue;
                    }
                    let names = self.numbers.get(&n.to_bits()).into_iter().flatten().copied();
                    let fits = |name: &&TokenName| {
                        let purposes = self.purposes.get(*name);
                        purposes.is_none_or(|purposes| purposes.contains(purpose(&property)))
                    };
                    (names.filter(fits).collect(), n.to_string())
                }
                StyleValue::Color(Color::Token(_)) | StyleValue::Measure(Measure::Token(_)) => continue,
            };
            if names.is_empty() {
                continue;
            }
            findings.add(Check::FixedValue, node.id(), || {
                let it = if names.len() == 1 { "it" } else { "one" };
                let names = and(&names.iter().map(|name| format!("${name}")).collect::<Vec<_>>());
                let name = shown(node.name());
                format!("The {property} of \"{name}\" is {value}, the value of {names}. Use the token if {it} means the same.")
            });
        }
    }
}

/// The same text for the same color: "#fff000" and "#FFF000FF" are one.
fn same(hex: &str) -> String {
    let mut hex = hex.to_ascii_uppercase();
    if hex.len() == 9 && hex.ends_with("FF") {
        hex.truncate(7);
    }
    hex
}

/// "12 px on the right and 4 px at the bottom", from the left, right, top and bottom.
fn sides(beyond: [Option<f64>; 4]) -> String {
    let names = ["on the left", "on the right", "at the top", "at the bottom"];
    let sides = beyond.into_iter().zip(names);
    let sides: Vec<String> = sides
        .filter_map(|(far, side)| Some(format!("{} px {side}", px(far?))))
        .collect();
    and(&sides)
}

/// "a, b and c".
fn and(list: &[String]) -> String {
    let mut text = String::new();
    for (i, item) in list.iter().enumerate() {
        let between = match i {
            0 => "",
            _ if i + 1 == list.len() => " and ",
            _ => ", ",
        };
        let _ = write!(text, "{between}{item}");
    }
    text
}

/// At most one decimal.
fn px(length: f64) -> f64 {
    (length * 10.0).round() / 10.0
}
