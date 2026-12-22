//! What the trail holds between two answers: every hand's steps as the last read published them,
//! each with the serial it last changed at.

#[cfg(test)]
mod tests;

use std::cmp::Reverse;
use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use super::{
    HandKey, OpenedFile, StepFile, StepTrailHand, StepTrailRead, TrailLine, TrailStep, WINDOW_MS,
};
use crate::work_status::agent_sessions::plain_text::PlainText;
use crate::work_status::command_line::NamedFile;
use crate::work_status::tracked_files::TrackedFiles;

/// Hands dropped, remembered for a page that still draws them; a page older than the oldest
/// forgotten one is answered whole.
const GONE_KEPT: usize = 256;

/// One step as its session file told it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct KnownStep {
    pub(crate) tool: PlainText,
    pub(crate) line: TrailLine,
    pub(crate) started_at_ms: i64,
    pub(crate) ended_at_ms: Option<i64>,
    pub(crate) failed: bool,
    /// What it opens unless it fails; which of them Git tracks is asked when it is answered.
    pub(crate) named: Vec<NamedFile>,
}

impl KnownStep {
    /// The tracked files it certainly opened: none before it ended well.
    fn files(&self, tracked: &TrackedFiles) -> Vec<StepFile> {
        if self.failed || self.ended_at_ms.is_none() {
            return vec![];
        }
        self.named
            .iter()
            .filter_map(|named| {
                let found = tracked.resolve(&named.path)?;
                Some(StepFile {
                    worktree_id: found.worktree_id,
                    path: found.path,
                    act: named.act,
                })
            })
            .collect()
    }
}

/// What one read of the session files knows of a hand.
#[derive(Debug)]
pub(crate) struct KnownHand {
    pub(crate) hand: HandKey,
    /// Whose numbers `steps` have: a process that starts another conversation has another.
    pub(crate) trail: u64,
    /// 0: its file was read from its first record.
    pub(crate) known_since_ms: i64,
    /// The lowest number still held, or the next one when none is.
    pub(crate) first_seq: i64,
    pub(crate) steps: BTreeMap<i64, Arc<KnownStep>>,
}

pub(crate) struct Held {
    /// Rises with every change and never falls, so no answer of before a `clear` is taken for one
    /// of now.
    serial: u64,
    repository: Option<Repository>,
}

struct Repository {
    root: PathBuf,
    /// An answer older than this serial misses dropped hands, or is of another repository.
    whole_before: u64,
    hands: Vec<Hand>,
    /// Newest last, one a hand, with the serial it was dropped at.
    gone: Vec<(HandKey, u64)>,
}

struct Hand {
    known: KnownHand,
    /// When each step last changed, and its files as last answered.
    answered: BTreeMap<i64, Answered>,
    known_since_changed: u64,
    standing: Standing,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Standing {
    /// Among the sessions and running subagents of the last read.
    AtWork,
    /// No longer among them: its ended steps stay on the page until they are 15 minutes old.
    Ended,
    /// Another conversation took its place on the page; its steps still light the files they opened.
    Replaced,
}

struct Answered {
    changed: u64,
    files: Vec<StepFile>,
}

impl Held {
    pub(crate) const fn new() -> Self {
        Self {
            serial: 0,
            repository: None,
        }
    }

    pub(super) fn clear(&mut self) {
        self.repository = None;
    }

    /// Takes a read's hands in place of the last one's. O(steps × log steps).
    pub(crate) fn publish(&mut self, root: &Path, hands: Vec<KnownHand>, now_ms: i64) {
        let serial = self.serial + 1;
        let repository = match self.repository.take() {
            Some(repository) if repository.root == root => repository,
            _ => {
                self.serial = serial;
                Repository {
                    root: root.to_path_buf(),
                    whole_before: serial,
                    hands: vec![],
                    gone: vec![],
                }
            }
        };
        if self
            .repository
            .insert(repository)
            .publish(hands, serial, now_ms)
        {
            self.serial = serial;
        }
    }

