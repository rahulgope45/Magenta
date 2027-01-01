//! The six kinds of node. Shared properties are written out in each kind on purpose:
//! serde's `flatten` would drop the list of valid names from its errors.

use crate::accent::{self, Accent, accents, lines};
use crate::check::Check;
use crate::clip::Clip;
use crate::fill::Fill;
use crate::json::{Object, located, word};
use crate::padding::Padding;
use crate::picture::Picture;
use crate::value::{Color, HexColor, Id, Measure, Number, Size, SizeWord, StyleName, shown};
use serde::{
    Deserialize, Deserializer, Serialize,
    de::{Error, SeqAccess, Visitor},
};
use serde_json::{Map, Value};
use std::{collections::BTreeSet, fmt};

const MAX_SHADOWS: usize = 8;

/// One thing on the canvas.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum Node {
    Frame(FrameNode),
    Text(TextNode),
    Vector(VectorNode),
    Shape(ShapeNode),
    Line(LineNode),
    Group(GroupNode),
}

/// A box that can hold other nodes and lay them out.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct FrameNode {
    pub(crate) id: Id,
    #[serde(deserialize_with = "name")]
    pub(crate) name: String,
    /// Used at the top level, in a frame whose layout is "none", or when it is free.
    #[serde(default, deserialize_with = "place")]
    pub(crate) x: Measure,
    #[serde(default, deserialize_with = "place")]
    pub(crate) y: Measure,
    /// Takes no part in the row or column it is in: `x` and `y` place it in that frame. Does nothing elsewhere.
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) free: bool,
    /// The checks that should not report it again, because it is so on purpose.
    #[serde(default, deserialize_with = "checks")]
    pub(crate) intended: BTreeSet<Check>,
    #[serde(default)]
    pub(crate) w: Size,
    #[serde(default)]
    pub(crate) h: Size,
    #[serde(default = "one", deserialize_with = "opacity")]
    pub(crate) opacity: Number,
    /// Makes the layer soft, with everything in it.
    #[serde(default, deserialize_with = "layer_blur")]
    pub(crate) blur: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) blend: Blend,
    /// Clockwise around the middle, in degrees. Does not change the layout.
    #[serde(default)]
    pub(crate) rotation: Number,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) fill: Option<Fill>,
    /// Over the fill, and under what is in the frame.
    #[serde(default, deserialize_with = "picture", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) picture: Option<Box<Picture>>,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) stroke: Option<Fill>,
    #[serde(default = "one_px")]
    pub(crate) stroke_width: Measure,
    #[serde(default)]
    pub(crate) radius: Measure,
    #[serde(default, deserialize_with = "word")]
    pub(crate) layout: Layout,
    #[serde(default)]
    pub(crate) gap: Measure,
    #[serde(default)]
    pub(crate) padding: Padding,
    #[serde(default, deserialize_with = "word")]
    pub(crate) align: Align,
    #[serde(default, deserialize_with = "word")]
    pub(crate) justify: Justify,
    #[serde(default)]
    pub(crate) clip: Clip,
    /// How much it frosts what is behind it, in pixels.
    #[serde(default, deserialize_with = "glass")]
    pub(crate) glass: Number,
    /// How strong the film grain over it is. It lies over the fill, the picture and the stroke, and under what is in it.
    #[serde(default, deserialize_with = "grain")]
    pub(crate) grain: Number,
    /// How large one grain is, in pixels.
    #[serde(default = "one", deserialize_with = "grain_size")]
    pub(crate) grain_size: Number,
    /// Drawn first to last, the first on top.
    #[serde(default, deserialize_with = "shadows")]
    pub(crate) shadows: Vec<Shadow>,
    #[serde(default)]
    pub(crate) children: Vec<Id>,
}

/// How the letters of many texts look. The color is not part of it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TextStyle {
    #[serde(default = "inter", deserialize_with = "font")]
    pub(crate) font: String,
    #[serde(default = "body_size")]
    pub(crate) size: Measure,
    #[serde(default = "regular", deserialize_with = "weight")]
    pub(crate) weight: u16,
    /// A multiple of the font size.
    #[serde(default = "body_line_height", deserialize_with = "line_height")]
    pub(crate) line_height: Number,
    /// A part of the font size, added after each letter.
    #[serde(default, deserialize_with = "letter_spacing")]
    pub(crate) letter_spacing: Number,
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) italic: bool,
}

/// A piece of text. Its letters look as its text style says, or as its own properties do. It never has both, and
/// never neither: see [`TextNode::settle`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TextNode {
    pub(crate) id: Id,
    #[serde(deserialize_with = "name")]
    pub(crate) name: String,
    #[serde(default, deserialize_with = "place")]
    pub(crate) x: Measure,
    #[serde(default, deserialize_with = "place")]
    pub(crate) y: Measure,
    /// Takes no part in the row or column it is in: `x` and `y` place it in that frame. Does nothing elsewhere.
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) free: bool,
    /// The checks that should not report it again, because it is so on purpose.
    #[serde(default, deserialize_with = "checks")]
    pub(crate) intended: BTreeSet<Check>,
    #[serde(default)]
    pub(crate) w: Size,
    #[serde(default)]
    pub(crate) h: Size,
    #[serde(default = "one", deserialize_with = "opacity")]
    pub(crate) opacity: Number,
    /// Makes the layer soft, with everything in it.
    #[serde(default, deserialize_with = "layer_blur")]
    pub(crate) blur: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) blend: Blend,
    /// Clockwise around the middle, in degrees. Does not change the layout.
    #[serde(default)]
    pub(crate) rotation: Number,
    #[serde(deserialize_with = "lines")]
    pub(crate) text: String,
    #[serde(default = "ink")]
    pub(crate) color: Fill,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) style: Option<StyleName>,
    #[serde(default, deserialize_with = "own_font", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) font: Option<String>,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) size: Option<Measure>,
    #[serde(default, deserialize_with = "own_weight", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) weight: Option<u16>,
    /// A multiple of the font size.
    #[serde(
        default,
        deserialize_with = "own_line_height",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(test, ts(optional))]
    pub(crate) line_height: Option<Number>,
    /// A part of the font size, added after each letter.
    #[serde(
        default,
        deserialize_with = "own_letter_spacing",
        skip_serializing_if = "Option::is_none"
    )]
    #[cfg_attr(test, ts(optional))]
    pub(crate) letter_spacing: Option<Number>,
    #[serde(default, deserialize_with = "own_italic", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) italic: Option<bool>,
    #[serde(default, deserialize_with = "word")]
    pub(crate) text_align: TextAlign,
    #[serde(default, deserialize_with = "word")]
    pub(crate) direction: Direction,
    /// Words that look different from the rest, also in a text that has a style.
    #[serde(default, deserialize_with = "accents")]
    pub(crate) accents: Vec<Accent>,
}

