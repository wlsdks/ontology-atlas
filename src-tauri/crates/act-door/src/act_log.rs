//! `acts.log`: a line on the disk before each change, and one after it with how it ended. A line
//! without an ending means one thing: Atlas has no record of how it ended. A line says of its target
//! only what the act put in its `Record`: numbers, short names and the last part of a path.

use std::io;
use std::path::Path;
use std::time::SystemTime;

use confined_files::{
    Durable, OwnLog, OwnLogRefused, epoch_milliseconds, without_invisible_characters,
};
use serde::Serialize;
use serde_json::Value;

use crate::door::OfferId;
use held_lines::HeldLines;

mod held_lines;
#[cfg(test)]
mod tests;

const LOG: &str = "acts.log";
const LOCK: &str = "acts.lock";
const FORMAT: u64 = 1;
/// A start that finds more cuts the log to its newest `KEPT_BYTES`.
const CUT_PAST_BYTES: usize = 1024 * 1024;
const KEPT_BYTES: usize = 768 * 1024;
/// How a line ended that a person dismissed: nothing else is known of the change.
const SEEN: &str = "seen";
const NAME_CHARACTERS: usize = 120;

/// What the log says of a target. An act puts no text of a person or an agent in it: nothing here can
/// tell that from a name. A key said again is numbered, as `branch-2`.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Record(serde_json::Map<String, Value>);

impl Record {
    #[must_use]
    pub fn name(mut self, key: &'static str, name: &str) -> Self {
        let visible = without_invisible_characters(name);
        let short: String = visible.chars().take(NAME_CHARACTERS).collect();
        self.put(key, short.into());
        self
    }

    /// The last part of `path` alone, since a line never says where a person keeps anything.
    #[must_use]
    pub fn place(self, key: &'static str, path: &Path) -> Self {
        let last = path.file_name().unwrap_or_default();
        self.name(key, &last.to_string_lossy())
    }

    #[must_use]
    pub fn number(mut self, key: &'static str, number: u64) -> Self {
        self.put(key, number.into());
        self
    }

    fn put(&mut self, key: &'static str, value: Value) {
        let mut free = key.to_string();
        for n in 2.. {
            if !self.0.contains_key(&free) {
                break;
            }
            free = format!("{key}-{n}");
        }
        self.0.insert(free, value);
    }
}

/// One change of the log: the target `n` of an offer.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Change {
    pub offer: OfferId,
    pub n: usize,
}

/// `id`, `n`, `will` and `became` mean the same in every later format, and `will` stands on the first
/// line of a change alone, `became` on its last.
#[derive(Serialize)]
struct Line<'a> {
    v: u64,
    at: i64,
    id: &'a str,
    n: u64,
    #[serde(flatten)]
    says: Says<'a>,
}

#[derive(Serialize)]
#[serde(untagged)]
enum Says<'a> {
    Will { act: &'static str, will: &'a Record },
    Became { became: &'a str },
}

/// A line without an ending.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Unended {
    /// With `n`, which change it is: as the log spells the offer's id, and the target counted from 0.
    pub id: String,
    pub n: u64,
    pub act: String,
    /// Milliseconds since 1970.
    pub at: i64,
    pub will: Value,
    /// Its line is of a later format: this Atlas may not know all it says.
    pub is_of_a_newer_atlas: bool,
}

pub(crate) struct ActLog {
    file: OwnLog,
    /// As the log stood when this Atlas took it.
    unended: Vec<Unended>,
}

impl ActLog {
    pub(crate) fn take(folder: &Path) -> Result<Self, OwnLogRefused> {
        let mut unended = Vec::new();
        let file = OwnLog::lock_and_open(&folder.join(LOG), &folder.join(LOCK), |held| {
            let lines = HeldLines::of(held);
            unended = lines.unended();
            (held.len() > CUT_PAST_BYTES).then(|| lines.cut_to(KEPT_BYTES))
        })?;
        Ok(Self { file, unended })
    }

    pub(crate) fn unended(&self) -> &[Unended] {
        &self.unended
    }

    /// The line is on the disk when this returns.
    pub(crate) fn will(
        &mut self,
        change: Change,
        act: &'static str,
        will: &Record,
    ) -> io::Result<()> {
        self.add_to(change, Says::Will { act, will }, Durable::Yes)
    }

    /// Not flushed: a power cut that takes it leaves the line without an ending, which is true.
    pub(crate) fn became(&mut self, change: Change, became: &str) -> io::Result<()> {
        self.add_to(change, Says::Became { became }, Durable::No)
    }

    /// Ends a line an earlier Atlas left, once a person has seen it. Nothing without such a line.
    pub(crate) fn seen(&mut self, id: &str, n: u64) -> io::Result<()> {
        let is_it = |line: &Unended| line.id == id && line.n == n;
        if self.unended.iter().any(is_it) {
            self.add(id, n, Says::Became { became: SEEN }, Durable::No)?;
            self.unended.retain(|line| !is_it(line));
        }
        Ok(())
    }

    fn add_to(&mut self, change: Change, says: Says<'_>, durable: Durable) -> io::Result<()> {
        let n = u64::try_from(change.n).map_err(io::Error::other)?;
        self.add(&change.offer.to_string(), n, says, durable)
    }

    fn add(&mut self, id: &str, n: u64, says: Says<'_>, durable: Durable) -> io::Result<()> {
        let line = serde_json::to_vec(&Line {
            v: FORMAT,
            at: epoch_milliseconds(SystemTime::now()),
            id,
            n,
            says,
        })?;
        self.file.append(&line, durable)
    }
}