    /// `None` when nothing is held of `root`. O(steps).
    pub(crate) fn read(
        &mut self,
        root: &Path,
        tracked: &TrackedFiles,
        since: Option<u64>,
    ) -> Option<StepTrailRead> {
        let repository = self
            .repository
            .as_mut()
            .filter(|repository| repository.root == root)?;
        if repository.find_files(tracked, self.serial + 1) {
            self.serial += 1;
        }
        let since = since
            .filter(|since| (repository.whole_before..=self.serial).contains(since))
            .unwrap_or_default();
        let whole = since == 0;
        Some(StepTrailRead {
            serial: self.serial,
            whole,
            hands: repository
                .hands
                .iter()
                .filter(|hand| hand.standing != Standing::Replaced)
                .filter_map(|hand| hand.answer(since))
                .collect(),
            gone: repository
                .gone
                .iter()
                .filter(|(_, left_at)| !whole && *left_at > since)
                .map(|(hand, _)| *hand)
                .collect(),
        })
    }

    /// Every tracked file a step of the last 15 minutes opened, newest first. O(files × log files).
    pub(super) fn opened(
        &self,
        root: &Path,
        tracked: &TrackedFiles,
        now_ms: i64,
    ) -> Vec<OpenedFile> {
        let repository = self
            .repository
            .iter()
            .filter(|repository| repository.root == root);
        let mut opened: Vec<OpenedFile> = repository
            .flat_map(|repository| &repository.hands)
            .flat_map(|hand| {
                hand.known
                    .steps
                    .values()
                    .map(move |step| (hand.known.hand, step))
            })
            .filter_map(|(hand, step)| {
                let at_ms = step
                    .ended_at_ms
                    .filter(|at_ms| *at_ms >= now_ms - WINDOW_MS)?;
                Some((hand, at_ms, step.files(tracked)))
            })
            .flat_map(|(hand, at_ms, files)| {
                files.into_iter().map(move |file| OpenedFile {
                    worktree_id: file.worktree_id,
                    path: file.path,
                    pid: hand.pid,
                    subagent: hand.subagent,
                    act: file.act,
                    at_ms,
                })
            })
            .collect();
        opened.sort_by_key(|file| Reverse(file.at_ms));
        opened
    }
}

impl Repository {
    /// Whether anything a page draws changed.
    fn publish(&mut self, hands: Vec<KnownHand>, serial: u64, now_ms: i64) -> bool {
        let mut before: Vec<Hand> = std::mem::take(&mut self.hands);
        let mut changed = false;
        for known in hands {
            // One of another trail stays behind and leaves below.
            let at = before
                .iter()
                .position(|hand| hand.known.hand == known.hand && hand.known.trail == known.trail);
            let held = at.map(|at| before.swap_remove(at));
            let kept = held.filter(|held| {
                let kept = held.standing == Standing::AtWork && !held.lost_a_running_step(&known);
                if held.standing != Standing::Replaced && !kept {
                    // The page takes it as gone and new again, since nothing else drops a step
                    // between others.
                    remember_gone(&mut self.gone, known.hand, serial);
                }
                kept
            });
            changed |= kept.is_none();
            let mut hand = kept.unwrap_or_else(|| Hand::new(&known, serial));
            changed |= hand.take(known, serial);
            self.hands.push(hand);
        }
        let at_work: HashSet<HandKey> = self.hands.iter().map(|hand| hand.known.hand).collect();
        for mut hand in before {
            if hand.leave(at_work.contains(&hand.known.hand), serial, now_ms) {
                remember_gone(&mut self.gone, hand.known.hand, serial);
                changed = true;
            }
            if !hand.known.steps.is_empty() {
                self.hands.push(hand);
            }
        }
        if let Some(over) = self.gone.len().checked_sub(GONE_KEPT + 1) {
            for (_, left_at) in self.gone.drain(..=over) {
                self.whole_before = self.whole_before.max(left_at);
            }
        }
        changed
    }

