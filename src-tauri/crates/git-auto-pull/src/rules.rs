//! When `main` may move, judged from what was read: no file, no Git and no clock of its own.

use atlas_contract::{Moment, wire};
use hardened_git::OperationInProgress;

/// How long the folder's `HEAD` rests before its files change under whoever works there.
const QUIET_SECONDS: i64 = 2 * 60;
/// How old a lock is before nobody can hold it any more. A commit with slow hooks holds it for minutes.
pub(crate) const LEFT_LOCK_SECONDS: i64 = 10 * 60;

/// What stands against a move, read while there is something to bring in. A fact that was not read holds
/// nothing back: the reader stops at the first that does.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct Facts {
    pub(crate) unfinished: Option<UnfinishedAct>,
    /// Commits of `main` that origin's lacks.
    pub(crate) unsent: u32,
    /// How many files `git status` names.
    pub(crate) files: u32,
    pub(crate) in_way: Option<InWay>,
    pub(crate) agent: Option<AgentThere>,
    /// When the folder's `HEAD` last moved, in seconds since 1970.
    pub(crate) moved_at: Option<i64>,
    pub(crate) lock: Option<GitLock>,
    /// The commits that come, or the repository's own settings, could have the move start a program.
    pub(crate) names_a_program: bool,
}

/// What a Claude Code session does in a folder that has one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AgentThere {
    Works,
    WaitsForAnswer,
}

/// A file by which Git keeps another Git out.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct GitLock {
    pub(crate) file: String,
    /// In seconds since 1970.
    pub(crate) made_at: i64,
}

impl GitLock {
    /// Its Git died: nobody will take it away but a person.
    pub(crate) fn was_left(&self, now: Moment) -> bool {
        seconds(now) - self.made_at >= LEFT_LOCK_SECONDS
    }
}

fn seconds(at: Moment) -> i64 {
    at.epoch_ms().div_euclid(1_000)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum InWay {
    File(String),
    NotForeseen,
}

/// An act of Git that waits for a person to finish or abort it.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum UnfinishedAct {
    Merge,
    CherryPick,
    Revert,
    Rebase,
    /// Mailed patches being applied (`git am`).
    Patches,
    Bisect,
}

impl From<OperationInProgress> for UnfinishedAct {
    fn from(act: OperationInProgress) -> Self {
        match act {
            OperationInProgress::Merge => Self::Merge,
            OperationInProgress::CherryPick => Self::CherryPick,
            OperationInProgress::Revert => Self::Revert,
            OperationInProgress::Rebase => Self::Rebase,
            OperationInProgress::Patches => Self::Patches,
            OperationInProgress::Bisect => Self::Bisect,
        }
    }
}

/// What a move waits for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum WaitsFor {
    Unfinished(UnfinishedAct),
    Unsent(u32),
    Files(u32),
    InWay(InWay),
    Agent(AgentThere),
    Quiet,
    /// Only a person ends these two.
    LeftLock(String),
    Settings,
}

/// The first rule that holds; `None` lets `main` move.
pub(crate) fn waits_for(facts: &Facts, now: Moment) -> Option<WaitsFor> {
    if let Some(act) = facts.unfinished {
        return Some(WaitsFor::Unfinished(act));
    }
    if facts.unsent > 0 {
        return Some(WaitsFor::Unsent(facts.unsent));
    }
    // Before the files: a stash and a commit fail at it too.
    if let Some(lock) = facts.lock.as_ref().filter(|lock| lock.was_left(now)) {
        return Some(WaitsFor::LeftLock(lock.file.clone()));
    }
    if facts.files > 0 {
        return Some(WaitsFor::Files(facts.files));
    }
    if let Some(in_way) = &facts.in_way {
        return Some(WaitsFor::InWay(in_way.clone()));
    }
    if let Some(agent) = facts.agent {
        return Some(WaitsFor::Agent(agent));
    }
    // A clock that was set back leaves a move in the future, which must not hold for ever.
    let moved_lately = facts.moved_at.is_some_and(|at| {
        let since = seconds(now) - at;
        since.abs() < QUIET_SECONDS
    });
    if moved_lately || facts.lock.is_some() {
        return Some(WaitsFor::Quiet);
    }
    facts.names_a_program.then_some(WaitsFor::Settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;

    fn now() -> Moment {
        Moment::at_epoch_ms(NOW * 1_000).unwrap()
    }

    fn locked(made_at: i64) -> GitLock {
        let file = "index.lock".into();
        GitLock { file, made_at }
    }

    /// All of them hold, and one after another they end.
    #[test]
    fn the_first_rule_that_holds_is_told() {
        let mut facts = Facts {
            unfinished: Some(UnfinishedAct::Rebase),
            unsent: 1,
            files: 3,
            in_way: Some(InWay::File(".env".into())),
            agent: Some(AgentThere::Works),
            moved_at: Some(NOW - 60),
            lock: Some(locked(NOW - LEFT_LOCK_SECONDS)),
            names_a_program: true,
        };
        let told = |facts: &Facts| waits_for(facts, now());
        assert_eq!(
            told(&facts),
            Some(WaitsFor::Unfinished(UnfinishedAct::Rebase))
        );
        facts.unfinished = None;
        assert_eq!(told(&facts), Some(WaitsFor::Unsent(1)));
        facts.unsent = 0;
        assert_eq!(told(&facts), Some(WaitsFor::LeftLock("index.lock".into())));
        facts.lock = Some(locked(NOW - LEFT_LOCK_SECONDS + 1));
        assert_eq!(told(&facts), Some(WaitsFor::Files(3)));
        facts.files = 0;
        let env = InWay::File(".env".into());
        assert_eq!(told(&facts), Some(WaitsFor::InWay(env)));
        facts.in_way = None;
        assert_eq!(told(&facts), Some(WaitsFor::Agent(AgentThere::Works)));
        facts.agent = None;
        assert_eq!(told(&facts), Some(WaitsFor::Quiet));
        facts.moved_at = None;
        assert_eq!(told(&facts), Some(WaitsFor::Quiet), "the lock alone");
        facts.lock = None;
        assert_eq!(told(&facts), Some(WaitsFor::Settings));
        facts.names_a_program = false;
        assert_eq!(told(&facts), None);
    }

    #[test]
    fn two_quiet_minutes_are_enough_and_a_clock_set_back_holds_nothing_for_ever() {
        let quiet = |at: i64| {
            let facts = Facts {
                moved_at: Some(at),
                ..Facts::default()
            };
            waits_for(&facts, now()).is_none()
        };
        assert!(!quiet(NOW) && !quiet(NOW - 119) && !quiet(NOW + 5));
        assert!(quiet(NOW - 120) && quiet(NOW + 3_600));
    }
}
