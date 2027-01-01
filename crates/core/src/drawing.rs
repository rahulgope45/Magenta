//! What the window measured of a drawn design, and the part of it that a picture shows.

use crate::{
    doc::Doc,
    error::EditError,
    node::{Direction, Node},
    value::Id,
};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The longest side of a picture in pixels. Every current Claude model takes this without making it smaller.
const MAX_SIDE: f64 = 1568.0;

/// Text is easier to read at twice its size.
const MAX_SCALE: f64 = 2.0;

/// Room around the design, so that its edges and shadows are in the picture.
const MARGIN: f64 = 32.0;

/// The longest side of the picture on a card, in pixels: a card is up to 320 px wide, on a screen with twice as many.
const CARD_SIDE: f64 = 640.0;

/// The height of what is shown for its width. With the room around it, that is a card of 4 to 3.
const CARD_SHAPE: f64 = 0.77;

/// At least this much of a page is shown, in px, so that a phone is whole.
const CARD_HEIGHT: f64 = 900.0;

/// The room around the design on a card, as a part of its longer side.
const CARD_MARGIN: f64 = 0.04;

/// What was drawn, by the id of its node. Nodes that were not drawn are missing.
pub type Drawing = BTreeMap<String, Drawn>;

/// Where a node is, in the design's own pixels.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(deny_unknown_fields)]
pub struct Drawn {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// Only for a text.
    pub text: Option<Written>,
    /// Where it is in the one around it before it is turned, as x, y, width and height. Only measured for an agent.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub place: Option<[f64; 4]>,
}

/// How a text is laid out. Its height follows from its lines, because WebKit measures letters and not lines.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Written {
    /// From the first word on the left to the last on the right. In a text that runs down, from the one at the top to the
    /// one at the bottom: how far down that starts, and how long it is.
    pub x: f64,
    pub w: f64,
    pub lines: u32,
    /// The last paragraph has more than one line, and the last of them is a single word.
    pub last_word_alone: bool,
    /// It is turned, or a frame around it is. Then `x` and `w` are those of its box, and its lines say nothing about its
    /// height.
    #[serde(default)]
    pub turned: bool,
    /// Only measured for an agent.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub letters: Option<Letters>,
    /// The boxes in which the part of a photo that is in front lies over it, as x, y, width and height. Left out when it is
    /// in no such photo.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub covered: Option<Vec<[f64; 4]>>,
}

/// Around the letters that can be seen, from the top left of the text before it is turned. The box of a text is higher,
/// because there is room above and below the letters of each line.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(deny_unknown_fields)]
pub struct Letters {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// Where the letters of the first line stand, but not for letters on their side.
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub baseline: Option<f64>,
}

/// The part of the design that a picture shows, and how much larger than the design it is.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Crop {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub scale: f64,
}

/// A part of the design, in its own pixels.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl From<Rect> for Area {
    fn from(rect: Rect) -> Self {
        Self {
            x: rect.left,
            y: rect.top,
            w: rect.right - rect.left,
            h: rect.bottom - rect.top,
        }
    }
}

/// The most pixels in an exported picture. While it is made, each takes 8 bytes: half a gigabyte for this many.
const MAX_EXPORT: f64 = 64e6;

/// The longest side of an exported picture. `WebKit` cannot draw one of 32,768 pixels.
const MAX_EXPORT_SIDE: f64 = 32_000.0;

/// How far layers paint beyond the left, top, right and bottom of their boxes, such as with a shadow, by the id of the
/// node. Only the window knows.
pub type Beyond = BTreeMap<String, [f64; 4]>;

impl Area {
    /// All of it, as large as in the design.
    #[must_use]
    pub fn whole(self) -> Crop {
        let Self { x, y, w, h } = self;
        Crop { x, y, w, h, scale: 1.0 }
    }

    /// A picture of this part, `scale` times as large.
    ///
    /// # Errors
    /// When it has too many pixels. Says which size fits.
    pub fn picture(self, scale: u8) -> Result<Crop, String> {
        let size = |scale: u8| (self.w * f64::from(scale), self.h * f64::from(scale));
        let fits = |scale: u8| {
            let (w, h) = size(scale);
            w * h <= MAX_EXPORT && w.max(h) <= MAX_EXPORT_SIDE
        };
        if fits(scale) {
            let scale = f64::from(scale);
            return Ok(Crop { scale, ..self.whole() });
        }
        let (w, h) = size(scale);
        let advice = (1..scale).rev().find(|scale| fits(*scale)).map_or_else(
            || "Export one layer at a time, or everything as SVG.".to_owned(),
            |scale| format!("Choose {scale}x."),
        );
        Err(format!(
            "At {scale}x this is {w:.0} x {h:.0} pixels, which is too large. {advice}"
        ))
    }
}

