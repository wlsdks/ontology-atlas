use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde_json::Value;

use super::{FORMAT, Made, REPOSITORY, Receipt, SEEN, UNKNOWN, Unended, mark_of};
use crate::door::OfferId;

/// `Performs::word` of an act that has one word alone.
const DONE: &str = "done";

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
        let mut unended: Vec<Unended> = lines.filter_map(HeldLine::as_unended).collect();
        for line in &self.0 {
            let Some((also, (id, n))) = line.found().zip(line.change()) else {
                continue;
            };
            let of_it = unended.iter_mut().find(|one| one.id == id && one.n == n);
            if let Some(will) = of_it.and_then(|one| one.will.as_object_mut()) {
                let also = also.iter().map(|(key, value)| (key.clone(), value.clone()));
                will.extend(also);
            }
        }
        unended
    }

    /// The newest first.
    pub(super) fn made(&self, act: &str, repository: &Path, most: usize) -> Vec<Made> {
        let is_done =
            |line: &&HeldLine<'_>| line.says("became").and_then(Value::as_str) == Some(DONE);
        let done: HashSet<Change<'_>> = (self.0.iter().filter(is_done))
            .filter_map(HeldLine::change)
            .collect();
        let made = self.0.iter().rev().filter_map(|line| {
            let is_of_the_act = line.says("act").and_then(Value::as_str) == Some(act);
            let change = line
                .change()
                .filter(|change| is_of_the_act && done.contains(change))?;
            let told = line.as_unended()?;
            let mark = told.will.get(REPOSITORY)?.as_str()?;
            (mark == mark_of(change.0, repository)).then_some(Made {
                id: told.id,
                n: told.n,
                at: told.at,
                will: told.will,
            })
        });
        made.take(most).collect()
    }

    pub(super) fn receipts(&self) -> HashMap<OfferId, (String, Receipt)> {
        let ended_somehow = |line: &&HeldLine<'_>| {
            let ending = line.says("became").and_then(Value::as_str);
            ending.is_some_and(|ending| ![SEEN, UNKNOWN].contains(&ending))
        };
        let mut told: HashMap<&str, HashSet<u64>> = HashMap::new();
        for (id, n) in self
            .0
            .iter()
            .filter(ended_somehow)
            .filter_map(HeldLine::change)
        {
            told.entry(id).or_default().insert(n);
        }
        let mut receipts = HashMap::new();
        for line in self.0.iter().filter(|line| line.says("will").is_some()) {
            let Some((id, _)) = line.change() else {
                continue;
            };
            let act = line.says("act").and_then(Value::as_str);
            let Some((parsed, act)) = OfferId::parse(id).zip(act) else {
                continue;
            };
            // A line from before the log said how many there were tells of no whole request.
            let of = line.says("of").and_then(Value::as_u64);
            let told = told.get(id).map(|told| told.len() as u64);
            let receipt = if of.is_some() && of == told {
                Receipt::Ended
            } else {
                Receipt::CannotTell
            };
            receipts.insert(parsed, (act.to_string(), receipt));
        }
        receipts
    }

    /// The newest lines that fit in `bytes`, and before them each older one that has no ending or that a
    /// newer Atlas wrote. O(lines).
    pub(super) fn cut_to(&self, bytes: usize) -> Vec<u8> {
        let ended = self.ended();
        let mut left = bytes;
        let mut kept = Vec::with_capacity(self.0.len());
        for line in self.0.iter().rev() {
            let fits = takes(&mut left, line.text.len() + 1);
            let is_needed = line.is_unended(&ended) || line.tells_of_an_unended(&ended);
            if fits || is_needed || line.is_of_a_newer_atlas() {
                kept.push(line.text);
            }
        }
        kept.reverse();
        let mut text = kept.join(&b'\n');
        text.push(b'\n');
        text
    }

    fn ended(&self) -> HashSet<Change<'_>> {
        let lines = self.0.iter().filter(|line| line.says("became").is_some());
        lines.filter_map(HeldLine::change).collect()
    }
}

/// Whether `size` still fits. Once something did not, nothing older does.
fn takes(left: &mut usize, size: usize) -> bool {
    let fits = left.checked_sub(size);
    *left = fits.unwrap_or(0);
    fits.is_some()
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

    fn found(&self) -> Option<&serde_json::Map<String, Value>> {
        self.says("also")?.as_object()
    }

    fn tells_of_an_unended(&self, ended: &HashSet<Change<'_>>) -> bool {
        self.found().is_some() && self.change().is_some_and(|change| !ended.contains(&change))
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
