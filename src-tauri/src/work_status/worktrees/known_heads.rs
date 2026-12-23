//! What Git said of each head, kept from one read to the next. A commit never changes, so only a
//! head that moved, or every head once the base moved, is asked about again.

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use atlas_contract::{Budget, Halt};

use crate::work_status::git_read::git_read;

const AUTHOR_MAX_CHARS: usize = 200;
/// How many `git` processes ask about heads at once on a busy Mac.
pub(super) const WORKERS: usize = 6;
/// What one question may take of the budget all of them share, so one that hangs leaves its worker
/// to the rest. A head that needed more goes last at the next ask, and may take all that is left.
const QUESTION_LIMIT: Duration = Duration::from_secs(5);

static LAST_READ: Mutex<Option<Arc<KnownHeads>>> = Mutex::new(None);

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct LastCommit {
    pub(super) at: i64,
    pub(super) author: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub(super) struct KnownHeads {
    /// The base `ahead` counts from.
    base_head: Option<String>,
    ahead: HashMap<String, u32>,
    last_commits: HashMap<String, LastCommit>,
    /// Heads Git was late for, asked about after the others.
    late: HashSet<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Question {
    LastCommit,
    /// Commits beyond the base.
    Ahead,
}

/// What a listing wants to know of the heads it lists.
pub(super) struct Wanted<'a> {
    pub(super) heads: HashSet<&'a str>,
    /// Those of `heads` that are counted against the base; the base branch itself is not.
    pub(super) counted: HashSet<&'a str>,
    pub(super) base_head: Option<&'a str>,
}

impl KnownHeads {
    pub(super) fn ahead(&self, head: &str) -> Option<u32> {
        self.ahead.get(head).copied()
    }

    pub(super) fn last_commit(&self, head: &str) -> Option<&LastCommit> {
        self.last_commits.get(head)
    }

    /// This with Git's answers to what it does not hold of the wanted heads, and nothing of any
    /// other head, so the memory never outgrows one listing; and whether every question was asked
    /// and answered in time. Each head's last commit comes before any count, and a head Git was
    /// late for comes last, so heads that hang do not keep the others waiting twice.
    pub(super) fn brought_up_to_date(
        &self,
        root: &Path,
        wanted: &Wanted<'_>,
        budget: &Budget,
    ) -> (Self, bool) {
        let known = self.of(wanted);
        let mut questions: Vec<(Question, &str)> = Vec::new();
        questions.extend(
            wanted
                .heads
                .iter()
                .filter(|head| known.last_commit(head).is_none())
                .map(|head| (Question::LastCommit, *head)),
        );
        questions.extend(
            wanted
                .counted
                .iter()
                .filter(|head| wanted.base_head.is_some() && known.ahead(head).is_none())
                .map(|head| (Question::Ahead, *head)),
        );
        questions.sort_by_key(|(_, head)| known.late.contains(*head));
        let asking = Asking {
            root,
            base_head: wanted.base_head,
            budget: *budget,
            late_before: known.late.clone(),
            known: Mutex::new(Self {
                late: HashSet::new(),
                ..known
            }),
        };
        let was_asked_all = asking.all(&questions);
        let known = asking
            .known
            .into_inner()
            .unwrap_or_else(PoisonError::into_inner);
        let is_whole = was_asked_all && known.late.is_empty();
        (known, is_whole)
    }

    /// Counts hold for one base. With none named, as when Git was late to name it, those of the
    /// last one wait for it.
    fn of(&self, wanted: &Wanted<'_>) -> Self {
        let counts_hold =
            wanted.base_head.is_none() || self.base_head.as_deref() == wanted.base_head;
        let is_wanted = |head: &String| wanted.heads.contains(head.as_str());
        let mut known = self.clone();
        known.ahead.retain(|head, _| counts_hold && is_wanted(head));
        known.last_commits.retain(|head, _| is_wanted(head));
        if let Some(base_head) = wanted.base_head {
            known.base_head = Some(base_head.to_string());
        }
        known
    }
}

/// One round of questions, its answers gathered as they come.
struct Asking<'a> {
    root: &'a Path,
    base_head: Option<&'a str>,
    budget: Budget,
    known: Mutex<KnownHeads>,
    /// Heads Git was late for the time before.
    late_before: HashSet<String>,
}

