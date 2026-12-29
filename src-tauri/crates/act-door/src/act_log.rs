//! `acts.log`: a line on the disk before each change, and one after it with how it ended. A line
//! without an ending means one thing: Atlas has no record of how it ended. An act that may be made without
//! its line, as `Performs` declares, has one line instead, written after its change, and none if that
//! failed too. What an act finds out in between, and a later start must know, has a line of its own
//! between the two. A line says of its target only what the act put in its `Record`: numbers, short names,
//! the last part of a path, and a mark of its repository that nobody can read back.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

use confined_files::{
    Durable, OwnLog, OwnLogRefused, epoch_milliseconds, repository_folder, sha256_hex,
    without_invisible_characters,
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
/// How one ended whose act could not tell whether it was made.
pub(crate) const UNKNOWN: &str = "unknown";
const NAME_CHARACTERS: usize = 120;
const REPOSITORY: &str = "repository";
const MARK_CHARACTERS: usize = 32;

type Words = serde_json::Map<String, Value>;

/// What the log says of a target. An act puts no text of a person or an agent in it: nothing here can
/// tell that from a name. A key said again is numbered, as `branch-2`.
#[derive(Debug, Default, PartialEq, Eq)]
pub struct Record {
    says: Words,
    repository: Option<PathBuf>,
}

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

    /// The repository of `folder`, which lies in any of its worktrees. The line holds a mark by which a
    /// later start knows it again, never its path.
    #[must_use]
    pub fn in_repository(mut self, folder: &Path) -> Self {
        self.repository = Some(repository_folder(folder));
        self
    }

    fn put(&mut self, key: &'static str, value: Value) {
        let mut free = key.to_string();
        for n in 2.. {
            if !self.says.contains_key(&free) {
                break;
            }
            free = format!("{key}-{n}");
        }
        self.says.insert(free, value);
    }

    /// As the line of `change` says it, with the mark in place of the repository.
    fn words_of(&self, change: Change) -> Words {
        let mut words = self.says.clone();
        if let Some(repository) = &self.repository {
            let mark = mark_of(&change.offer.to_string(), repository);
            words.insert(REPOSITORY.to_string(), mark.into());
        }
        words
    }
}

/// Mixed with the line's own random id, so that two lines of one repository share nothing, and one is
/// known only to who already has the path.
fn mark_of(id: &str, repository: &Path) -> String {
    let path = repository.as_os_str().as_encoded_bytes();
    let mut mark = sha256_hex(&[id.as_bytes(), b"\0", path].concat());
    mark.truncate(MARK_CHARACTERS);
    mark
}

/// Who began a change.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum BegunBy {
    /// A press. Its line says nothing of it, as every line did before there was a rule.
    Person,
    /// A rule the person set, with nobody there.
    Rule,
}

impl BegunBy {
    fn word(self) -> Option<&'static str> {
        match self {
            Self::Person => None,
            Self::Rule => Some("rule"),
        }
    }
}

/// One change of the log: the target `n` of an offer.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Change {
    pub offer: OfferId,
    pub n: usize,
    /// How many targets the offer has.
    pub of: usize,
    pub by: BegunBy,
}

/// The proof that the line of a change is on the disk. Only [`ActLog::will`] makes one.
pub struct LineStands(());

/// The proof that the line of a change could not be written before it, and that its act may be made all the
/// same: the line follows the change.
pub struct LineFollows(());

impl LineFollows {
    /// For an act that `NEEDS_NO_LOG`, whatever keeps its line from being written.
    pub(crate) const fn for_any_reason() -> Self {
        Self(())
    }

    pub(crate) fn for_want_of_space(refused: &io::Error) -> Option<Self> {
        (refused.kind() == io::ErrorKind::StorageFull).then_some(Self(()))
    }
}

/// `id`, `n`, `will` and `became` mean the same in every later format, and `will` stands on the first
/// line of a change alone, `became` on its last. A line written afterwards is both, and one with `also`
/// stands between them.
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
    Will {
        act: &'static str,
        #[serde(skip_serializing_if = "Option::is_none")]
        by: Option<&'static str>,
        of: usize,
        will: &'a Words,
    },
    Also {
        also: &'a Words,
    },
    Became {
        became: &'a str,
        #[serde(skip_serializing_if = "Words::is_empty")]
        after: &'a Words,
    },
    Afterwards {
        act: &'static str,
        #[serde(skip_serializing_if = "Option::is_none")]
        by: Option<&'static str>,
        of: usize,
        will: &'a Words,
        became: &'a str,
        #[serde(skip_serializing_if = "Words::is_empty")]
        after: &'a Words,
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
    /// With what the act found out on the way.
    pub will: Value,
    /// Its line is of a later format: this Atlas may not know all it says.
    pub is_of_a_newer_atlas: bool,
}

