//! `acts.log`: a line on the disk before each change, and one after it with how it ended. A line
//! without an ending means one thing: Atlas has no record of how it ended. Where the disk was full, an
//! act that `REMOVES_REMADE` output has one line instead, written after its change, and none if that
//! failed too. A line says of its target only what the act put in its `Record`: numbers, short names
//! and the last part of a path.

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
const NAME_CHARACTERS: usize = 120;

/// What the log says of a target. An act puts no text of a person or an agent in it: nothing here can
/// tell that from a name. A key said again is numbered, as `branch-2`.
#[derive(Debug, Default, PartialEq, Eq, Serialize)]
pub struct Record(serde_json::Map<String, Value>);

impl Record {
    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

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

/// The proof that the line of a change is on the disk. Only [`ActLog::will`] makes one.
pub struct LineStands(());

/// The proof that the line of a change found no room on the disk, so it follows the change.
pub struct LineFollows(());

impl LineFollows {
    pub(crate) fn for_want_of_space(refused: &io::Error) -> Option<Self> {
        (refused.kind() == io::ErrorKind::StorageFull).then_some(Self(()))
    }
}

/// `id`, `n`, `will` and `became` mean the same in every later format, and `will` stands on the first
/// line of a change alone, `became` on its last. A line written afterwards is both.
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
    Will {
        act: &'static str,
        will: &'a Record,
    },
    Became {
        became: &'a str,
        #[serde(skip_serializing_if = "Record::is_empty")]
        after: &'a Record,
    },
    Afterwards {
        act: &'static str,
        will: &'a Record,
        became: &'a str,
        #[serde(skip_serializing_if = "Record::is_empty")]
        after: &'a Record,
        written: &'static str,
    },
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
    ) -> io::Result<LineStands> {
        self.add(change, Says::Will { act, will }, Durable::Yes)?;
        Ok(LineStands(()))
    }

    /// The one line of a change that was made, or refused, before it. Flushed: nothing else tells of it.
    pub(crate) fn afterwards(
        &mut self,
        change: Change,
        act: &'static str,
        will: &Record,
        became: &str,
        after: &Record,
    ) -> io::Result<()> {
        let says = Says::Afterwards {
            act,
            will,
            became,
            after,
            written: "afterwards",
        };
        self.add(change, says, Durable::Yes)
    }

    /// Not flushed: a power cut that takes it leaves the line without an ending, which is true.
    pub(crate) fn became(
        &mut self,
        change: Change,
        became: &str,
        after: &Record,
    ) -> io::Result<()> {
        self.add(change, Says::Became { became, after }, Durable::No)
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