/// A box with its sides, not its size.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct Rect {
    pub(crate) left: f64,
    pub(crate) top: f64,
    pub(crate) right: f64,
    pub(crate) bottom: f64,
}

/// WebKit rounds, so a pixel is not a mistake.
const TOLERANCE: f64 = 1.0;

/// What is measured has a few thousandths of a pixel too much.
const SPECK: f64 = 0.01;

impl Rect {
    pub(crate) const EVERYTHING: Self = Self {
        left: f64::NEG_INFINITY,
        top: f64::NEG_INFINITY,
        right: f64::INFINITY,
        bottom: f64::INFINITY,
    };

    fn new(x: f64, y: f64, w: f64, h: f64) -> Self {
        Self {
            left: x,
            top: y,
            right: x + w,
            bottom: y + h,
        }
    }

    pub(crate) fn union(self, other: Self) -> Self {
        Self {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }

    /// How many pixels it has.
    pub(crate) fn size(self) -> f64 {
        (self.right - self.left) * (self.bottom - self.top)
    }

    /// What both have in common, or `None` when they do not touch.
    pub(crate) fn intersection(self, other: Self) -> Option<Self> {
        let both = Self {
            left: self.left.max(other.left),
            top: self.top.max(other.top),
            right: self.right.min(other.right),
            bottom: self.bottom.min(other.bottom),
        };
        (both.left <= both.right && both.top <= both.bottom).then_some(both)
    }

    /// The width and height that both cover, unless it is too little to count.
    pub(crate) fn overlap(self, other: Self) -> Option<(f64, f64)> {
        let both = self.intersection(other)?;
        let (w, h) = (both.right - both.left, both.bottom - both.top);
        (w > TOLERANCE && h > TOLERANCE).then_some((w, h))
    }

    /// Something of `inner` is in this one. A thin line counts, though it covers too little for [`Self::overlap`].
    pub(crate) fn shows_some_of(self, inner: Self) -> bool {
        let enough = |shared: f64, whole: f64| shared > TOLERANCE || whole <= TOLERANCE;
        self.intersection(inner).is_some_and(|both| {
            enough(both.right - both.left, inner.right - inner.left)
                && enough(both.bottom - both.top, inner.bottom - inner.top)
        })
    }

    /// How far `inner` sticks out on the left, right, top and bottom, where it is more than a pixel.
    pub(crate) fn beyond(self, inner: Self) -> [Option<f64>; 4] {
        [
            self.left - inner.left,
            inner.right - self.right,
            self.top - inner.top,
            inner.bottom - self.bottom,
        ]
        .map(|px| (px > TOLERANCE).then_some(px))
    }

    /// The lines on its sides where `inner` goes on outside of it. Each is a box without a width or without a height.
    pub(crate) fn cuts(self, inner: Self) -> impl Iterator<Item = Self> {
        let both = self.intersection(inner).filter(|_| self.shows_some_of(inner));
        let [left, right, top, bottom] = self.beyond(inner).map(|px| both.filter(|_| px.is_some()));
        let lines = [
            left.map(|both| Self {
                right: both.left,
                ..both
            }),
            right.map(|both| Self {
                left: both.right,
                ..both
            }),
            top.map(|both| Self {
                bottom: both.top,
                ..both
            }),
            bottom.map(|both| Self {
                top: both.bottom,
                ..both
            }),
        ];
        lines.into_iter().flatten()
    }

    /// The line goes through it, and not only along one of its sides.
    pub(crate) fn is_cut_by(self, line: Self) -> bool {
        let through = |from: f64, to: f64, start: f64, end: f64| {
            if start == end {
                from + TOLERANCE < start && start < to - TOLERANCE
            } else {
                to.min(end) - from.max(start) > TOLERANCE
            }
        };
        through(self.left, self.right, line.left, line.right) && through(self.top, self.bottom, line.top, line.bottom)
    }

    /// A box that is given as parts of this one: left, top, right and bottom.
    pub(crate) fn part(self, [left, top, right, bottom]: [f64; 4]) -> Self {
        let (w, h) = (self.right - self.left, self.bottom - self.top);
        Self {
            left: self.left + left * w,
            top: self.top + top * h,
            right: self.left + right * w,
            bottom: self.top + bottom * h,
        }
    }

    /// A blur of 10 px can be seen about 20 px further.
    pub(crate) fn blurred(self, blur: f64) -> Self {
        self.grown(2.0 * blur)
    }

    fn grown(self, by: f64) -> Self {
        self.further([by; 4])
    }

    /// Larger on the left, top, right and bottom.
    fn further(self, [left, top, right, bottom]: [f64; 4]) -> Self {
        Self {
            left: self.left - left,
            top: self.top - top,
            right: self.right + right,
            bottom: self.bottom + bottom,
        }
    }

    /// The whole pixels on which WebKit paints a box.
    fn snapped(self) -> Self {
        Self {
            left: self.left.round(),
            top: self.top.round(),
            right: self.right.round(),
            bottom: self.bottom.round(),
        }
    }

    /// All the pixels that it is on, and at least one.
    fn covered(self) -> Self {
        let (left, top) = ((self.left + SPECK).floor(), (self.top + SPECK).floor());
        Self {
            left,
            top,
            right: (self.right - SPECK).ceil().max(left + 1.0),
            bottom: (self.bottom - SPECK).ceil().max(top + 1.0),
        }
    }

    /// All of `inner` is in the ellipse that fits in this one, which is not in its corners.
    pub(crate) fn ellipse_contains(self, inner: Self) -> bool {
        let part = |at: f64, from: f64, to: f64| (2.0 * at - from - to) / (to - from);
        let across = [inner.left, inner.right].map(|x| part(x, self.left, self.right).powi(2));
        let down = [inner.top, inner.bottom].map(|y| part(y, self.top, self.bottom).powi(2));
        across[0].max(across[1]) + down[0].max(down[1]) <= 1.0
    }

    pub(crate) fn contains(self, inner: Self) -> bool {
        self.beyond(inner) == [None; 4]
    }

    /// It is partly in the other one, and partly not.
    pub(crate) fn crosses(self, other: Self) -> bool {
        self.overlap(other).is_some() && !other.contains(self)
    }
}

impl Doc {
    /// The box of a node, when it was drawn.
    pub(crate) fn area(&self, id: &Id, drawing: &Drawing) -> Option<Rect> {
        drawing.get(id.as_str()).map(|d| Rect::new(d.x, d.y, d.w, d.h))
    }

