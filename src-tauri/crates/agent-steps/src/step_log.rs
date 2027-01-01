//! The steps of one repository on the disk: a line each, and the copies they name. Of two lines with one id
//! the later holds.
#![expect(
    clippy::disallowed_methods,
    reason = "the folder of the copies is Atlas's own"
)]

use std::collections::{HashMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};

use agent_undo::{ContentStore, UndoError};
use confined_files::{Durable, OwnLog, OwnLogRefused, epoch_milliseconds, write_file_durably};
use serde::{Deserialize, Serialize};

use crate::files::{FileKind, Stands};
use crate::homes::Homes;
use crate::step::{FileCopy, Step};

pub const KEEP_FOR_DAYS: i64 = 14;
/// Bytes of copies in one repository. The oldest steps go first.
pub const MOST_KEPT: u64 = 1 << 30;
const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// What nothing names any more may lie there up to this, as taking it out writes the rest anew.
const LEFT_LYING: u64 = 64 * 1024 * 1024;
/// Where a line of a newer Atlas keeps the log from getting smaller, it is tried no more often.
const TRIED_EVERY: Duration = Duration::from_mins(10);
const FORMAT: u32 = 1;
pub(crate) const STEPS: &str = "steps.jsonl";
const COPIES: &str = "copies";
/// Says where the repository lies, for the day it lies there no more, and which stashes and branches it had.
const LIES_AT: &str = "repository.json";
pub(crate) const MERGES: &str = "merges";

/// How much is kept of one repository, and for how long.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    pub days: i64,
    pub bytes: u64,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            days: KEEP_FOR_DAYS,
            bytes: MOST_KEPT,
        }
    }
}

impl Limits {
    fn since(self) -> i64 {
        now_ms() - self.days * DAY_MS
    }

    fn left_lying(self) -> u64 {
        LEFT_LYING.min(self.bytes / 8)
    }
}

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
    epoch_milliseconds(SystemTime::now())
}

pub(crate) struct StepLog {
    folder: PathBuf,
    limits: Limits,
    /// `None` where it could not be opened again.
    log: Option<OwnLog>,
    pub(crate) copies: ContentStore,
    /// The oldest first.
    pub(crate) steps: Vec<Step>,
    /// As of the last look at any of its worktrees.
    pub(crate) homes: Option<Homes>,
    /// Where the repository lies. `None` where a newer Atlas says it, or nobody was told.
    shared: Option<PathBuf>,
    has_newer: bool,
    tried_at: Instant,
    /// By worktree, the copies that a step may name once a call there ends. No sweep takes them.
    awaited: HashMap<PathBuf, HashSet<String>>,
}

impl StepLog {
    pub(crate) fn open(folder: &Path, limits: Limits) -> Result<Self, OwnLogRefused> {
        Self::open_awaiting(folder, limits, HashMap::new())
    }