impl Unended {
    /// Whether the change was made in the repository of `folder`; `None` where its line does not say.
    pub fn is_in_repository_of(&self, folder: &Path) -> Option<bool> {
        let mark = self.will.get(REPOSITORY)?.as_str()?;
        Some(mark == mark_of(&self.id, &repository_folder(folder)))
    }
}

/// A change that was made, as its line tells it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Made {
    /// With `n`, which change it is, as [`Unended`] names one.
    pub id: String,
    pub n: u64,
    /// When its line was written, in milliseconds since 1970.
    pub at: i64,
    pub will: Value,
}

/// The changes of `act` in the repository of `folder` that `held`, the bytes of a log, says were made.
pub(crate) fn made_in(held: &[u8], act: &str, folder: &Path, most: usize) -> Vec<Made> {
    let repository = repository_folder(folder);
    HeldLines::of(held).made(act, &repository, most)
}

/// What an earlier Atlas left of a request it was pressed for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Receipt {
    /// Each target of its offer has its ending in the log.
    Ended,
    /// One of them was never begun, has no ending, or one that says nobody could tell.
    CannotTell,
}

pub(crate) struct ActLog {
    file: OwnLog,
    /// As the log stood when this Atlas took it.
    receipts: HashMap<OfferId, (String, Receipt)>,
    /// As the log stood when this Atlas took it.
    unended: Vec<Unended>,
}

impl ActLog {
    pub(crate) fn take(folder: &Path) -> Result<Self, OwnLogRefused> {
        let mut unended = Vec::new();
        let mut receipts = HashMap::new();
        let file = OwnLog::lock_and_open(&folder.join(LOG), &folder.join(LOCK), |held| {
            let lines = HeldLines::of(held);
            unended = lines.unended();
            receipts = lines.receipts();
            (held.len() > CUT_PAST_BYTES).then(|| lines.cut_to(KEPT_BYTES))
        })?;
        Ok(Self {
            file,
            receipts,
            unended,
        })
    }

    /// `None` for the id of another act too, as a live offer is not found under another's name.
    pub(crate) fn receipt(&self, act: &str, id: OfferId) -> Option<Receipt> {
        let (of_act, receipt) = self.receipts.get(&id)?;
        (of_act == act).then_some(*receipt)
    }

    pub(crate) fn unended(&self) -> &[Unended] {
        &self.unended
    }

    /// All it holds now.
    pub(crate) fn held(&mut self) -> io::Result<Vec<u8>> {
        self.file.read()
    }

    /// The line is on the disk when this returns.
    pub(crate) fn will(
        &mut self,
        change: Change,
        act: &'static str,
        will: &Record,
    ) -> io::Result<LineStands> {
        let will = &will.words_of(change);
        let (by, of) = (change.by.word(), change.of);
        self.add_to(change, Says::Will { act, by, of, will }, Durable::Yes)?;
        Ok(LineStands(()))
    }

    /// What `change` found out on the way. It is on the disk when this returns.
    pub(crate) fn also(&mut self, change: Change, found: &Record) -> io::Result<()> {
        let also = &found.words_of(change);
        self.add_to(change, Says::Also { also }, Durable::Yes)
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
            by: change.by.word(),
            of: change.of,
            will: &will.words_of(change),
            became,
            after: &after.words_of(change),
            written: "afterwards",
        };
        self.add_to(change, says, Durable::Yes)
    }

    /// Not flushed: a power cut that takes it leaves the line without an ending, which is true.
    pub(crate) fn became(
        &mut self,
        change: Change,
        became: &str,
        after: &Record,
    ) -> io::Result<()> {
        let after = &after.words_of(change);
        self.add_to(change, Says::Became { became, after }, Durable::No)
    }

    /// Ends a line an earlier Atlas left, once a person has seen it. Nothing without such a line.
    pub(crate) fn seen(&mut self, id: &str, n: u64) -> io::Result<()> {
        let is_it = |line: &Unended| line.id == id && line.n == n;
        if self.unended.iter().any(is_it) {
            let says = Says::Became {
                became: SEEN,
                after: &Words::default(),
            };
            self.add(id, n, says, Durable::No)?;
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
