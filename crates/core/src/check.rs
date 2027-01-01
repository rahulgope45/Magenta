//! Likely mistakes in a drawn design. The rules are in `docs/features/checks.md`.

use crate::{
    contrast::{Contrast, Layers, OnPicture, alpha, contrast, contrast_on_picture, shows},
    doc::{Doc, Style, StyleValue, styles},
    drawing::{Area, Drawing, Rect},
    error::EditError,
    fill::{Fill, Gradient, Radial},
    node::{Direction, Layout, Node, Surface, TextNode, TextStyle, body_size, ink, one_px},
    value::{Color, Id, Measure, TokenName, TokenValue, shown},
};
use serde::{Deserialize, Serialize, Serializer};
use std::{
    cell::OnceCell,
    collections::{HashMap, HashSet},
    fmt::Write,
};

const MAX_FINDINGS: usize = 50;
const MAX_NOT_CHECKED: usize = 20;

/// How many findings wait for a picture at most.
const MAX_PENDING: usize = 500;

/// What lies behind a fainter fill can still be seen through it, such as the edge of a button behind a label.
const CARD_ALPHA: f64 = 0.5;

/// A word that runs behind someone is half covered on purpose. Of one that is covered more than this, little can be read.
const MOST_COVERED: f64 = 0.75;

/// What to look at again. Hints only: a design can break every rule on purpose.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Findings {
    /// The worst kind first, and in drawing order within a kind.
    pub findings: Vec<Finding>,
    /// How many more there are.
    pub not_shown: usize,
    /// How many are left out because the layer says that they are on purpose.
    #[serde(skip_serializing_if = "is_zero")]
    pub intended: usize,
    /// Texts whose background is not one known color. Only the first ones are written.
    #[serde(serialize_with = "first_ids")]
    pub contrast_not_checked: Vec<Id>,
    /// Those that a picture can still show to be none. They take no place in the list until then: see [`Self::settled`].
    #[serde(skip)]
    pending: Vec<Pending>,
}

/// Words over the edge of a photo. When all of them are easy to read there, it is no mistake.
#[derive(Debug, Clone, PartialEq)]
struct Pending {
    finding: Finding,
    /// Each text, with its part that is on the photo.
    words: Vec<(Id, Rect)>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Finding {
    pub check: Check,
    pub id: Id,
    pub message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub enum Check {
    Overflow,
    Overlap,
    Contrast,
    LastLine,
    FixedValue,
}

impl Finding {
    fn new(check: Check, node: &Node, message: String) -> Self {
        Self {
            check,
            id: node.id().clone(),
            message,
        }
    }
}

impl Findings {
    /// The message is only written when it is shown: two thousand nodes can overlap in two million ways.
    fn add(&mut self, check: Check, node: &Node, message: impl FnOnce() -> String) {
        if node.intends(check) {
            self.intended += 1;
        } else if self.findings.len() < MAX_FINDINGS {
            self.findings.push(Finding::new(check, node, message()));
        } else {
            self.not_shown += 1;
        }
    }

    /// Only counts if some of these words are hard to read on the photo that they are on.
    fn add_pending(&mut self, check: Check, node: &Node, words: Vec<(Id, Rect)>, message: impl FnOnce() -> String) {
        if node.intends(check) {
            self.intended += 1;
        } else if self.pending.len() < MAX_PENDING {
            let finding = Finding::new(check, node, message());
            self.pending.push(Pending { finding, words });
        } else {
            self.not_shown += 1;
        }
    }

    /// The texts that a picture has to leave out for [`Doc::check_on_picture`].
    #[must_use]
    pub fn unclear(&self) -> Vec<Id> {
        let mut seen = HashSet::new();
        let on_photo = self.pending.iter().flat_map(|pending| &pending.words).map(|(id, _)| id);
        let all = self.contrast_not_checked.iter().chain(on_photo);
        all.filter(|id| seen.insert(*id)).cloned().collect()
    }

    /// What is found once there are no more pictures. What none of them showed to be fine counts.
    #[must_use]
    pub fn settled(mut self) -> Self {
        let left = std::mem::take(&mut self.pending)
            .into_iter()
            .map(|pending| pending.finding);
        let place = self.findings.partition_point(|finding| finding.check <= Check::Overlap);
        self.findings.splice(place..place, left);
        self.keep_the_worst();
        self
    }

    fn keep_the_worst(&mut self) {
        self.not_shown += self.findings.len().saturating_sub(MAX_FINDINGS);
        self.findings.truncate(MAX_FINDINGS);
    }
}

#[expect(clippy::trivially_copy_pass_by_ref, reason = "serde asks for a reference")]
fn is_zero(count: &usize) -> bool {
    *count == 0
}

fn first_ids<S: Serializer>(ids: &[Id], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(ids.iter().take(MAX_NOT_CHECKED))
}

/// A node that can be seen, with what it is in. That is never a plain group, but what is around the group.
struct Seen<'doc> {
    node: &'doc Node,
    parent: Option<&'doc Node>,
    /// The node that was asked for, or something in it.
    asked_for: bool,
    /// It is tilted, or a frame around it is.
    tilted: bool,
    /// It has a place of its own in a row or column, or the group has that it is in there.
    free: bool,
}

/// A node that is compared with the others in the same frame.
struct Neighbor<'doc> {
    node: &'doc Node,
    /// That of the plain group it is in, if it is in one.
    place: usize,
    opacity: f64,
    asked_for: bool,
    /// It may lie over anything but words, and words may lie on its edge.
    is_drawing: bool,
    /// Only worked out when it touches another one, as are the lines.
    painted: OnceCell<Painted<'doc>>,
    /// Where a drawing is cut off, though it has no box that can be seen.
    cut_lines: OnceCell<Vec<Rect>>,
}

