//! The steps of one repository on the disk: a line each, and the copies they name.

use std::collections::HashSet;
use std::io;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use agent_undo::{ContentStore, UndoError};
use confined_files::{Durable, OwnLog, OwnLogRefused};
use serde::{Deserialize, Serialize};

use crate::files::{FileKind, Stands};
use crate::step::{FileCopy, Step};

pub const KEEP_FOR_DAYS: i64 = 14;
/// Bytes of copies in one repository. The oldest steps go first.
pub const MOST_KEPT: u64 = 1 << 30;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// What nothing names any more may lie there up to this, as taking it out writes the rest anew.
const LEFT_LYING: u64 = 64 * 1024 * 1024;
const FORMAT: u32 = 1;
pub(crate) const STEPS: &str = "steps.jsonl";
const COPIES: &str = "copies";
pub(crate) const MERGES: &str = "merges";

#[derive(Serialize)]
struct NewLine<'a> {
    format: u32,
    step: &'a Step,
}

#[derive(Deserialize)]
struct OldLine {
    step: Step,
}

#[derive(Deserialize)]
struct FormatOf {
    format: u32,
}

enum Read {
    Step(Box<Step>),
    /// Of a newer Atlas. It stays, and so does every copy.
    Newer,
    /// It was cut short, or is none of ours.
    Damaged,
}

fn read(line: &[u8]) -> Read {
    match serde_json::from_slice::<FormatOf>(line) {
        Ok(of) if of.format > FORMAT => Read::Newer,
        Ok(_) => serde_json::from_slice::<OldLine>(line)
            .map_or(Read::Damaged, |line| Read::Step(Box::new(line.step))),
        Err(_) => Read::Damaged,
    }
}

pub(crate) fn now_ms() -> i64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |since| {
        i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
    })
}

pub(crate) struct StepLog {
    log: OwnLog,
    pub(crate) copies: ContentStore,
    /// The oldest first.
    pub(crate) steps: Vec<Step>,
    has_newer: bool,
}

impl StepLog {
    pub(crate) fn open(folder: &Path) -> Result<Self, OwnLogRefused> {
        let copies = ContentStore::open(folder.join(COPIES));
        let mut steps = Vec::new();
        let mut has_newer = false;
        let since = now_ms() - KEEP_FOR_DAYS * DAY_MS;
        let log = OwnLog::lock_and_open(&folder.join(STEPS), &folder.join("steps.lock"), |held| {
            let lines: Vec<&[u8]> = held
                .split(|byte| *byte == b'\n')
                .filter(|line| !line.is_empty())
                .collect();
            let mut kept = Vec::new();
            let mut named = HashSet::new();
            let mut bytes = 0;
            // The newest first, as those stay.
            for line in lines.iter().rev() {
                match read(line) {
                    Read::Newer => {
                        has_newer = true;
                        kept.push(*line);
                    }
                    Read::Damaged => {}
                    Read::Step(step) => {
                        for hash in step.hashes() {
                            if !named.contains(hash) {
                                named.insert(hash.to_owned());
                                bytes += copies.length_of(hash).unwrap_or(0);
                            }
                        }
                        if step.ended_at < since || bytes > MOST_KEPT {
                            continue;
                        }
                        steps.push(*step);
                        kept.push(*line);
                    }
                }
            }
            steps.reverse();
            kept.reverse();
            let is_whole =
                kept.len() == lines.len() && held.last().is_none_or(|last| *last == b'\n');
            (!is_whole).then(|| {
                let lines = kept.iter().flat_map(|line| line.iter().chain(b"\n"));
                lines.copied().collect()
            })
        })?;
        let opened = Self {
            log,
            copies,
            steps,
            has_newer,
        };
        if !has_newer {
            opened.sweep();
        }
        Ok(opened)
    }

    /// Nothing is kept in it, not even of a newer Atlas.
    pub(crate) fn is_empty(&self) -> bool {
        self.steps.is_empty() && !self.has_newer
    }

    fn sweep(&self) {
        let named: HashSet<&str> = self.steps.iter().flat_map(Step::hashes).collect();
        let used: u64 = named
            .iter()
            .filter_map(|hash| self.copies.length_of(hash))
            .sum();
        if self.copies.size() > used + LEFT_LYING {
            // What stays costs room alone.
            let _ = self.copies.sweep(&named);
        }
    }

    /// The copies are on the disk before the line that names them.
    pub(crate) fn add(&mut self, step: Step) -> io::Result<()> {
        self.copies.flush()?;
        let line = NewLine {
            format: FORMAT,
            step: &step,
        };
        self.log.append(&serde_json::to_vec(&line)?, Durable::No)?;
        self.steps.push(step);
        Ok(())
    }

    /// What a copy holds. Of a file that was not copied that alone.
    pub(crate) fn held(&self, copy: Option<&FileCopy>) -> Result<Stands, UndoError> {
        let Some(FileCopy { kind, hash }) = copy else {
            return Ok(Stands::NoFile);
        };
        let kind: FileKind = *kind;
        let Some(hash) = hash else {
            return Ok(Stands::NotRead { kind });
        };
        match self.copies.get(hash) {
            Ok(bytes) => Ok(Stands::File { kind, bytes }),
            Err(UndoError::CopyDamaged) => Ok(Stands::NotRead { kind }),
            Err(error) => Err(error),
        }
    }
}