/// The properties of a text that a text style holds instead.
pub(crate) const LETTERS: [&str; 6] = ["font", "size", "weight", "lineHeight", "letterSpacing", "italic"];

/// Why a text cannot have this property of its own.
pub(crate) fn comes_from(style: &StyleName, property: &str) -> String {
    format!(
        "\"{property}\" comes from the text style \"{style}\"; change that with set_text_style, or set style to null \
         to give this text its own"
    )
}

impl Default for TextStyle {
    fn default() -> Self {
        Self {
            font: inter(),
            size: body_size(),
            weight: regular(),
            line_height: body_line_height(),
            letter_spacing: Number::default(),
            italic: false,
        }
    }
}

impl TextNode {
    /// Fills in the defaults of a text without a style, and refuses letters of its own beside one. Also refuses accents
    /// that do not fit the text.
    fn settle(mut self) -> Result<Self, String> {
        accent::check(&self.accents, &self.text)?;
        let Some(style) = &self.style else {
            let usual = TextStyle::default();
            self.font.get_or_insert(usual.font);
            self.size.get_or_insert(usual.size);
            self.weight.get_or_insert(usual.weight);
            self.line_height.get_or_insert(usual.line_height);
            self.letter_spacing.get_or_insert(usual.letter_spacing);
            self.italic.get_or_insert(usual.italic);
            return Ok(self);
        };
        let own = [
            self.font.is_some(),
            self.size.is_some(),
            self.weight.is_some(),
            self.line_height.is_some(),
            self.letter_spacing.is_some(),
            self.italic.is_some(),
        ];
        match LETTERS.iter().zip(own).find(|(_, own)| *own) {
            Some((name, _)) => Err(comes_from(style, name)),
            None => Ok(self),
        }
    }

    /// Its own letters. `None` when it has a text style.
    pub(crate) fn letters(&self) -> Option<TextStyle> {
        Some(TextStyle {
            font: self.font.clone()?,
            size: self.size.clone()?,
            weight: self.weight?,
            line_height: self.line_height?,
            letter_spacing: self.letter_spacing?,
            italic: self.italic?,
        })
    }
}

/// One SVG path, such as an icon.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VectorNode {
    pub(crate) id: Id,
    #[serde(deserialize_with = "name")]
    pub(crate) name: String,
    #[serde(default, deserialize_with = "place")]
    pub(crate) x: Measure,
    #[serde(default, deserialize_with = "place")]
    pub(crate) y: Measure,
    /// Takes no part in the row or column it is in: `x` and `y` place it in that frame. Does nothing elsewhere.
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) free: bool,
    /// The checks that should not report it again, because it is so on purpose.
    #[serde(default, deserialize_with = "checks")]
    pub(crate) intended: BTreeSet<Check>,
    #[serde(default)]
    pub(crate) w: Size,
    #[serde(default)]
    pub(crate) h: Size,
    #[serde(default = "one", deserialize_with = "opacity")]
    pub(crate) opacity: Number,
    /// Makes the layer soft, with everything in it.
    #[serde(default, deserialize_with = "layer_blur")]
    pub(crate) blur: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) blend: Blend,
    /// Clockwise around the middle, in degrees. Does not change the layout.
    #[serde(default)]
    pub(crate) rotation: Number,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) fill: Option<Fill>,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) stroke: Option<Fill>,
    #[serde(default = "one_px")]
    pub(crate) stroke_width: Measure,
    /// How the stroke ends, and how it goes around a corner.
    #[serde(default, deserialize_with = "word")]
    pub(crate) stroke_cap: StrokeCap,
    /// Left, top, width and height.
    #[serde(deserialize_with = "view_box")]
    pub(crate) view_box: [Number; 4],
    /// SVG path data.
    pub(crate) path: String,
    #[serde(default, deserialize_with = "word")]
    pub(crate) fill_rule: FillRule,
}

/// A rectangle or an ellipse. Nothing goes into it: that is what frames are for.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShapeNode {
    pub(crate) id: Id,
    #[serde(deserialize_with = "name")]
    pub(crate) name: String,
    #[serde(default, deserialize_with = "place")]
    pub(crate) x: Measure,
    #[serde(default, deserialize_with = "place")]
    pub(crate) y: Measure,
    /// Takes no part in the row or column it is in: `x` and `y` place it in that frame. Does nothing elsewhere.
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) free: bool,
    /// The checks that should not report it again, because it is so on purpose.
    #[serde(default, deserialize_with = "checks")]
    pub(crate) intended: BTreeSet<Check>,
    #[serde(default = "hundred", deserialize_with = "side")]
    pub(crate) w: Size,
    #[serde(default = "hundred", deserialize_with = "side")]
    pub(crate) h: Size,
    #[serde(default = "one", deserialize_with = "opacity")]
    pub(crate) opacity: Number,
    /// Makes the layer soft.
    #[serde(default, deserialize_with = "layer_blur")]
    pub(crate) blur: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) blend: Blend,
    /// Clockwise around the middle, in degrees. Does not change the layout.
    #[serde(default)]
    pub(crate) rotation: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) kind: ShapeKind,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) fill: Option<Fill>,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) stroke: Option<Fill>,
    #[serde(default = "one_px")]
    pub(crate) stroke_width: Measure,
    /// Only for a rectangle.
    #[serde(default)]
    pub(crate) radius: Measure,
    /// How strong the film grain over it is. It lies over the fill, the picture and the stroke, and under what is in it.
    #[serde(default, deserialize_with = "grain")]
    pub(crate) grain: Number,
    /// How large one grain is, in pixels.
    #[serde(default = "one", deserialize_with = "grain_size")]
    pub(crate) grain_size: Number,
    /// Drawn first to last, the first on top.
    #[serde(default, deserialize_with = "shadows")]
    pub(crate) shadows: Vec<Shadow>,
}

