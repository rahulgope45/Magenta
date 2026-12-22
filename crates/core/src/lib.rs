//! The Magenta document: its format, the operations that change it, and undo.
//!
//! Pure on purpose. Nothing here opens files, talks to a network or draws.

mod node;
mod value;

pub use node::{Align, FillRule, FrameNode, Justify, Layout, Node, Shadow, TextAlign, TextNode, VectorNode};
pub use value::{Color, Id, Measure, Number, Size, SizeWord, TokenName, TokenValue};