    /// Where the words of a text are, without the empty part of its box. `None` when there are none.
    pub(crate) fn words(&self, node: &Node, drawing: &Drawing) -> Option<Rect> {
        let Node::Text(text) = node else { return None };
        let drawn = drawing.get(text.id.as_str())?;
        let written = drawn.text.as_ref().filter(|written| written.lines > 0)?;
        if written.turned {
            return self.area(&text.id, drawing);
        }
        let letters = self.letters(text);
        let thick = f64::from(written.lines) * self.measure(&letters.size) * letters.line_height.get();
        Some(match text.direction {
            Direction::Across => Rect::new(written.x, drawn.y, written.w, thick),
            // The first line is on the right.
            Direction::Upright | Direction::Turned => Rect::new(drawn.x + drawn.w - thick, written.x, thick, written.w),
        })
    }

    /// Where a node paints: only the words of a text, because the rest of its box is empty.
    pub(crate) fn painted(&self, node: &Node, drawing: &Drawing) -> Option<Rect> {
        match node {
            Node::Text(_) => self.words(node, drawing),
            Node::Frame(_) | Node::Vector(_) | Node::Shape(_) | Node::Line(_) | Node::Group(_) => {
                self.area(node.id(), drawing)
            }
        }
    }

    /// Where a node paints something that can be seen: only the letters of a text, when they were measured.
    pub(crate) fn inked(&self, node: &Node, drawing: &Drawing) -> Option<Rect> {
        let painted = self.painted(node, drawing)?;
        let letters = || {
            let drawn = drawing.get(node.id().as_str())?;
            let written = drawn.text.as_ref().filter(|written| !written.turned)?;
            let Letters { x, y, w, h, .. } = written.letters?;
            Some(Rect::new(drawn.x + x, drawn.y + y, w, h))
        };
        Some(letters().unwrap_or(painted))
    }

    /// Where the part of a photo that is in front lies over a text. The boxes do not overlap.
    pub(crate) fn covered(&self, text: &Id, drawing: &Drawing) -> Vec<Rect> {
        let written = drawing.get(text.as_str()).and_then(|drawn| drawn.text.as_ref());
        let boxes = written
            .and_then(|written| written.covered.as_ref())
            .into_iter()
            .flatten();
        boxes.map(|&[x, y, w, h]| Rect::new(x, y, w, h)).collect()
    }