/// A straight line, or an arrow. It lies flat, and its rotation turns it. How high it is, is how thick it is.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LineNode {
    pub(crate) id: Id,
    #[serde(deserialize_with = "name")]
    pub(crate) name: String,
    #[serde(default, deserialize_with = "place")]
    pub(crate) x: Measure,
    #[serde(default, deserialize_with = "place")]
    pub(crate) y: Measure,
    /// Takes no part in the row or column it is in: `x` and `y` place it in that frame. Does nothing elsewhere.
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) free: bool,
    /// The checks that should not report it again, because it is so on purpose.
    #[serde(default, deserialize_with = "checks")]
    pub(crate) intended: BTreeSet<Check>,
    /// How long it is.
    #[serde(default = "hundred", deserialize_with = "side")]
    pub(crate) w: Size,
    #[serde(default = "one", deserialize_with = "opacity")]
    pub(crate) opacity: Number,
    /// Makes the layer soft.
    #[serde(default, deserialize_with = "layer_blur")]
    pub(crate) blur: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) blend: Blend,
    /// Clockwise around the middle, in degrees. Does not change the layout.
    #[serde(default)]
    pub(crate) rotation: Number,
    #[serde(default = "ink")]
    pub(crate) stroke: Fill,
    #[serde(default = "one_px")]
    pub(crate) stroke_width: Measure,
    /// Its left end, before it is turned.
    #[serde(default, deserialize_with = "word")]
    pub(crate) start: LineEnd,
    #[serde(default, deserialize_with = "word")]
    pub(crate) end: LineEnd,
}

/// Layers that are held together. It has no look of its own, only what changes all of them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupNode {
    pub(crate) id: Id,
    #[serde(deserialize_with = "name")]
    pub(crate) name: String,
    #[serde(default)]
    pub(crate) x: Number,
    #[serde(default)]
    pub(crate) y: Number,
    /// Takes no part in the row or column it is in: `x` and `y` place it in that frame. Does nothing elsewhere.
    #[serde(default, deserialize_with = "yes_or_no")]
    pub(crate) free: bool,
    /// The checks that should not report it again, because it is so on purpose.
    #[serde(default, deserialize_with = "checks")]
    pub(crate) intended: BTreeSet<Check>,
    /// The box around what is in it. Only the window can measure that, so it is given.
    #[serde(deserialize_with = "length")]
    pub(crate) w: Number,
    #[serde(deserialize_with = "length")]
    pub(crate) h: Number,
    #[serde(default = "one", deserialize_with = "opacity")]
    pub(crate) opacity: Number,
    /// Makes everything in it soft.
    #[serde(default, deserialize_with = "layer_blur")]
    pub(crate) blur: Number,
    #[serde(default, deserialize_with = "word")]
    pub(crate) blend: Blend,
    /// Clockwise around the middle, in degrees. Does not change the layout.
    #[serde(default)]
    pub(crate) rotation: Number,
    #[serde(default)]
    pub(crate) children: Vec<Id>,
}

/// A shadow behind a frame or a shape.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Shadow {
    #[serde(default)]
    pub(crate) x: Number,
    #[serde(default)]
    pub(crate) y: Number,
    #[serde(default, deserialize_with = "blur")]
    pub(crate) blur: Number,
    #[serde(default)]
    pub(crate) spread: Number,
    pub(crate) color: Color,
}