    fn open_awaiting(
        folder: &Path,
        limits: Limits,
        awaited: HashMap<PathBuf, HashSet<String>>,
    ) -> Result<Self, OwnLogRefused> {
        let copies = ContentStore::open(folder.join(COPIES));
        let mut steps = Vec::new();
        let mut has_newer = false;
        let since = limits.since();
        let log = OwnLog::lock_and_open(&folder.join(STEPS), &folder.join("steps.lock"), |held| {
            let lines: Vec<&[u8]> = held
                .split(|byte| *byte == b'\n')
                .filter(|line| !line.is_empty())
                .collect();
            let mut kept = Vec::new();
            let mut named = HashSet::new();
            let mut ids = HashSet::new();
            let mut bytes = 0;
            // The newest first, as those stay.
            for line in lines.iter().rev() {
                match read(line) {
                    Read::Newer => {
                        has_newer = true;
                        kept.push((None, *line));
                    }
                    Read::Damaged => {}
                    Read::Step(step) => {
                        if !ids.insert(step.id) {
                            // It stands where it was first written.
                            to_the_end(&mut kept, |(id, _)| *id == Some(step.id));
                            to_the_end(&mut steps, |one: &Step| one.id == step.id);
                            continue;
                        }
                        if step.is_nothing() {
                            continue;
                        }
                        for hash in step.hashes() {
                            if !named.contains(hash) {
                                named.insert(hash.to_owned());
                                bytes += copies.length_of(hash).unwrap_or(0);
                            }
                        }
                        if step.ended_at < since || bytes > limits.bytes {
                            continue;
                        }
                        kept.push((Some(step.id), *line));
                        steps.push(*step);
                    }
                }
            }
            steps.reverse();
            kept.reverse();
            let is_whole =
                kept.len() == lines.len() && held.last().is_none_or(|last| *last == b'\n');
            (!is_whole).then(|| {
                let lines = kept.iter().flat_map(|(_, line)| line.iter().chain(b"\n"));
                lines.copied().collect()
            })
        })?;
        let opened = Self {
            folder: folder.to_path_buf(),
            limits,
            log: Some(log),
            copies,
            steps,
            homes: None,
            shared: None,
            has_newer,
            tried_at: Instant::now(),
            awaited,
        };
        if !has_newer {
            opened.sweep();
        }
        Ok(opened)
    }

    /// Lets go what is past its days, and of what is past the size the oldest.
    pub(crate) fn keep_within(&mut self) {
        let since = self.limits.since();
        let is_past = self.steps.first().is_some_and(|step| step.ended_at < since);
        let most = self.limits.bytes + self.limits.left_lying();
        if !is_past && (self.copies.size() <= most || !self.holds_more_than_steps(most)) {
            return;
        }
        if !is_past && self.tried_at.elapsed() < TRIED_EVERY && self.has_newer {
            return;
        }
        self.open_again();
    }

    /// Whether the copies take more than `most` beside those that are awaited and in no step. No call
    /// ends any more in a worktree that is gone.
    fn holds_more_than_steps(&mut self, most: u64) -> bool {
        self.awaited.retain(|top, _| top.exists());
        let named: HashSet<&str> = self.steps.iter().flat_map(Step::hashes).collect();
        let awaited: HashSet<&str> = self.awaited_hashes().collect();
        let only_awaited = awaited.difference(&named);
        self.copies.size() > most + self.length_of_all(only_awaited)
    }

    fn awaited_hashes(&self) -> impl Iterator<Item = &str> {
        self.awaited.values().flatten().map(String::as_str)
    }