impl<'doc> Neighbor<'doc> {
    fn paints(&self, doc: &'doc Doc, drawing: &Drawing) -> &Painted<'doc> {
        self.painted
            .get_or_init(|| doc.painted_in(self.node, self.opacity, drawing))
    }

    fn cut_lines(&self, doc: &Doc, drawing: &Drawing) -> &[Rect] {
        self.cut_lines.get_or_init(|| doc.cut_lines(self.node, drawing))
    }
}

/// Where a node with everything in it paints something that hides words or has a border, and where its own words are.
#[derive(Default)]
struct Painted<'doc> {
    fills: Vec<Rect>,
    /// Those that hide what is behind them, or make it soft.
    cards: Vec<Rect>,
    borders: Vec<Rect>,
    words: Vec<Words<'doc>>,
}

/// Where a text has its letters.
#[derive(Clone, Copy)]
struct Words<'doc> {
    text: &'doc Id,
    area: Rect,
}

impl<'doc> Painted<'doc> {
    /// Words on top of other words make both hard to read, as a fill does.
    fn hides_words_of(&self, below: &Self) -> bool {
        let words = self.words.iter().map(|words| &words.area);
        let mut over = self.fills.iter().chain(words);
        over.any(|over| below.words.iter().any(|words| over.overlap(words.area).is_some()))
    }

    /// Those that are not on a card of their own.
    fn loose_words(&self) -> impl Iterator<Item = Words<'doc>> {
        let on_a_card = |words: Rect| self.cards.iter().any(|card| card.contains(words));
        self.words.iter().copied().filter(move |words| !on_a_card(words.area))
    }

    /// Such as a label that is too long for its button.
    fn loose_words_on_edge(&self, below: Rect) -> impl Iterator<Item = Words<'doc>> {
        self.loose_words().filter(move |words| words.area.crosses(below))
    }

    fn has_loose_words_on_line(&self, lines: &[Rect]) -> bool {
        self.loose_words()
            .any(|words| lines.iter().any(|line| words.area.is_cut_by(*line)))
    }

    fn has_border_through_words_of(&self, below: &Self) -> bool {
        let mut borders = self.borders.iter();
        borders.any(|border| below.words.iter().any(|words| words.area.crosses(*border)))
    }
}

