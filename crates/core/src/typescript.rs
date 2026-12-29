//! How small values look in the generated TypeScript types: as plain numbers and strings.
//! Only built for tests; `cargo test` writes the types to `src/web/generated`.

use crate::{Color, HexColor, Id, Measure, Number, Padding, Size, StyleName, TokenName, TokenValue, Version};
use ts_rs::{Config, TS};

macro_rules! written_as {
    ($($type:ty => $typescript:literal),* $(,)?) => { $(
        impl TS for $type {
            type WithoutGenerics = Self;
            type OptionInnerType = Self;
            fn name(_: &Config) -> String { $typescript.to_owned() }
            fn inline(cfg: &Config) -> String { Self::name(cfg) }
        }
    )* };
}

written_as! {
    Number => "number",
    Id => "string",
    TokenName => "string",
    StyleName => "string",
    HexColor => "string",
    Color => "string",
    Measure => "number | string",
    Padding => "number | string | [number | string, number | string] | { top?: number | string, right?: number | string, bottom?: number | string, left?: number | string }",
    Size => "number | \"hug\" | \"fill\" | `$${string}`",
    TokenValue => "number | string",
    Version => "15",
}
