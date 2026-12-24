use std::collections::HashSet;

use serde_json::Value;

use super::{FORMAT, Unended};

type Change<'a> = (&'a str, u64);

struct HeldLine<'a> {
    text: &'a [u8],
    /// `None` for a torn line.
    said: Option<Value>,
}

/// The lines a log holds, from its oldest.
pub(super) struct HeldLines<'a>(Vec<HeldLine<'a>>);

impl<'a> HeldLines<'a> {
    pub(super) fn of(held: &'a [u8]) -> Self {
        let lines = held.split(|byte| *byte == b'\n');
        Self(
            lines
                .filter(|text| !text.is_empty())
                .map(|text| HeldLine {
                    text,
                    said: serde_json::from_slice(text).ok(),
                })
                .collect(),
        )
    }

    pub(super) fn unended(&self) -> Vec<Unended> {
        let ended = self.ended();
        let lines = self.0.iter().filter(|line| line.is_unended(&ended));
        lines.filter_map(HeldLine::as_unended).collect()
    }

    /// The newest lines that fit in `bytes`, and before them each older one that has no ending or that
    /// a newer Atlas wrote. O(lines).
    pub(super) fn cut_to(&self, bytes: usize) -> Vec<u8> {
        let ended = self.ended();
        let mut size = 0;
        let newest = self.0.iter().rev().take_while(|line| {
            size += line.text.len() + 1;
            size <= bytes
        });
        let from = self.0.len() - newest.count();
        let mut kept = Vec::with_capacity(bytes);
        for (at, line) in self.0.iter().enumerate() {
            if at >= from || line.is_unended(&ended) || line.is_of_a_newer_atlas() {
                kept.extend_from_slice(line.text);
                kept.push(b'\n');
            }
        }
        kept
    }

    fn ended(&self) -> HashSet<Change<'_>> {
        let lines = self.0.iter().filter(|line| line.says("became").is_some());
        lines.filter_map(HeldLine::change).collect()
    }
}

/// Read word by word, so that a newer format which changes any other member still says these.
impl HeldLine<'_> {
    fn says(&self, word: &str) -> Option<&Value> {
        self.said.as_ref()?.get(word)
    }

    fn change(&self) -> Option<Change<'_>> {
        Some((self.says("id")?.as_str()?, self.says("n")?.as_u64()?))
    }

    fn is_unended(&self, ended: &HashSet<Change<'_>>) -> bool {
        self.says("will").is_some() && self.change().is_some_and(|change| !ended.contains(&change))
    }

    fn is_of_a_newer_atlas(&self) -> bool {
        self.says("v")
            .and_then(Value::as_u64)
            .is_some_and(|format| format > FORMAT)
    }

    fn as_unended(&self) -> Option<Unended> {
        let (id, n) = self.change()?;
        Some(Unended {
            id: id.to_string(),
            n,
            act: self
                .says("act")
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_string(),
            at: self.says("at").and_then(Value::as_i64).unwrap_or_default(),
            will: self.says("will")?.clone(),
            is_of_a_newer_atlas: self.is_of_a_newer_atlas(),
        })
    }
}