impl Doc {
    /// Finds likely mistakes in these nodes with what is in them, or in everything when there are none. Nodes that were
    /// not drawn are skipped.
    ///
    /// # Errors
    /// When a node does not exist.
    pub fn check(&self, nodes: &[String], drawing: &Drawing) -> Result<Findings, EditError> {
        let only: Vec<&Id> = nodes
            .iter()
            .map(|id| Ok(self.find(id)?.id()))
            .collect::<Result<_, EditError>>()?;
        let mut findings = Findings {
            findings: Vec::new(),
            not_shown: 0,
            intended: 0,
            contrast_not_checked: Vec::new(),
            pending: Vec::new(),
        };
        let seen = self.seen(&only);
        let layers = Layers::new(self, drawing);
        let asked_for = || seen.iter().filter(|seen| seen.asked_for);
        for seen in asked_for() {
            self.overflow(seen, drawing, &mut findings);
        }
        self.overlaps(&seen, drawing, &mut findings);
        for Seen { node, .. } in asked_for() {
            // Its color makes no difference where nobody sees it.
            if !self.is_covered(node, &layers, drawing, &mut findings) {
                self.low_contrast(node, &layers, drawing, &mut findings);
            }
        }
        for Seen { node, .. } in asked_for() {
            let written = drawing.get(node.id().as_str()).and_then(|drawn| drawn.text.as_ref());
            if written.is_some_and(|written| written.last_word_alone) {
                findings.add(Check::LastLine, node, || {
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
    /// a part of a picture of the design, without those in some boxes, or none for a part it does not show. `hidden` are the texts that the picture leaves
    /// out, of those in [`Findings::unclear`]. Only they are checked, because the others lie over what is behind them.
    pub fn check_on_picture(
        &self,
        findings: &mut Findings,
        drawing: &Drawing,
        hidden: &[Id],
        pixels: impl Fn(Area, &[Area]) -> Vec<[u8; 3]>,
    ) {
        let hidden: HashSet<&Id> = hidden.iter().collect();
        let layers = Layers::new(self, drawing);
        // No letters can be seen where a part of a photo is in front of them.
        let behind = |id: &Id, words: Rect| {
            let covered: Vec<Area> = self.covered(id, drawing).into_iter().map(Area::from).collect();
            pixels(words.into(), &covered)
        };
        let is_easy = |(id, area): &(Id, Rect)| {
            let Node::Text(text) = &*self.nodes[id] else {
                return false;
            };
            hidden.contains(id)
                && matches!(
                    contrast_on_picture(self, text, &layers, &behind(id, *area)),
                    OnPicture::Fine
                )
        };
        findings.pending.retain_mut(|pending| {
            pending.words.retain(|words| !is_easy(words));
            !pending.words.is_empty()
        });
        let mut found = Vec::new();
        findings.contrast_not_checked.retain(|id| {
            if !hidden.contains(id) {
                return true;
            }
            let node = &*self.nodes[id];
            let (Node::Text(text), Some(words)) = (node, self.words(node, drawing)) else {
                return true;
            };
            match contrast_on_picture(self, text, &layers, &behind(id, words)) {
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
        findings.keep_the_worst();
    }

    /// Those that are the node or in it, or all without a node.
    #[must_use]
    pub fn only_in(&self, node: Option<&str>, ids: &[Id]) -> Vec<Id> {
        let Some(node) = node else { return ids.to_vec() };
        let mut inside = HashSet::new();
        let mut left: Vec<&Id> = self.find(node).map(Node::id).into_iter().collect();
        while let Some(id) = left.pop() {
            inside.insert(id);
            left.extend(self.nodes[id].children());
        }
        ids.iter().filter(|id| inside.contains(id)).cloned().collect()
    }

    /// Every node that is not made invisible by its opacity, in drawing order.
    fn seen(&self, only: &[&Id]) -> Vec<Seen<'_>> {
        /// What a node has from those around it.
        #[derive(Clone, Copy)]
        struct Around<'doc> {
            parent: Option<&'doc Node>,
            asked_for: bool,
            tilted: bool,
            /// Whether the group is free that it is in, if it is in one.
            group: Option<bool>,
        }
        let canvas = Around {
            parent: None,
            asked_for: only.is_empty(),
            tilted: false,
            group: None,
        };
        let mut seen = Vec::with_capacity(self.nodes.len());
        let mut left: Vec<(&Id, Around<'_>)> = self.roots().iter().rev().map(|id| (id, canvas)).collect();
        while let Some((id, around)) = left.pop() {
            let node = &*self.nodes[id];
            if node.opacity() == 0.0 {
                continue;
            }
            let asked_for = around.asked_for || only.contains(&id);
            let tilted = around.tilted || node.is_tilted();
            let free = around.group.unwrap_or(node.is_free());
            seen.push(Seen {
                node,
                parent: around.parent,
                asked_for,
                tilted,
                free,
            });
            let is_group = node.is_plain_group();
            let around = Around {
                parent: if is_group { around.parent } else { Some(node) },
                asked_for,
                tilted,
                group: is_group.then_some(free),
            };
            left.extend(node.children().iter().rev().map(|child| (child, around)));
        }
        seen
    }

    fn overflow(&self, seen: &Seen<'_>, drawing: &Drawing, findings: &mut Findings) {
        let Seen { node, parent, free, .. } = *seen;
        let Some(area) = self.area(node.id(), drawing) else {
            return;
        };
        let name = shown(node.name());
        if node.is_plain_group() {
            return;
        }
        // Nothing sticks out of a group: its box is around what is in it.
        let frame = parent.and_then(|parent| match parent {
            Node::Frame(frame) => Some(frame),
            _ => None,
        });
        if let Some((frame, room)) = frame.and_then(|frame| Some((frame, self.area(&frame.id, drawing)?))) {
            let beyond = room.beyond(area);
            // A drawing may be cut off, but not words. In a row or column it is more likely that there is no room.
            let placed = (frame.layout == Layout::None || free) && frame.clip.cuts() && room.shows_some_of(area);
            let on_purpose = || (node.is_artwork() || placed) && self.painted_in(node, 1.0, drawing).words.is_empty();
            if beyond != [None; 4] && !on_purpose() {
                findings.add(Check::Overflow, node, || {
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
        let [left, right, top, bottom] = area.beyond(words);
        let down = matches!(node, Node::Text(text) if text.direction != Direction::Across);
        // Its lines are too long, or there are too many of them.
        let (long, many) = if down {
            ([None, None, top, bottom], left)
        } else {
            ([left, right, None, None], bottom)
        };
        if long != [None; 4] {
            findings.add(Check::Overflow, node, || {
                format!("The text of \"{name}\" sticks out {} of its own box.", sides(long))
            });
        }
        if many.is_some() {
            findings.add(Check::Overflow, node, || {
                let size = |rect: Rect| {
                    px(if down {
                        rect.right - rect.left
                    } else {
                        rect.bottom - rect.top
                    })
                };
                let (needs, has, side) = (size(words), size(area), if down { "wide" } else { "high" });
                format!("The text of \"{name}\" is {needs} px {side}, but its box is {has} px.")
            });
        }
    }

    /// The nodes in a list, with those in a plain group in its place, how much of them can be seen through the group, and
    /// their place in the list.
    fn without_groups<'doc>(&'doc self, list: &'doc [Id]) -> Vec<(&'doc Node, f64, usize)> {
        let mut nodes = Vec::with_capacity(list.len());
        let mut left: Vec<(&Id, f64, usize)> = list
            .iter()
            .enumerate()
            .rev()
            .map(|(place, id)| (id, 1.0, place))
            .collect();
        while let Some((id, opacity, place)) = left.pop() {
            let node = &*self.nodes[id];
            if node.is_plain_group() {
                let children = node.children().iter().rev();
                left.extend(children.map(|child| (child, opacity * node.opacity(), place)));
            } else {
                nodes.push((node, opacity, place));
            }
        }
        nodes
    }

    /// Compares the nodes in each frame, and those at the top level, with each other.
    fn overlaps(&self, seen: &[Seen<'_>], drawing: &Drawing, findings: &mut Findings) {
        let asked_for: HashMap<&Id, bool> = seen.iter().map(|seen| (seen.node.id(), seen.asked_for)).collect();
        // In a tilted frame, the boxes of layers next to each other overlap.
        let top: HashSet<&Id> = self.roots().iter().collect();
        // A plain group belongs to the list it is in. At the top level it has one of its own as well, because the layers in
        // it are not pages.
        let has_list = |node: &Node| !node.is_plain_group() || top.contains(node.id());
        let upright = seen.iter().filter(|seen| !seen.tilted && has_list(seen.node));
        let lists = upright.map(|seen| (seen.node.children(), false));
        for (list, pages) in [(self.roots(), true)].into_iter().chain(lists) {
            // Every node is compared with all those before it, and few touch. That is faster in a list of only their boxes.
            let (areas, nodes): (Vec<Rect>, Vec<Neighbor<'_>>) = self
                .without_groups(list)
                .into_iter()
                .filter_map(|(node, opacity, place)| {
                    let asked_for = *asked_for.get(node.id())?;
                    if node.surface().is_some_and(|own| !self.has_paint(own)) && node.children().is_empty() {
                        return None;
                    }
                    let area = self.inked(node, drawing)?;
                    let neighbor = Neighbor {
                        node,
                        place,
                        opacity,
                        asked_for,
                        is_drawing: node.is_artwork() || !pages && self.has_no_edge(node, drawing),
                        painted: OnceCell::new(),
                        cut_lines: OnceCell::new(),
                    };
                    Some((area, neighbor))
                })
                .unzip();
            for (at, (over, &top)) in nodes.iter().zip(&areas).enumerate() {
                for (under, &bottom) in areas[..at].iter().enumerate() {
                    let Some((w, h)) = top.overlap(bottom) else { continue };
                    let under = &nodes[under];
                    let one_page = pages && over.place == under.place;
                    if one_page || !(over.asked_for || under.asked_for) {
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
                    let mut on_photo = Vec::new();
                    let is_mistake = if pages || !(paints.words.is_empty() || under_it.words.is_empty()) {
                        partly
                    } else {
                        partly && paints.has_border_through_words_of(under_it)
                    };
                    let is_mistake = is_mistake || !inside && !over.is_drawing && under.is_drawing && on_a_cut();
                    if !(is_mistake || paints.hides_words_of(under_it)) {
                        let mut on_edge = paints.loose_words_on_edge(bottom).filter(|_| partly).peekable();
                        if on_edge.peek().is_none() {
                            continue;
                        }
                        // Words may start beside a photo and go on over it, if they can be read there. Only the picture
                        // says so, for the texts that were asked for.
                        if below.has_picture() {
                            let asked_for = on_edge.filter(|words| asked_for.get(words.text) == Some(&true));
                            let on_it = |words: Words<'_>| Some((words.text.clone(), words.area.intersection(bottom)?));
                            on_photo = asked_for.filter_map(on_it).collect();
                            if on_photo.is_empty() {
                                continue;
                            }
                        }
                    }
                    let message = || {
                        let (name, other, id) = (shown(above.name()), shown(below.name()), below.id());
                        if matches!(below, Node::Text(_)) && self.has_fill(above) && top.contains(bottom) {
                            format!("\"{name}\" lies over the text \"{other}\" ({id}).")
                        } else {
                            format!("\"{name}\" covers {} x {} px of \"{other}\" ({id}).", px(w), px(h))
                        }
                    };
                    if on_photo.is_empty() {
                        findings.add(Check::Overlap, above, message);
                    } else {
                        findings.add_pending(Check::Overlap, above, on_photo, message);
                    }
                }
            }
        }
    }

    /// What a node paints with everything in it, without what a frame cuts off. `opacity` is that of the group around it.
    fn painted_in<'doc>(&'doc self, node: &'doc Node, opacity: f64, drawing: &Drawing) -> Painted<'doc> {
        let mut painted = Painted::default();
        let mut left: Vec<(&'doc Node, Option<Rect>, f64)> = vec![(node, None, opacity)];
        while let Some((node, clip, opacity)) = left.pop() {
            let opacity = opacity * node.opacity();
            if opacity == 0.0 {
                continue;
            }
            let cut = |area: Rect| clip.map_or(Some(area), |clip| clip.intersection(area));
            let area = self.inked(node, drawing).and_then(cut);
            if matches!(node, Node::Text(_)) {
                painted.words.extend(area.map(|area| Words { text: node.id(), area }));
            } else if self.has_fill(node) || node.glass() > 0.0 {
                painted.fills.extend(area);
                if self.is_card(node, opacity) {
                    painted.cards.extend(area);
                }
            }
            if node.surface().is_some_and(|own| self.shows(own.stroke)) && !node.is_artwork() {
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
        if node.surface().is_some_and(|own| own.covered) {
            return opacity >= CARD_ALPHA;
        }
        let hides = |fill: &Fill| self.colors(fill).all(|color| alpha(color) * opacity >= CARD_ALPHA);
        fill_of(node).is_some_and(hides)
    }

    /// Nobody sees where its box ends: a path, artwork, a glow that fades out, or a frame with nothing but those. It can
    /// still be cut off somewhere, see [`Self::cut_lines`].
    fn has_no_edge(&self, node: &Node, drawing: &Drawing) -> bool {
        if node.opacity() == 0.0 {
            return true;
        }
        let own = match node {
            Node::Vector(_) | Node::Line(_) => return true,
            Node::Text(_) => return false,
            Node::Frame(_) | Node::Shape(_) | Node::Group(_) => node.surface(),
        };
        if node.is_artwork() {
            return self.painted_in(node, 1.0, drawing).words.is_empty();
        }
        own.is_none_or(|own| !self.has_paint(own) || self.glow(own).is_some())
            && node
                .children()
                .iter()
                .all(|id| self.has_no_edge(&self.nodes[id], drawing))
    }

    /// How far a glow can be seen from the top left of its box, as parts of the width and the height: left, top, right and
    /// bottom. That can be more than the box. `None` when it does not get clear, or something else is painted too.
    fn glow(&self, own: Surface<'_>) -> Option<[f64; 4]> {
        let only_fill = !own.covered && !self.shows(own.stroke) && own.shadows.is_empty();
        let Some(Fill::Gradient(Gradient::Radial(Radial { x, y, radius, stops }))) = own.fill else {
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
            let painted = match node.surface() {
                Some(surface) if !self.has_paint(surface) => None,
                Some(surface) => match self.glow(surface) {
                    Some(parts) => own.map(|own| (area.part(parts), own)),
                    None => Some((area, around)),
                },
                None => Some((area, around)),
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

    /// It paints something itself, and not only what is in it.
    fn has_paint(&self, own: Surface<'_>) -> bool {
        own.covered || self.shows(own.fill) || self.shows(own.stroke) || !own.shadows.is_empty()
    }

    fn has_fill(&self, node: &Node) -> bool {
        node.has_picture() || self.shows(fill_of(node))
    }

    fn shows(&self, fill: Option<&Fill>) -> bool {
        fill.is_some_and(|fill| self.colors(fill).any(shows))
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
            findings.add(Check::FixedValue, node, || {
                let (name, names) = (shown(node.name()), and(&names));
                format!("\"{name}\" has the letters of the text style {names}. Use the style if it means the same.")
            });
        }
    }

    /// Whether the part of a photo that is in front leaves too little of a text to read, which is a mistake.
    fn is_covered(&self, node: &Node, layers: &Layers<'_>, drawing: &Drawing, findings: &mut Findings) -> bool {
        let Node::Text(text) = node else { return false };
        let Some(letters) = self.inked(node, drawing) else {
            return false;
        };
        let covered = self.covered(&text.id, drawing).into_iter();
        let covered: f64 = covered
            .filter_map(|area| area.intersection(letters))
            .map(Rect::size)
            .sum();
        let share = covered / letters.size();
        let photo = layers.around(&text.id).find(|holder| holder.has_front());
        let Some(photo) = photo.filter(|_| share > MOST_COVERED) else {
            return false;
        };
        findings.add(Check::Overlap, node, || {
            let (name, percent) = (shown(photo.name()), (share * 100.0).round());
            let (id, text) = (photo.id(), shown(&text.name));
            format!("The part of \"{name}\" ({id}) that is in front covers {percent}% of the text \"{text}\".")
        });
        true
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
            Contrast::Unclear if node.intends(Check::Contrast) => {}
            Contrast::Unclear => findings.contrast_not_checked.push(text.id.clone()),
            Contrast::Low {
                of,
                ratio,
                needs,
                text: color,
                background,
            } => findings.add(Check::Contrast, node, || {
                // Cut, not rounded: 4.499 is not 4.5.
                let ratio = (ratio * 100.0).floor() / 100.0;
                let name = named(of, text);
                format!("{name} has a contrast of {ratio}, but needs {needs}: {color} on {background}.")
            }),
        }
    }
}

/// What it is filled with. A line and a text have a color, but cover nothing.
fn fill_of(node: &Node) -> Option<&Fill> {
    match node {
        Node::Frame(frame) => frame.fill.as_ref(),
        Node::Shape(shape) => shape.fill.as_ref(),
        Node::Vector(vector) => vector.fill.as_ref(),
        Node::Text(_) | Node::Line(_) | Node::Group(_) => None,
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

/// What a value is for. A radius says nothing about a gap of the same size.
fn purpose(property: &str) -> &str {
    match property {
        "gap" | "x" | "y" => "space",
        "w" | "h" => "side",
        side if side.starts_with("padding") => "space",
        color if color.contains(".stops[") => "stop",
        other => other,
    }
}

/// The names of the tokens that hold each value.
struct Tokens<'doc> {
    /// What the tokens are used for.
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
        let mut used = |property: &str, name: &'doc TokenName| {
            let purposes = tokens.purposes.entry(name).or_default();
            purposes.insert(purpose(property).to_owned());
        };
        for style in doc.text_styles.values() {
            if let Measure::Token(name) = &style.size {
                used("size", name);
            }
        }
        for Style { property, value } in doc.nodes.values().flat_map(|node| styles(node)) {
            match value {
                StyleValue::Measure(Measure::Token(name)) | StyleValue::Color(Color::Token(name)) => {
                    used(&property, name);
                }
                StyleValue::Measure(Measure::Px(_)) | StyleValue::Color(Color::Hex(_)) => {}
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
            // Where a layer is and how large says little: most of those numbers are measured, and only happen to be the same.
            if matches!(&*property, "x" | "y" | "w" | "h") {
                continue;
            }
            // Nobody chose a default, and it is left out when an agent reads the design.
            let is_default = match value {
                StyleValue::Color(color) => {
                    (property == "color" || property == "stroke" && matches!(node, Node::Line(_)))
                        && ink() == Fill::Color(color.clone())
                }
                StyleValue::Measure(size) if property == "size" => *size == body_size(),
                StyleValue::Measure(width) if property == "strokeWidth" => *width == one_px(),
                StyleValue::Measure(_) => false,
            };
            if is_default {
                continue;
            }
            let purpose = purpose(&property);
            let fits = |name: &&TokenName| {
                let purposes = self.purposes.get(*name);
                purposes.is_none_or(|purposes| purposes.contains(purpose))
            };
            let (names, value): (Vec<&TokenName>, String) = match value {
                StyleValue::Color(Color::Hex(hex)) => {
                    let names = self.colors.get(&same(hex.as_str())).into_iter().flatten().copied();
                    // Gradients draw light and metal, in colors that only happen to be those of a text or a card.
                    let names = names.filter(|name| purpose != "stop" || fits(name));
                    (names.collect(), hex.as_str().to_owned())
                }
                StyleValue::Measure(Measure::Px(number)) => {
                    let n = number.get();
                    // Zero says "none", which is not a value to share.
                    if n == 0.0 {
                        continue;
                    }
                    let names = self.numbers.get(&n.to_bits()).into_iter().flatten().copied();
                    (names.filter(fits).collect(), n.to_string())
                }
                StyleValue::Color(Color::Token(_)) | StyleValue::Measure(Measure::Token(_)) => continue,
            };
            if names.is_empty() {
                continue;
            }
            findings.add(Check::FixedValue, node, || {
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