/// How the colors of a layer mix with what is behind it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "kebab-case")]
pub enum Blend {
    #[default]
    Normal,
    Multiply,
    Screen,
    Overlay,
    PlusLighter,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum ShapeKind {
    #[default]
    Rectangle,
    Ellipse,
}

/// What is at an end of a line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum LineEnd {
    #[default]
    None,
    Arrow,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Layout {
    #[default]
    None,
    Row,
    Column,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Align {
    #[default]
    Start,
    Center,
    End,
    Stretch,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Justify {
    #[default]
    Start,
    Center,
    End,
    Between,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum TextAlign {
    #[default]
    Left,
    Center,
    Right,
}

/// Where the lines of a text run. Those that run down start on the right, as in Japanese, and their left is the top.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    #[default]
    Across,
    /// Down, with each letter under the one before.
    Upright,
    /// Down, with the letters on their side.
    Turned,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum FillRule {
    #[default]
    Nonzero,
    Evenodd,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum StrokeCap {
    #[default]
    Butt,
    Round,
}

/// What a box paints itself, and not what is in it. A group paints nothing.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Surface<'a> {
    pub(crate) fill: Option<&'a Fill>,
    pub(crate) stroke: Option<&'a Fill>,
    pub(crate) shadows: &'a [Shadow],
    /// It has a picture or glass, which nobody knows the color of.
    pub(crate) covered: bool,
}

impl Node {
    /// `None` for what is not a box: texts, paths and lines.
    pub(crate) fn surface(&self) -> Option<Surface<'_>> {
        match self {
            Self::Frame(frame) => Some(Surface {
                fill: frame.fill.as_ref(),
                stroke: frame.stroke.as_ref(),
                shadows: &frame.shadows,
                covered: frame.picture.is_some() || frame.glass.get() > 0.0,
            }),
            Self::Shape(shape) => Some(Surface {
                fill: shape.fill.as_ref(),
                stroke: shape.stroke.as_ref(),
                shadows: &shape.shadows,
                covered: false,
            }),
            Self::Group(_) => Some(Surface {
                fill: None,
                stroke: None,
                shadows: &[],
                covered: false,
            }),
            Self::Text(_) | Self::Vector(_) | Self::Line(_) => None,
        }
    }

    pub fn id(&self) -> &Id {
        match self {
            Self::Frame(node) => &node.id,
            Self::Text(node) => &node.id,
            Self::Vector(node) => &node.id,
            Self::Shape(node) => &node.id,
            Self::Line(node) => &node.id,
            Self::Group(node) => &node.id,
        }
    }

    pub(crate) fn name(&self) -> &str {
        match self {
            Self::Frame(node) => &node.name,
            Self::Text(node) => &node.name,
            Self::Vector(node) => &node.name,
            Self::Shape(node) => &node.name,
            Self::Line(node) => &node.name,
            Self::Group(node) => &node.name,
        }
    }

    pub(crate) fn opacity(&self) -> f64 {
        match self {
            Self::Frame(node) => node.opacity.get(),
            Self::Text(node) => node.opacity.get(),
            Self::Vector(node) => node.opacity.get(),
            Self::Shape(node) => node.opacity.get(),
            Self::Line(node) => node.opacity.get(),
            Self::Group(node) => node.opacity.get(),
        }
    }

    pub(crate) fn blur(&self) -> f64 {
        match self {
            Self::Frame(node) => node.blur.get(),
            Self::Text(node) => node.blur.get(),
            Self::Vector(node) => node.blur.get(),
            Self::Shape(node) => node.blur.get(),
            Self::Line(node) => node.blur.get(),
            Self::Group(node) => node.blur.get(),
        }
    }

    pub(crate) fn blend(&self) -> Blend {
        match self {
            Self::Frame(node) => node.blend,
            Self::Text(node) => node.blend,
            Self::Vector(node) => node.blend,
            Self::Shape(node) => node.blend,
            Self::Line(node) => node.blend,
            Self::Group(node) => node.blend,
        }
    }

    /// Whether it is placed by its own `x` and `y`, also in a row or column.
    pub(crate) fn is_free(&self) -> bool {
        match self {
            Self::Frame(node) => node.free,
            Self::Text(node) => node.free,
            Self::Vector(node) => node.free,
            Self::Shape(node) => node.free,
            Self::Line(node) => node.free,
            Self::Group(node) => node.free,
        }
    }

    /// Whether a finding of this kind is on purpose.
    pub(crate) fn intends(&self, check: Check) -> bool {
        let intended = match self {
            Self::Frame(node) => &node.intended,
            Self::Text(node) => &node.intended,
            Self::Vector(node) => &node.intended,
            Self::Shape(node) => &node.intended,
            Self::Line(node) => &node.intended,
            Self::Group(node) => &node.intended,
        };
        intended.contains(&check)
    }

    pub(crate) fn rotation(&self) -> f64 {
        match self {
            Self::Frame(node) => node.rotation.get(),
            Self::Text(node) => node.rotation.get(),
            Self::Vector(node) => node.rotation.get(),
            Self::Shape(node) => node.rotation.get(),
            Self::Line(node) => node.rotation.get(),
            Self::Group(node) => node.rotation.get(),
        }
    }

    /// Its colors on the screen are not the ones it has, because they are soft or mixed with others.
    pub(crate) fn mixes_colors(&self) -> bool {
        self.blur() > 0.0 || self.blend() != Blend::Normal
    }

    /// Its measured box is larger than the layer, because the box is always upright.
    pub(crate) fn is_tilted(&self) -> bool {
        self.rotation() % 90.0 != 0.0
    }

    /// Drawn as a part of a picture. Such layers lie over each other and stick out on purpose.
    pub(crate) fn is_artwork(&self) -> bool {
        self.mixes_colors() || self.is_tilted() || self.has_shape()
    }

    /// Only holds layers together, so the checks look at those as if the group was not there.
    pub(crate) fn is_plain_group(&self) -> bool {
        matches!(self, Self::Group(_)) && !self.is_artwork()
    }

    /// Its box says little about where it is seen.
    pub(crate) fn has_shape(&self) -> bool {
        matches!(self, Self::Frame(frame) if matches!(frame.clip, Clip::Shape(_)))
    }

    /// Whether it cuts off what is in it.
    pub(crate) fn cuts(&self) -> bool {
        matches!(self, Self::Frame(frame) if frame.clip.cuts())
    }

    /// How much it frosts what is behind it. Only frames do.
    pub(crate) fn glass(&self) -> f64 {
        match self {
            Self::Frame(frame) => frame.glass.get(),
            Self::Text(_) | Self::Vector(_) | Self::Shape(_) | Self::Line(_) | Self::Group(_) => 0.0,
        }
    }

    /// It has film grain, which makes its colors lighter and darker.
    pub(crate) fn has_grain(&self) -> bool {
        match self {
            Self::Frame(frame) => frame.grain.get() > 0.0,
            Self::Shape(shape) => shape.grain.get() > 0.0,
            Self::Text(_) | Self::Vector(_) | Self::Line(_) | Self::Group(_) => false,
        }
    }

    /// The node's type as the format spells it.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Frame(_) => "frame",
            Self::Text(_) => "text",
            Self::Vector(_) => "vector",
            Self::Shape(_) => "shape",
            Self::Line(_) => "line",
            Self::Group(_) => "group",
        }
    }

    pub(crate) fn has_picture(&self) -> bool {
        matches!(self, Self::Frame(frame) if frame.picture.is_some())
    }

    /// A part of its photo lies over what is in it.
    pub(crate) fn has_front(&self) -> bool {
        matches!(self, Self::Frame(frame) if frame.picture.as_ref().is_some_and(|picture| picture.front.is_some()))
    }

    /// Ids of the nodes inside this one. Only frames and groups have any.
    pub fn children(&self) -> &[Id] {
        match self {
            Self::Frame(node) => &node.children,
            Self::Group(node) => &node.children,
            Self::Text(_) | Self::Vector(_) | Self::Shape(_) | Self::Line(_) => &[],
        }
    }

    /// The list of what is inside it, or `None` for a node that holds nothing.
    pub(crate) fn children_mut(&mut self) -> Option<&mut Vec<Id>> {
        match self {
            Self::Frame(node) => Some(&mut node.children),
            Self::Group(node) => Some(&mut node.children),
            Self::Text(_) | Self::Vector(_) | Self::Shape(_) | Self::Line(_) => None,
        }
    }

    /// Every property this type of node can have, as the format spells it.
    #[rustfmt::skip]
    pub fn property_names(&self) -> &'static [&'static str] {
        match self {
            Self::Frame(_) => &[
                "id", "name", "type", "x", "y", "free", "intended", "w", "h", "opacity", "blur", "blend", "rotation", "fill", "picture", "stroke", "strokeWidth", "radius", "layout",
                "gap", "padding", "align", "justify", "clip", "glass", "grain", "grainSize", "shadows", "children",
            ],
            Self::Text(_) => &[
                "id", "name", "type", "x", "y", "free", "intended", "w", "h", "opacity", "blur", "blend", "rotation", "text", "color", "style", "font", "size",
                "weight", "lineHeight", "letterSpacing", "italic", "textAlign", "direction", "accents",
            ],
            Self::Vector(_) => &[
                "id", "name", "type", "x", "y", "free", "intended", "w", "h", "opacity", "blur", "blend", "rotation", "fill", "stroke", "strokeWidth", "strokeCap", "viewBox", "path",
                "fillRule",
            ],
            Self::Shape(_) => &[
                "id", "name", "type", "x", "y", "free", "intended", "w", "h", "opacity", "blur", "blend", "rotation", "kind", "fill", "stroke", "strokeWidth", "radius",
                "grain", "grainSize", "shadows",
            ],
            Self::Line(_) => &[
                "id", "name", "type", "x", "y", "free", "intended", "w", "opacity", "blur", "blend", "rotation", "stroke", "strokeWidth", "start", "end",
            ],
            Self::Group(_) => &[
                "id", "name", "type", "x", "y", "free", "intended", "w", "h", "opacity", "blur", "blend", "rotation", "children",
            ],
        }
    }
}

