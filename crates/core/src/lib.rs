//! The Magenta document: its format, the operations that change it, and undo.
//!
//! Pure on purpose. Nothing here opens files, talks to a network or draws.

mod accent;
mod check;
mod clip;
mod contrast;
mod doc;
mod drawing;
mod error;
mod fill;
mod history;
mod json;
mod nested;
mod node;
mod op;
mod outline;
mod padding;
mod page;
mod picture;
mod places;
mod schema;
#[cfg(test)]
mod typescript;
mod value;

pub use check::{Check, Finding, Findings};
pub use clip::{Clip, Shape};
pub use doc::{Doc, Version};
pub use drawing::{Area, Beyond, Crop, Drawing, Drawn, Letters, Written};
pub use error::EditError;
pub use fill::{Fill, Gradient, Linear, Radial, Stop};
pub use history::History;
pub use json::parse_json;
pub use nested::{count_ops, name_layers, new_layers};
pub use node::{
    Align, Blend, Direction, FillRule, FrameNode, GroupNode, Justify, Layout, LineEnd, LineNode, Node, Shadow,
    ShapeKind, ShapeNode, TextAlign, TextNode, TextStyle, VectorNode,
};
pub use op::{Create, Delete, Move, Op, SetPage, SetTextStyle, SetToken, Update, apply_ops, parse_ops};
pub use outline::{Outline, Part};
pub use padding::Padding;
pub use page::Page;
pub use picture::{Picture, is_picture_name};
pub use places::Places;
pub use schema::OPS_SCHEMA;
pub use value::{Color, HexColor, Id, Measure, Number, Size, SizeWord, StyleName, TokenName, TokenValue};
