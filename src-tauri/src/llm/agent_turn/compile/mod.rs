//! The Library's local-model Compile turn: the model reads sources and wiki pages through three
//! tools and proposes pages; nothing here writes one. The WebView names the folder, the sources
//! and the pages it lists, and gets back progress and the proposals its card shows. Every body is
//! composed here and leaves through `outbound.rs`, after its audit line, like the panel's turn.
//! Held to the TypeScript turn it replaced by `goldens/typescript/compile-*.json`.

pub(crate) mod command;
mod folder;
mod model_text;
mod proposal;
pub(crate) mod protocol;
mod related_pages;
mod review;
mod source_text;
mod tools;
mod turn;
mod wiki_reader;

#[cfg(test)]
mod bindings_tests;
#[cfg(test)]
mod evaluation_tests;
#[cfg(test)]
mod golden_tests;
#[cfg(test)]
mod stream_tests;
#[cfg(test)]
mod turn_tests;

use super::ordered_json::Json;
use super::provider::{Adapter, TurnAssembly};

/// Pages one turn may propose, and sources its prompt names: each needs a read, a proposal and
/// room for a correction inside the round cap.
pub(crate) const COMPILE_PAGES_PER_TURN: usize = 3;
/// Round trips one turn may make before it is asked to wrap up.
pub(crate) const COMPILE_ROUND_CAP: u32 = 10;

/// A whole count as JSON writes it.
fn count(value: usize) -> Json {
    Json::Number(value.to_string())
}

/// `value.toLocaleString('en-US')` of a whole number: `8,000`.
fn grouped(value: usize) -> String {
    let digits = value.to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (index, digit) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index).is_multiple_of(3) {
            out.push(',');
        }
        out.push(digit);
    }
    out
}

/// The OpenAI body with no reasoning before a tool call: on a local runner the first call took
/// 59.7 s at `low` and 0.6 s at `none` (gemma4:12b). It is not the panel's local adapter, whose
/// required first tool Compile does not have.
fn build_body(turn: &TurnAssembly<'_>) -> String {
    let mut body = Adapter::Openai.build_body(turn);
    // The body is one JSON object, so it ends in its closing brace.
    body.pop();
    body.push_str(",\"reasoning_effort\":\"none\"}");
    body
}