impl<'de> Deserialize<'de> for Node {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let mut map = Map::deserialize(deserializer)?;
        let kind = map.remove("type").unwrap_or(Value::Null);
        let rest = Value::Object(map);
        match kind.as_str() {
            Some("frame") => located(rest).map(Self::Frame),
            Some("text") => {
                let text: TextNode = located(rest)?;
                text.settle().map(Self::Text).map_err(D::Error::custom)
            }
            Some("vector") => located(rest).map(Self::Vector),
            Some("shape") => located(rest).map(Self::Shape),
            Some("line") => located(rest).map(Self::Line),
            Some("group") => located(rest).map(Self::Group),
            _ => Err(D::Error::custom(format!(
                "{} is not a type of node; use frame, group, shape, line, text or vector",
                shown(&kind)
            ))),
        }
    }
}

/// The property can be left out, but not set to null.
pub(crate) fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(deserializer: D) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

fn picture<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Box<Picture>>, D::Error> {
    Object::deserialize(deserializer).map(|Object(picture)| Some(Box::new(picture)))
}

fn one() -> Number {
    Number::new(1.0)
}
fn hundred() -> Size {
    Size::Measure(Measure::Px(Number::new(100.0)))
}
pub(crate) fn one_px() -> Measure {
    Measure::Px(one())
}
pub(crate) fn ink() -> Fill {
    Fill::Color(Color::Hex(HexColor::ink()))
}
fn inter() -> String {
    "Inter".to_owned()
}
pub(crate) fn body_size() -> Measure {
    Measure::Px(Number::new(16.0))
}
fn regular() -> u16 {
    400
}
fn body_line_height() -> Number {
    Number::new(1.4)
}

pub(crate) fn name<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let name = String::deserialize(deserializer)?;
    if name.is_empty() {
        Err(D::Error::custom("a name cannot be empty"))
    } else {
        Ok(name)
    }
}

/// Only plain characters, because the name ends up in CSS.
fn font<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let font = String::deserialize(deserializer)?;
    if !font.is_empty()
        && font
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b' '))
    {
        Ok(font)
    } else {
        Err(D::Error::custom(format!(
            "{} is not a font name; use letters, digits, spaces, _ or -",
            shown(format_args!("{font:?}"))
        )))
    }
}

pub(crate) fn number_where<'de, D: Deserializer<'de>>(
    deserializer: D,
    allowed: &str,
    accept: impl FnOnce(f64) -> bool,
) -> Result<Number, D::Error> {
    let number = Number::deserialize(deserializer)?;
    if accept(number.get()) {
        Ok(number)
    } else {
        Err(D::Error::custom(format!(
            "{} is not allowed; use a number {allowed}",
            number.get()
        )))
    }
}

/// A width or height of a layer that nothing goes into.
/// A place in a frame, which can also be to the left of it or above it.
fn place<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Measure, D::Error> {
    let value = Value::deserialize(deserializer)?;
    if let Ok(number) = Number::deserialize(&value) {
        return Ok(Measure::Px(number));
    }
    Measure::deserialize(&value).map_err(|_| {
        D::Error::custom(format!(
            "{} is not a place; use a number or a token such as $margin",
            shown(&value)
        ))
    })
}

fn side<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Size, D::Error> {
    let value = Value::deserialize(deserializer)?;
    match Size::deserialize(&value) {
        Ok(Size::Word(SizeWord::Hug)) => Err(D::Error::custom(
            "there is nothing in it to hug; use a number from 0, a token such as $width or \"fill\"",
        )),
        Ok(size) => Ok(size),
        Err(_) => Err(D::Error::custom(format!(
            "{} is not a size here; use a number from 0, a token such as $width or \"fill\"",
            shown(&value)
        ))),
    }
}