impl Asking<'_> {
    /// Asks in order, `WORKERS` at a time; whether the budget reached them all.
    fn all(&self, questions: &[(Question, &str)]) -> bool {
        let waiting = Mutex::new(questions.iter());
        let next = || {
            let mut waiting = waiting.lock().unwrap_or_else(PoisonError::into_inner);
            // Left in the queue once the time is up.
            self.budget.left().ok().and_then(|_| waiting.next())
        };
        std::thread::scope(|scope| {
            for _ in 0..questions.len().min(WORKERS) {
                scope.spawn(|| {
                    while let Some((question, head)) = next() {
                        self.one(*question, head);
                    }
                });
            }
        });
        let mut waiting = waiting.into_inner().unwrap_or_else(PoisonError::into_inner);
        waiting.next().is_none()
    }

    fn known(&self) -> MutexGuard<'_, KnownHeads> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn turn_of(&self, head: &str) -> Budget {
        if self.late_before.contains(head) {
            self.budget
        } else {
            self.budget.up_to(QUESTION_LIMIT)
        }
    }

    fn one(&self, question: Question, head: &str) {
        // A commit that does not open cannot be counted from either.
        if self.known().late.contains(head) {
            return;
        }
        let read = |args: &[&str]| git_read(self.root, args, &self.turn_of(head));
        let answer = match question {
            Question::LastCommit => read(&[
                "log",
                "-1",
                "--no-show-signature",
                "--format=%ct%x00%an",
                head,
                "--",
            ]),
            Question::Ahead => {
                let range = format!("{}..{head}", self.base_head.unwrap_or_default());
                read(&["rev-list", "--count", &range])
            }
        };
        let mut known = self.known();
        match (question, answer) {
            (_, Err(Halt::Late)) => {
                known.late.insert(head.to_string());
            }
            (_, Err(Halt::Refused(_))) => {}
            (Question::LastCommit, Ok(text)) => {
                let last = last_commit_of(&text);
                known
                    .last_commits
                    .extend(last.map(|last| (head.to_string(), last)));
            }
            (Question::Ahead, Ok(count)) => {
                let ahead = count.trim().parse().ok();
                known
                    .ahead
                    .extend(ahead.map(|ahead| (head.to_string(), ahead)));
            }
        }
    }
}

fn last_commit_of(text: &str) -> Option<LastCommit> {
    let (time, author) = text
        .trim_end()
        .split_once('\0')
        .unwrap_or_else(|| (text.trim_end(), ""));
    Some(LastCommit {
        at: time.parse().ok()?,
        author: Some(author.chars().take(AUTHOR_MAX_CHARS).collect())
            .filter(|author: &String| !author.is_empty()),
    })
}

pub(super) fn from_last_read() -> Arc<KnownHeads> {
    LAST_READ
        .lock()
        .ok()
        .and_then(|held| held.clone())
        .unwrap_or_default()
}

pub(super) fn keep(known: KnownHeads) {
    if let Ok(mut held) = LAST_READ.lock() {
        *held = Some(Arc::new(known));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_head_git_was_late_for_gets_more_time_than_a_first_ask() {
        let asking = Asking {
            root: Path::new(""),
            base_head: None,
            budget: Budget::of(3 * QUESTION_LIMIT),
            known: Mutex::default(),
            late_before: HashSet::from(["slow".to_string()]),
        };
        let time_of = |head| asking.turn_of(head).left().expect("time is left");
        assert!(time_of("new") <= QUESTION_LIMIT);
        assert!(time_of("slow") > 2 * QUESTION_LIMIT);
    }
}
