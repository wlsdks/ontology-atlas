//! What Codex's own server prints while it is asked (`codex app-server`), as its source reads at
//! `rust-v0.180.0`: a line of JSON for each answer, in no fixed order, and lines nobody asked for between them.

use serde_json::{Value, json};

/// What it is started with to be asked.
pub const ASKED_BY: &str = "app-server";
/// The number of the greeting; an ask takes any other.
const GREETING: u64 = 1;
/// More than any answer is long.
const LONGEST_ANSWER: usize = 4 * 1024 * 1024;

/// The greeting it wants first, and then `asks`.
pub(super) fn greeted(asks: &[Value]) -> Vec<u8> {
    let client = json!({ "name": "ontology-atlas", "version": env!("CARGO_PKG_VERSION") });
    let greeting = [
        json!({ "id": GREETING, "method": "initialize", "params": { "clientInfo": client } }),
        json!({ "method": "initialized" }),
    ];
    let lines = greeting.iter().chain(asks).map(|line| format!("{line}\n"));
    lines.collect::<String>().into_bytes()
}

#[derive(Default)]
pub(super) struct ToldLines {
    /// The one that has not ended yet.
    line: Vec<u8>,
    read: usize,
}

impl ToldLines {
    /// Gives the number and the whole of each answer that ended in `printed`. Whether more may be read.
    pub(super) fn take(&mut self, printed: &[u8], mut hears: impl FnMut(u64, Value)) -> bool {
        self.read += printed.len();
        for part in printed.split_inclusive(|byte| *byte == b'\n') {
            self.line.extend_from_slice(part);
            if !part.ends_with(b"\n") {
                continue;
            }
            let line = std::mem::take(&mut self.line);
            let answer = serde_json::from_slice::<Value>(&line).ok();
            let number = |answer: &Value| answer.get("id").and_then(Value::as_u64);
            if let Some((number, answer)) = answer.and_then(|it| Some((number(&it)?, it))) {
                hears(number, answer);
            }
        }
        self.read < LONGEST_ANSWER
    }
}