fn length<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0", |n| n >= 0.0)
}
fn opacity<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 1", |n| (0.0..=1.0).contains(&n))
}
fn layer_blur<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 200", |n| (0.0..=200.0).contains(&n))
}
fn glass<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 100", |n| (0.0..=100.0).contains(&n))
}
fn grain<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0 to 1", |n| (0.0..=1.0).contains(&n))
}
fn grain_size<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0.5 to 20", |n| (0.5..=20.0).contains(&n))
}
fn line_height<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "above 0", |n| n > 0.0)
}
fn letter_spacing<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from -0.5 to 2", |n| (-0.5..=2.0).contains(&n))
}
fn blur<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Number, D::Error> {
    number_where(deserializer, "from 0", |n| n >= 0.0)
}
fn weight<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u16, D::Error> {
    let whole = |n: f64| (100.0..=900.0).contains(&n) && n.fract() == 0.0;
    number_where(deserializer, "from 100 to 900, without decimals", whole).map(|n| n.get() as u16)
}

pub(crate) fn own_font<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    font(deserializer).map(Some)
}
fn own_line_height<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Number>, D::Error> {
    line_height(deserializer).map(Some)
}
pub(crate) fn own_weight<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<u16>, D::Error> {
    weight(deserializer).map(Some)
}

fn own_letter_spacing<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<Number>, D::Error> {
    letter_spacing(deserializer).map(Some)
}
pub(crate) fn own_italic<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Option<bool>, D::Error> {
    yes_or_no(deserializer).map(Some)
}

/// Names of checks, in any order.
fn checks<'de, D: Deserializer<'de>>(deserializer: D) -> Result<BTreeSet<Check>, D::Error> {
    /// Only from a word, as everywhere.
    struct One(Check);

    impl<'de> Deserialize<'de> for One {
        fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
            word(deserializer).map(Self)
        }
    }

    struct ChecksVisitor;

    impl<'de> Visitor<'de> for ChecksVisitor {
        type Value = BTreeSet<Check>;

        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("a list of checks, such as [\"overlap\"]")
        }

        fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Self::Value, A::Error> {
            let mut checks = BTreeSet::new();
            while let Some(One(check)) = seq.next_element()? {
                checks.insert(check);
            }
            Ok(checks)
        }
    }

    deserializer.deserialize_seq(ChecksVisitor)
}

fn yes_or_no<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
    let value = Value::deserialize(deserializer)?;
    value
        .as_bool()
        .ok_or_else(|| D::Error::custom(format!("{} is not allowed; use true or false", shown(&value))))
}

pub(crate) fn view_box<'de, D: Deserializer<'de>>(deserializer: D) -> Result<[Number; 4], D::Error> {
    let view_box = <[Number; 4]>::deserialize(deserializer)?;
    let [_, _, width, height] = view_box;
    if width.get() > 0.0 && height.get() > 0.0 {
        Ok(view_box)
    } else {
        Err(D::Error::custom(
            "the width and height, which come third and fourth, must be above 0",
        ))
    }
}