    /// Asks again which named files are tracked: the list may have come, or moved, since the last
    /// answer. Whether any step's files changed.
    fn find_files(&mut self, tracked: &TrackedFiles, serial: u64) -> bool {
        let mut changed = false;
        for hand in self
            .hands
            .iter_mut()
            .filter(|hand| hand.standing != Standing::Replaced)
        {
            for (seq, step) in &hand.known.steps {
                if step.named.is_empty() {
                    continue;
                }
                let files = step.files(tracked);
                if let Some(answered) = hand.answered.get_mut(seq)
                    && answered.files != files
                {
                    *answered = Answered {
                        changed: serial,
                        files,
                    };
                    changed = true;
                }
            }
        }
        changed
    }
}

fn remember_gone(gone: &mut Vec<(HandKey, u64)>, hand: HandKey, serial: u64) {
    gone.retain(|(earlier, _)| *earlier != hand);
    gone.push((hand, serial));
}

impl Hand {
    fn new(known: &KnownHand, serial: u64) -> Self {
        Self {
            known: KnownHand {
                hand: known.hand,
                trail: known.trail,
                known_since_ms: 0,
                first_seq: 0,
                steps: BTreeMap::new(),
            },
            answered: BTreeMap::new(),
            known_since_changed: serial,
            standing: Standing::AtWork,
        }
    }

    /// Whether a step held as running is held no more, though older ones are: its end may have
    /// gone unread.
    fn lost_a_running_step(&self, now: &KnownHand) -> bool {
        self.known
            .steps
            .range(now.first_seq..)
            .any(|(seq, step)| step.ended_at_ms.is_none() && !now.steps.contains_key(seq))
    }

    /// Takes a hand that is no longer at work, letting go of its steps past 15 minutes and of one
    /// whose end can no longer be read. Whether the page must drop what it holds of the hand and
    /// take anew what is left.
    fn leave(&mut self, is_replaced: bool, serial: u64, now_ms: i64) -> bool {
        let was_on_page = self.standing != Standing::Replaced;
        let was_running = self
            .known
            .steps
            .values()
            .any(|step| step.ended_at_ms.is_none());
        self.known
            .steps
            .retain(|_, step| step.ended_at_ms.is_some_and(|ms| ms >= now_ms - WINDOW_MS));
        self.standing = if is_replaced || !was_on_page {
            Standing::Replaced
        } else {
            Standing::Ended
        };
        let drops = was_on_page && (is_replaced || was_running || self.known.steps.is_empty());
        if drops {
            self.known_since_changed = serial;
            for answered in self.answered.values_mut() {
                answered.changed = serial;
            }
        }
        drops
    }

    /// Whether a page must hear of it; steps that only aged out it drops itself.
    fn take(&mut self, now: KnownHand, serial: u64) -> bool {
        let mut changed = false;
        if self.known.known_since_ms != now.known_since_ms {
            self.known_since_changed = serial;
            changed = true;
        }
        self.answered.retain(|seq, _| now.steps.contains_key(seq));
        for (seq, step) in &now.steps {
            let same = self
                .known
                .steps
                .get(seq)
                .is_some_and(|held| Arc::ptr_eq(held, step));
            if !same {
                let answered = Answered {
                    changed: serial,
                    files: vec![],
                };
                self.answered.insert(*seq, answered);
                changed = true;
            }
        }
        self.known = now;
        changed
    }

    /// What changed after `since`; `None` when nothing did.
    fn answer(&self, since: u64) -> Option<StepTrailHand> {
        let changed = |seq: &i64| {
            self.answered
                .get(seq)
                .filter(|answered| answered.changed > since)
        };
        let steps: Vec<TrailStep> = self
            .known
            .steps
            .iter()
            .filter_map(|(seq, step)| {
                Some(TrailStep {
                    seq: *seq,
                    tool: step.tool.clone(),
                    line: step.line.clone(),
                    started_at_ms: step.started_at_ms,
                    ended_at_ms: step.ended_at_ms,
                    failed: step.failed,
                    files: changed(seq)?.files.clone(),
                })
            })
            .collect();
        (!steps.is_empty() || self.known_since_changed > since).then_some(StepTrailHand {
            hand: self.known.hand,
            known_since_ms: self.known.known_since_ms,
            first_seq: self.known.first_seq,
            steps,
        })
    }
}