    /// What to show of the design on a small card: everything, but only the top of what is high.
    ///
    /// # Errors
    /// When nothing can be seen.
    pub fn card(&self, drawing: &Drawing) -> Result<Crop, EditError> {
        let all = self.visible(None, drawing)?;
        let (w, whole) = (all.right - all.left, all.bottom - all.top);
        let h = whole.min(CARD_HEIGHT.max(w * CARD_SHAPE));
        let margin = (w.max(h) * CARD_MARGIN).ceil();
        let (x, y) = ((all.left - margin).floor(), (all.top - margin).floor());
        // Without room under what goes on there.
        let bottom = if h < whole { 0.0 } else { margin };
        let (w, h) = ((all.right + margin).ceil() - x, (all.top + h + bottom).ceil() - y);
        let scale = MAX_SCALE.min(CARD_SIDE / w.max(h));
        Ok(Crop { x, y, w, h, scale })
    }

    /// The part of the design to show: one node with what is in it, or everything.
    ///
    /// # Errors
    /// When the node does not exist, or nothing can be seen.
    pub fn crop(&self, node: Option<&str>, drawing: &Drawing) -> Result<Crop, EditError> {
        let all = self.visible(node, drawing)?;
        let (x, y) = ((all.left - MARGIN).floor(), (all.top - MARGIN).floor());
        let (w, h) = ((all.right + MARGIN).ceil() - x, (all.bottom + MARGIN).ceil() - y);
        let scale = MAX_SCALE.min(MAX_SIDE / w.max(h));
        Ok(Crop { x, y, w, h, scale })
    }

    /// The part of the design that is exported: one node with what is in it, or everything. Without a margin, but with the
    /// shadows and the blur around it. Always whole pixels, or its edge would be half empty.
    ///
    /// # Errors
    /// When the node does not exist, or nothing can be seen.
    pub fn exported(&self, node: Option<&str>, drawing: &Drawing, beyond: &Beyond) -> Result<Area, EditError> {
        self.painted_by(node, drawing, beyond)
            .map(|all| Area::from(all.covered()))
    }

    /// Around all that can be seen of one node with what is in it, or of everything.
    fn visible(&self, node: Option<&str>, drawing: &Drawing) -> Result<Rect, EditError> {
        self.painted_by(node, drawing, &Beyond::new())
    }

    fn painted_by(&self, node: Option<&str>, drawing: &Drawing, beyond: &Beyond) -> Result<Rect, EditError> {
        let asked_for = node.map(|id| self.find(id).map(Node::id)).transpose()?;
        let mut left: Vec<(&Id, Option<Rect>, f64, bool)> = match asked_for {
            Some(id) => vec![(id, None, 0.0, false)],
            None => self.roots().iter().map(|id| (id, None, 0.0, false)).collect(),
        };
        let mut all: Option<Rect> = None;
        while let Some((id, clip, blur, turned)) = left.pop() {
            let node = &self.nodes[id];
            // Something far away that nobody can see would make the rest too small to read.
            if node.opacity() == 0.0 && asked_for != Some(id) {
                continue;
            }
            let Some(area) = self.area(id, drawing) else { continue };
            let turned = turned || node.rotation() != 0.0;
            let area = match **node {
                Node::Frame(_) | Node::Shape(_) if !turned => area.snapped(),
                _ => area,
            };
            let whole = self.words(node, drawing).map_or(area, |words| area.union(words));
            // What is in a soft frame is soft too.
            let blur = blur + node.blur();
            let whole = whole.blurred(blur);
            let within = |rect: Rect| clip.map_or(Some(rect), |clip| clip.intersection(rect));
            let more = beyond.get(id.as_str()).copied().unwrap_or_default();
            let Some(seen) = within(whole.further(more)) else {
                continue;
            };
            // A group paints nothing itself, and its box is also around what nobody can see.
            if !matches!(**node, Node::Group(_)) {
                all = Some(all.map_or(seen, |all| all.union(seen)));
            }
            // Its shadow is outside of what it cuts to.
            let clip = if node.cuts() {
                // Nothing that is in it can be seen then, though its shadow can.
                let Some(shared) = within(whole) else { continue };
                Some(shared)
            } else {
                clip
            };
            left.extend(node.children().iter().map(|child| (child, clip, blur, turned)));
        }
        all.ok_or_else(|| EditError::Batch("there is nothing to see. Is the opacity of everything 0?".to_owned()))
    }
}