fn shadows<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<Shadow>, D::Error> {
    let shadows = Vec::<Object<Shadow>>::deserialize(deserializer)?;
    if shadows.len() <= MAX_SHADOWS {
        Ok(shadows.into_iter().map(|Object(shadow)| shadow).collect())
    } else {
        Err(D::Error::custom(format!(
            "a layer can have at most {MAX_SHADOWS} shadows; got {}",
            shadows.len()
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn parse(json: Value) -> Result<Node, String> {
        serde_json::from_value(json).map_err(|e| e.to_string())
    }

    /// The interface needs them to know what a layer looks like once a property is cleared. Written next to its types.
    #[test]
    fn writes_the_defaults_for_the_interface() {
        let mut all = serde_json::Map::new();
        for kind in ["frame", "text", "vector", "shape", "line", "group"] {
            let given = match kind {
                "group" => json!({ "w": 1, "h": 1 }),
                _ => json!({}),
            };
            let node: Node = serde_json::from_value(with(kind, given.clone())).expect("is valid");
            let Value::Object(mut props) = serde_json::to_value(&node).expect("can be written") else {
                panic!("{kind} is not an object");
            };
            let required = ["id", "name", "type", "text", "viewBox", "path", "children"];
            let given = given.as_object().expect("is an object");
            props.retain(|key, _| !required.contains(&key.as_str()) && !given.contains_key(key));
            all.insert(kind.to_owned(), Value::Object(props));
        }
        assert_eq!(all["shape"]["w"], json!(100));
        assert_eq!(all["text"]["font"], json!("Inter"));

        let json = serde_json::to_string_pretty(&all).expect("can be written");
        let text = format!(
            "// Written by `cargo test`, as the types next to it. Do not edit it.\n\nexport const DEFAULTS = {json} as const\n"
        );
        let folder = std::env::var("TS_RS_EXPORT_DIR").expect("is set in .cargo/config.toml");
        std::fs::write(std::path::Path::new(&folder).join("defaults.ts"), text).expect("can be saved");
    }

    /// A valid node of the given type with some properties replaced or added.
    fn with(kind: &str, props: Value) -> Value {
        let mut node = json!({ "id": "n", "name": "N", "type": kind });
        if kind == "text" {
            node["text"] = json!("Hello");
        }
        if kind == "vector" {
            node["viewBox"] = json!([0, 0, 24, 24]);
            node["path"] = json!("M0 0h24v24z");
        }
        for (key, value) in props.as_object().expect("props are an object") {
            node[key] = value.clone();
        }
        node
    }

    fn full_nodes() -> [Value; 5] {
        let shape = json!({ "x": 1.5, "y": -2, "free": true, "intended": ["overlap", "contrast"], "w": 300, "h": "fill", "opacity": 0.5, "blur": 4, "blend": "screen", "rotation": -30, "fill": "$brand", "stroke": "#11223344", "strokeWidth": 2 });
        let frame = json!({
            "radius": "$radius", "layout": "row", "gap": 8, "padding": [12, "$space"], "align": "center", "justify": "between", "glass": 12, "grain": 0.3, "grainSize": 2,
            "picture": { "file": "beach.jpg", "x": 0.25, "y": 1, "zoom": 1.5, "brightness": 1.2, "contrast": 0.9, "grayscale": 0.5, "front": { "path": "M0 0h1v1z", "viewBox": [0, 0, 4, 3] } },
            "clip": { "path": "M0 0h1v1z", "viewBox": [0, 0, 1, 1] },
            "shadows": [{ "x": 0, "y": 4, "blur": 16, "spread": -2, "color": "#00000033" }], "children": ["a", "b"],
        });
        let text = json!({
            "x": 1, "y": 2, "free": true, "intended": ["overlap", "contrast"], "w": "fill", "h": "hug", "opacity": 1, "blur": 0.5, "blend": "plus-lighter", "rotation": 90, "text": "Hello", "color": "$ink", "font": "Noto Sans",
            "size": "$body", "weight": 700, "lineHeight": 1.25, "letterSpacing": -0.02, "italic": true, "textAlign": "right", "direction": "turned",
            "accents": [{ "words": "llo", "nth": 1, "font": "Lora", "weight": 300, "italic": false, "color": "$brand" }],
        });
        let mut full_frame = with("frame", shape.clone());
        for (key, value) in frame.as_object().expect("object") {
            full_frame[key] = value.clone();
        }
        let mut vector = with("vector", shape);
        vector["fillRule"] = json!("evenodd");
        vector["strokeCap"] = json!("round");
        let ellipse = json!({
            "x": 1, "y": 2, "free": true, "intended": ["overlap", "contrast"], "w": "fill", "h": 80, "opacity": 0.5, "blur": 4, "blend": "screen", "rotation": 12.5, "kind": "ellipse", "fill": "$brand", "stroke": "#112233",
            "strokeWidth": 2, "radius": "$radius", "grain": 1, "grainSize": 0.5, "shadows": [{ "x": 0, "y": 4, "blur": 16, "spread": -2, "color": "#00000033" }],
        });
        let line = json!({
            "x": 1, "y": 2, "free": true, "intended": ["overlap", "contrast"], "w": 240.5, "opacity": 0.5, "blur": 4, "blend": "screen", "rotation": -30.25, "stroke": "$brand", "strokeWidth": "$thin", "start": "arrow", "end": "arrow",
        });
        [
            full_frame,
            with("text", text),
            vector,
            with("shape", ellipse),
            with("line", line),
        ]
    }

    #[test]
    fn text_gets_its_defaults() {
        let node = parse(with("text", json!({}))).expect("valid text");
        assert_eq!(
            serde_json::to_value(node).expect("serializes"),
            json!({
                "id": "n", "name": "N", "type": "text", "x": 0, "y": 0, "free": false, "intended": [], "w": "hug", "h": "hug", "opacity": 1, "blur": 0, "blend": "normal",
                "rotation": 0, "text": "Hello",
                "color": "#1A1A1A", "font": "Inter", "size": 16, "weight": 400, "lineHeight": 1.4, "letterSpacing": 0, "italic": false, "textAlign": "left", "direction": "across", "accents": [],
            })
        );
    }

    #[test]
    fn frames_and_shadows_get_their_defaults() {
        let node = parse(with("frame", json!({ "shadows": [{ "color": "$brand" }] }))).expect("valid frame");
        assert_eq!(
            serde_json::to_value(node).expect("serializes"),
            json!({
                "id": "n", "name": "N", "type": "frame", "x": 0, "y": 0, "free": false, "intended": [], "w": "hug", "h": "hug", "opacity": 1, "blur": 0, "blend": "normal",
                "rotation": 0, "strokeWidth": 1,
                "radius": 0, "layout": "none", "gap": 0, "padding": 0, "align": "start", "justify": "start", "clip": false, "glass": 0, "grain": 0, "grainSize": 1,
                "shadows": [{ "x": 0, "y": 0, "blur": 0, "spread": 0, "color": "$brand" }], "children": [],
            })
        );
    }

    #[test]
    fn shapes_and_lines_get_their_defaults() {
        let written = |kind| {
            let node = parse(with(kind, json!({}))).expect("needs nothing else");
            serde_json::to_value(node).expect("serializes")
        };
        assert_eq!(
            written("shape"),
            json!({
                "id": "n", "name": "N", "type": "shape", "x": 0, "y": 0, "free": false, "intended": [], "w": 100, "h": 100, "opacity": 1, "blur": 0, "blend": "normal",
                "rotation": 0, "kind": "rectangle", "strokeWidth": 1, "radius": 0, "grain": 0, "grainSize": 1, "shadows": [],
            })
        );
        assert_eq!(
            written("line"),
            json!({
                "id": "n", "name": "N", "type": "line", "x": 0, "y": 0, "free": false, "intended": [], "w": 100, "opacity": 1, "blur": 0, "blend": "normal",
                "rotation": 0, "stroke": "#1A1A1A", "strokeWidth": 1, "start": "none", "end": "none",
            })
        );
    }

    #[test]
    fn every_type_survives_a_round_trip() {
        for json in full_nodes() {
            let node = parse(json.clone()).expect("valid node");
            assert_eq!(serde_json::to_value(node).expect("serializes"), json);
        }
    }

    #[test]
    fn property_names_match_the_format() {
        for json in full_nodes() {
            let node = parse(json.clone()).expect("valid node");
            let mut names = node.property_names().to_vec();
            names.sort_unstable();
            let mut keys: Vec<&str> = json.as_object().expect("object").keys().map(String::as_str).collect();
            // Not in a full text, because it replaces some of the others.
            keys.extend((node.kind() == "text").then_some("style"));
            keys.sort_unstable();
            assert_eq!(names, keys);
        }
    }

    #[test]
    fn errors_name_the_property_and_what_is_allowed() {
        let cases = [
            (
                "frame",
                json!({ "w": "big" }),
                vec![r#"w: "big" is not a size; use a number from 0, a token such as $width, "hug" or "fill""#],
            ),
            (
                "frame",
                json!({ "shadows": [{ "color": "#000000" }, { "y": "4", "color": "#000000" }] }),
                vec!["shadows[1].y", "number"],
            ),
            (
                "frame",
                json!({ "shadows": [{ "color": "#000000", "blurr": 2 }] }),
                vec!["blurr", "blur"],
            ),
            ("text", json!({ "lineheight": 1.2 }), vec!["lineheight", "lineHeight"]),
            (
                "rect",
                json!({}),
                vec!["rect", "use frame, group, shape, line, text or vector"],
            ),
            ("shape", json!({ "kind": "circle" }), vec!["kind", "circle", "ellipse"]),
            (
                "shape",
                json!({ "h": "hug" }),
                vec![r#"h: there is nothing in it to hug; use a number from 0, a token such as $width or "fill""#],
            ),
            ("line", json!({ "w": "hug" }), vec!["w", "nothing in it to hug"]),
            ("shape", json!({ "w": -1 }), vec!["w", "number from 0"]),
            ("shape", json!({ "children": [] }), vec!["children", "radius"]),
            ("line", json!({ "h": 2 }), vec!["`h`", "strokeWidth"]),
            ("line", json!({ "end": "dot" }), vec!["end", "dot", "arrow"]),
            ("frame", json!({ "fill": "red" }), vec!["fill", "#RRGGBB"]),
            ("frame", json!({ "opacity": 1.5 }), vec!["opacity", "0 to 1"]),
            ("text", json!({ "weight": 950 }), vec!["weight", "100 to 900"]),
            ("text", json!({ "weight": 400.5 }), vec!["weight", "100 to 900"]),
            ("text", json!({ "lineHeight": 0 }), vec!["lineHeight", "above 0"]),
            (
                "text",
                json!({ "letterSpacing": 3 }),
                vec!["letterSpacing", "-0.5 to 2"],
            ),
            ("text", json!({ "italic": "yes" }), vec!["italic", "true or false"]),
            ("shape", json!({ "free": 1 }), vec!["free", "true or false"]),
            (
                "shape",
                json!({ "intended": ["overlaps"] }),
                vec!["intended[0]", "overlaps", "`overlap`"],
            ),
            ("shape", json!({ "intended": "overlap" }), vec!["intended", "a list"]),
            ("text", json!({ "font": "Inter; color: red" }), vec!["font"]),
            ("frame", json!({ "fill": null }), vec!["fill", "null is not a color"]),
            (
                "vector",
                json!({ "stroke": null }),
                vec!["stroke", "null is not a color"],
            ),
            ("frame", json!({ "gap": -1 }), vec!["gap", "from 0"]),
            ("frame", json!({ "name": "" }), vec!["name", "empty"]),
            ("frame", json!({ "id": "a b" }), vec!["id", "letters, digits"]),
            ("frame", json!({ "align": "middle" }), vec!["align", "middle", "center"]),
            (
                "vector",
                json!({ "viewBox": [0, 0, 0, 24] }),
                vec!["viewBox", "above 0"],
            ),
            (
                "frame",
                json!({ "picture": { "file": "a.jpg", "front": "M0 0h1v1z" } }),
                vec!["picture.front", "path and viewBox"],
            ),
            (
                "frame",
                json!({ "picture": { "file": "a.jpg", "front": { "path": "h1v1z", "viewBox": [0, 0, 1, 1] } } }),
                vec!["picture.front", "path", "starts with M"],
            ),
            (
                "frame",
                json!({ "picture": { "file": "a.jpg", "front": null } }),
                vec!["picture.front", "leave it out"],
            ),
        ];
        for (kind, props, wanted) in cases {
            let error = parse(with(kind, props.clone())).expect_err(&format!("{kind} {props} is invalid"));
            for text in wanted {
                assert!(
                    error.contains(text),
                    "{kind} {props}: {error:?} should mention {text:?}"
                );
            }
        }
    }

    #[test]
    fn a_huge_wrong_value_gets_a_short_error() {
        let huge = "é".repeat(100_000);
        for (kind, property) in [
            ("frame", "fill"),
            ("frame", "w"),
            ("frame", "gap"),
            ("frame", "id"),
            ("text", "font"),
        ] {
            let mut props = json!({});
            props[property] = json!(huge);
            let error = parse(with(kind, props)).expect_err("invalid");
            assert!(
                error.chars().count() < 250,
                "{property}: {} characters",
                error.chars().count()
            );
        }
    }

    /// serde also reads structs from lists and words from objects. Both would hide a mistake.
    #[test]
    fn objects_and_words_cannot_be_written_another_way() {
        let error = parse(with("frame", json!({ "shadows": [[0, 4, 16, 0, "#00000033"]] }))).expect_err("a list");
        assert!(
            error.contains("shadows[0]") && error.contains("named properties"),
            "{error}"
        );
        let words = [
            ("frame", "layout", "row"),
            ("frame", "align", "end"),
            ("frame", "justify", "end"),
            ("text", "textAlign", "right"),
            ("text", "direction", "upright"),
            ("vector", "fillRule", "evenodd"),
            ("vector", "strokeCap", "round"),
            ("shape", "kind", "ellipse"),
            ("line", "end", "arrow"),
        ];
        for (kind, property, word) in words {
            let mut props = json!({});
            props[property] = json!({ word: null });
            let error = parse(with(kind, props)).expect_err(property);
            assert!(error.contains(property), "{error}");
        }
    }

    #[test]
    fn at_most_eight_shadows() {
        let shadows = |n: usize| with("frame", json!({ "shadows": vec![json!({ "color": "#000000" }); n] }));
        assert!(parse(shadows(8)).is_ok());
        assert!(parse(shadows(9)).expect_err("too many").contains("at most 8"));
    }

    #[test]
    fn a_node_without_a_type_says_which_exist() {
        assert!(
            parse(json!({ "id": "n", "name": "N" }))
                .expect_err("no type")
                .contains("frame, group, shape, line, text or vector")
        );
    }
}
