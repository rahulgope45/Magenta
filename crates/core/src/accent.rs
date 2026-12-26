//! Words in a text that look different from the rest.

use crate::{
    json::Object,
    node::{own_font, own_italic, own_weight, present},
    value::Color,
};
use serde::{Deserialize, Deserializer, Serialize, de::Error};
use serde_json::Value;
use std::ops::Range;

const MAX_ACCENTS: usize = 50;

/// Named by its words and not by its position, because agents count letters badly, and the words stay right when the
/// text around them changes. What is left out is as in the rest of the text.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Accent {
    /// As they are in the text. A single letter will do.
    #[serde(deserialize_with = "words")]
    pub(crate) words: String,
    /// Which one, when the words are in the text more than once.
    #[serde(default = "first", deserialize_with = "nth")]
    pub(crate) nth: u32,
    #[serde(default, deserialize_with = "own_font", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) font: Option<String>,
    #[serde(default, deserialize_with = "own_weight", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) weight: Option<u16>,
    #[serde(default, deserialize_with = "own_italic", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) italic: Option<bool>,
    #[serde(default, deserialize_with = "present", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) color: Option<Color>,
}

impl Accent {
    /// Where its words are in the text, in bytes.
    pub(crate) fn place(&self, text: &str) -> Option<Range<usize>> {
        let nth = usize::try_from(self.nth).ok()?.checked_sub(1)?;
        let start = places(text, &self.words).nth(nth)?;
        Some(start..start + self.words.len())
    }

    /// Its contrast, or the contrast it needs, is not that of the rest.
    pub(crate) fn can_be_harder_to_read(&self) -> bool {
        self.color.is_some() || self.weight.is_some()
    }

    fn changes_something(&self) -> bool {
        self.font.is_some() || self.weight.is_some() || self.italic.is_some() || self.color.is_some()
    }
}

/// Every place where the words start. One can begin inside another, so that every letter of a text can be named.
fn places(text: &str, words: &str) -> impl Iterator<Item = usize> {
    let starts = text.char_indices().map(|(start, _)| start);
    starts.filter(move |start| text[*start..].starts_with(words))
}

fn overlap(a: &Range<usize>, b: &Range<usize>) -> bool {
    a.start < b.end && b.start < a.end
}

/// Refuses accents that say nothing, or that a text cannot have.
pub(crate) fn check(accents: &[Accent], text: &str) -> Result<(), String> {
    let mut taken: Vec<Range<usize>> = Vec::with_capacity(accents.len());
    for (index, accent) in accents.iter().enumerate() {
        let words = &accent.words;
        if !accent.changes_something() {
            return Err(format!(
                "accents[{index}]: give \"{words}\" a font, weight, italic or color"
            ));
        }
        let Some(place) = accent.place(text) else {
            return Err(match places(text, words).count() {
                0 => format!("accents[{index}]: \"{words}\" is not in the text; write it exactly as it is there"),
                count => format!(
                    "accents[{index}]: \"{words}\" is in the text {count} times, so nth cannot be {}",
                    accent.nth
                ),
            });
        };
        if taken.iter().any(|other| overlap(other, &place)) {
            return Err(format!(
                "accents[{index}]: \"{words}\" overlaps another accent; give each word only one"
            ));
        }
        taken.push(place);
    }
    Ok(())
}

/// The accents that stay when the text changes, on the words they were on. Those whose words are gone go away.
pub(crate) fn kept(accents: &[Accent], old: &str, new: &str) -> Vec<Accent> {
    let same = |(a, b): &(char, char)| a == b;
    let from: usize = (old.chars().zip(new.chars()).take_while(same))
        .map(|(letter, _)| letter.len_utf8())
        .sum();
    let back = old[from..].chars().rev().zip(new[from..].chars().rev());
    let rest: usize = back.take_while(same).map(|(letter, _)| letter.len_utf8()).sum();
    // What was between these two is what changed.
    let until = old.len() - rest;
    let moved = |at: usize| at - until + new.len() - rest;
    let mut taken: Vec<Range<usize>> = Vec::with_capacity(accents.len());
    let stay = |accent: &Accent| {
        let place = accent.place(old)?;
        let start = if place.end <= from {
            place.start
        } else if place.start >= until {
            moved(place.start)
        } else {
            // It is still there if its words are, whatever changed on both sides of it.
            let low = place.start.min(from);
            let there: Vec<usize> = places(&new[low..moved(place.end.max(until))], &accent.words).collect();
            let before = places(&old[low..], &accent.words)
                .take_while(|at| low + at < place.start)
                .count();
            low + there.get(before).or(there.last())?
        };
        let place = start..start + accent.words.len();
        if taken.iter().any(|other| overlap(other, &place)) {
            return None;
        }
        taken.push(place);
        let nth = places(new, &accent.words).take_while(|at| *at <= start).count();
        Some(Accent {
            nth: u32::try_from(nth).ok()?,
            ..accent.clone()
        })
    };
    accents.iter().filter_map(stay).collect()
}

/// Whether anything of the text has both the color and the weight of the text itself.
pub(crate) fn leave_words(accents: &[Accent], text: &str) -> bool {
    let others = accents.iter().filter(|accent| accent.can_be_harder_to_read());
    let others: Vec<Range<usize>> = others.filter_map(|accent| accent.place(text)).collect();
    text.char_indices()
        .any(|(at, letter)| !letter.is_whitespace() && !others.iter().any(|place| place.contains(&at)))
}

/// With "\n" at the end of each line, as a field in the window has them.
pub(crate) fn with_line_ends(text: &str) -> String {
    text.replace("\r\n", "\n").replace('\r', "\n")
}

pub(crate) fn lines<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let text = String::deserialize(deserializer)?;
    Ok(if text.contains('\r') {
        with_line_ends(&text)
    } else {
        text
    })
}

fn first() -> u32 {
    1
}

fn words<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    let words = lines(deserializer)?;
    if words.is_empty() {
        Err(D::Error::custom(
            "this cannot be empty; use words or letters from the text",
        ))
    } else {
        Ok(words)
    }
}

fn nth<'de, D: Deserializer<'de>>(deserializer: D) -> Result<u32, D::Error> {
    let value = Value::deserialize(deserializer)?;
    let nth = value.as_u64().and_then(|nth| u32::try_from(nth).ok());
    nth.filter(|nth| *nth > 0).ok_or_else(|| {
        D::Error::custom(format!(
            "{} is not allowed; use a whole number from 1",
            crate::value::shown(&value)
        ))
    })
}

pub(crate) fn accents<'de, D: Deserializer<'de>>(deserializer: D) -> Result<Vec<Accent>, D::Error> {
    let accents = Vec::<Object<Accent>>::deserialize(deserializer)?;
    if accents.len() <= MAX_ACCENTS {
        Ok(accents.into_iter().map(|Object(accent)| accent).collect())
    } else {
        Err(D::Error::custom(format!(
            "a text can have at most {MAX_ACCENTS} accents; got {}",
            accents.len()
        )))
    }
}