    fn length_of_all<'h>(&self, hashes: impl Iterator<Item = &'h &'h str>) -> u64 {
        hashes.filter_map(|hash| self.copies.length_of(hash)).sum()
    }

    fn open_again(&mut self) {
        // Its lock is free for the next one.
        self.log = None;
        let awaited = self.awaited.clone();
        if let Ok(opened) = Self::open_awaiting(&self.folder, self.limits, awaited) {
            *self = Self {
                homes: self.homes.take(),
                shared: self.shared.take(),
                ..opened
            };
        }
        self.tried_at = Instant::now();
    }

    /// Remembers where the repository lies, by the Git folder that its worktrees share. What a newer Atlas
    /// wrote of it stays.
    pub(crate) fn lies_at(&mut self, shared: &Path) {
        let known = place_in(&self.folder.join(LIES_AT));
        if known.as_ref().is_some_and(|known| known.format > FORMAT) {
            return;
        }
        self.shared = Some(shared.to_path_buf());
        // The same folder may be said in other letters.
        let is_said = known.as_ref().is_some_and(|known| known.shared == shared);
        self.homes = known.and_then(|known| known.homes);
        if !is_said {
            self.writes_place();
        }
    }

    /// `before` was settled by a look that saw `now`. What another worktree saw in the meantime stays.
    pub(crate) fn remembers(&mut self, before: &Homes, now: &Homes) {
        let mut homes = self.homes.clone().unwrap_or_default();
        let went = |stash: &String| before.stashes.contains(stash) && !now.stashes.contains(stash);
        homes.stashes.retain(|stash| !went(stash));
        homes.stashes.extend(now.stashes.iter().cloned());
        let went =
            |name: &String| before.branches.contains_key(name) && !now.branches.contains_key(name);
        homes.branches.retain(|name, _| !went(name));
        homes.branches.extend(now.branches.clone());
        if self.homes.as_ref() != Some(&homes) {
            self.homes = Some(homes);
            self.writes_place();
        }
    }

    fn writes_place(&self) {
        let Some(shared) = self.shared.clone() else {
            return;
        };
        let place = Place {
            format: FORMAT,
            shared,
            homes: self.homes.clone(),
        };
        let file = self.folder.join(LIES_AT);
        let is_written =
            serde_json::to_vec(&place).is_ok_and(|line| write_file_durably(&file, &line).is_ok());
        if !is_written {
            // An old list would hide what came since. Without one every step is in doubt at the next start.
            let _ = fs::remove_file(file);
        }
    }

    /// Nothing is kept in it, not even of a newer Atlas.
    pub(crate) fn is_empty(&self) -> bool {
        self.steps.is_empty() && !self.has_newer
    }

    /// Of the worktree `top`, in place of what it awaited before.
    pub(crate) fn awaits(&mut self, top: &Path, copies: HashSet<String>) {
        if copies.is_empty() {
            self.awaited.remove(top);
        } else {
            self.awaited.insert(top.to_path_buf(), copies);
        }
    }

    /// Beside what `top` awaits already.
    pub(crate) fn awaits_also(&mut self, top: &Path, copies: impl Iterator<Item = String>) {
        let awaited = self.awaited.entry(top.to_path_buf()).or_default();
        awaited.extend(copies);
    }

    fn sweep(&self) {
        let named: HashSet<&str> = self
            .steps
            .iter()
            .flat_map(Step::hashes)
            .chain(self.awaited_hashes())
            .collect();
        let used = self.length_of_all(named.iter());
        if self.copies.size() > used + self.limits.left_lying() {
            // What stays costs room alone.
            let _ = self.copies.sweep(&named);
        }
    }

    /// The copies are on the disk before the line that names them. One with an id that is known takes the
    /// place of the earlier, also in the order.
    pub(crate) fn add(&mut self, step: Step, durable: Durable) -> io::Result<()> {
        if self.log.is_none() {
            self.open_again();
        }
        self.copies.flush()?;
        let line = NewLine {
            format: FORMAT,
            step: &step,
        };
        let log = self.log.as_mut().ok_or(io::ErrorKind::NotFound)?;
        log.append(&serde_json::to_vec(&line)?, durable)?;
        let known = self.steps.iter().position(|one| one.id == step.id);
        match known.and_then(|at| self.steps.get_mut(at)) {
            Some(known) => *known = step,
            None => self.steps.push(step),
        }
        self.steps.retain(|one| !one.is_nothing());
        self.keep_within();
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

fn to_the_end<T>(of: &mut Vec<T>, is_it: impl Fn(&T) -> bool) {
    if let Some(at) = of.iter().position(is_it) {
        let one = of.remove(at);
        of.push(one);
    }
}

/// Where a repository lies, by the Git folder that its worktrees share.
#[derive(Debug, Deserialize, Serialize)]
struct Place {
    format: u32,
    /// Empty where a newer Atlas says it in another way.
    #[serde(default)]
    shared: PathBuf,
    #[serde(default)]
    homes: Option<Homes>,
}

fn place_in(file: &Path) -> Option<Place> {
    serde_json::from_slice(&fs::read(file).ok()?).ok()
}

/// Where the repository of the steps in `folder` lies or lay.
pub(crate) fn lay_at(folder: &Path) -> Option<PathBuf> {
    let place = place_in(&folder.join(LIES_AT))?;
    (place.format == FORMAT).then_some(place.shared)
}
