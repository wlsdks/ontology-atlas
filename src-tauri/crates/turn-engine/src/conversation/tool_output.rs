//! What a conversation keeps of a tool's answer.

use atlas_contract::{Count, wire};
use std::borrow::Cow;

use serde::Deserialize;
use serde_json::value::RawValue;

use crate::limits::KEPT_OUTPUT_LETTERS;
use agent_protocol::Json;

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum CallOutput {
    Whole {
        output: Json,
    },
    /// What is left of a large one: enough to say how much came back, and to tell two apart.
    Preview {
        /// Of its text, in UTF-16 units.
        letters: Count,
        hash: String,
        found: Option<Found>,
    },
}

/// How many the answer says it found.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum Found {
    Total { count: Count },
    Count { count: Count },
}

impl CallOutput {
    /// `None` for `null`, which states no answer.
    pub(super) fn keep(output: &Json) -> Option<Self> {
        let text = output.text();
        if text == "null" {
            return None;
        }
        // A letter of UTF-16 takes at least a byte here, so a short text needs no count.
        let letters = || text.encode_utf16().count();
        if text.len() <= KEPT_OUTPUT_LETTERS || letters() <= KEPT_OUTPUT_LETTERS {
            return Some(Self::Whole {
                output: output.clone(),
            });
        }
        Some(Self::Preview {
            letters: Count::of(letters() as u64),
            hash: hash(text),
            found: found(text),
        })
    }
}

/// The page's `stringHash`: two 32-bit lanes over UTF-16 units, base 36.
fn hash(text: &str) -> String {
    let (mut fnv, mut mix) = (0x811c_9dc5_u32, 0x9747_b28c_u32);
    for unit in text.encode_utf16().map(u32::from) {
        fnv = (fnv ^ unit).wrapping_mul(0x0100_0193);
        mix = (mix ^ unit).wrapping_mul(0x5bd1_e995);
        mix ^= mix >> 15;
    }
    format!("{}.{}", base_36(fnv), base_36(mix))
}

fn base_36(mut number: u32) -> String {
    let mut digits = Vec::new();
    loop {
        digits.extend(char::from_digit(number % 36, 36));
        number /= 36;
        if number == 0 {
            return digits.iter().rev().collect();
        }
    }
}

/// The count an answer states at its top, or in the JSON of its first text.
fn found(answer: &str) -> Option<Found> {
    #[derive(Deserialize)]
    struct Block<'a> {
        #[serde(borrow, rename = "type")]
        kind: Option<Cow<'a, str>>,
        #[serde(borrow)]
        text: Option<Cow<'a, str>>,
    }
    if answer.starts_with('{') {
        return stated(answer);
    }
    let blocks: Vec<&RawValue> = serde_json::from_str(answer).ok()?;
    let blocks = blocks.into_iter();
    let mut blocks = blocks.filter_map(|block| serde_json::from_str::<Block>(block.get()).ok());
    let block = blocks.find(|block| block.kind.as_deref() == Some("text") && block.text.is_some());
    stated(&block?.text?)
}

fn stated(result: &str) -> Option<Found> {
    #[derive(Deserialize)]
    struct Counts<'a> {
        #[serde(borrow)]
        total: Option<&'a RawValue>,
        #[serde(borrow)]
        count: Option<&'a RawValue>,
    }
    let counts: Counts = serde_json::from_str(result).ok()?;
    let whole = |number: Option<&RawValue>| number?.get().parse().ok().map(Count::of);
    let total = whole(counts.total).map(|count| Found::Total { count });
    total.or_else(|| whole(counts.count).map(|count| Found::Count { count }))
}
