//! `acts.log`: a line on the disk before each change, and one after it with how it ended. A line
//! without an ending means one thing: Atlas has no record of how it ended. A line holds what the
//! act's `Record` says and no path, no text of a person and nothing an agent said.

use std::io;
use std::path::Path;
use std::time::SystemTime;

use confined_files::{Durable, OwnLog, OwnLogRefused, epoch_milliseconds};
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
const NAME_CHARACTERS: usize = 120;

/// What the log says of a target: named numbers and short names. Of a whole path it keeps the last
/// part, since a line never says where a person keeps anything.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Record(serde_json::Map<String, Value>);

impl Record {
    #[must_use]
    pub fn name(mut self, key: &'static str, name: &str) -> Self {
        let name = if Path::new(name).is_absolute() {
            name.trim_end_matches(['/', '\\'])
                .rsplit(['/', '\\'])
                .next()
                .unwrap_or_default()
        } else {
            name
        };
        let short: String = name
            .chars()
            .filter(|character| !character.is_control())
            .take(NAME_CHARACTERS)
            .collect();
        self.0.insert(key.to_string(), short.into());
        self
    }

    #[must_use]
    pub fn number(mut self, key: &'static str, number: u64) -> Self {
        self.0.insert(key.to_string(), number.into());
        self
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
    id: OfferId,
    n: usize,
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
    pub act: String,
    /// Milliseconds since 1970.
    pub at: i64,
    pub will: Value,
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
        self.add(change, Says::Will { act, will }, Durable::Yes)
    }

    /// Not flushed: a power cut that takes it leaves the line without an ending, which is true.
    pub(crate) fn became(&mut self, change: Change, became: &str) -> io::Result<()> {
        self.add(change, Says::Became { became }, Durable::No)
    }

    fn add(&mut self, change: Change, says: Says<'_>, durable: Durable) -> io::Result<()> {
        let line = serde_json::to_vec(&Line {
            v: FORMAT,
            at: epoch_milliseconds(SystemTime::now()),
            id: change.offer,
            n: change.n,
            says,
        })?;
        self.file.append(&line, durable)
    }
}
