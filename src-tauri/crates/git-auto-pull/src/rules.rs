//! When `main` may move, judged from what was read: no file, no Git and no clock of its own.

use atlas_contract::{Moment, wire};
use hardened_git::OperationInProgress;

/// How long the folder's `HEAD` rests before its files change under whoever works there.
const QUIET_SECONDS: i64 = 2 * 60;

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
    pub(crate) has_agent: bool,
    /// When the folder's `HEAD` last moved, in seconds since 1970.
    pub(crate) moved_at: Option<i64>,
    pub(crate) is_index_locked: bool,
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
    Agent,
    Quiet,
}

/// The first rule that holds; `None` lets `main` move.
pub(crate) fn waits_for(facts: &Facts, now: Moment) -> Option<WaitsFor> {
    if let Some(act) = facts.unfinished {
        return Some(WaitsFor::Unfinished(act));
    }
    if facts.unsent > 0 {
        return Some(WaitsFor::Unsent(facts.unsent));
    }
    if facts.files > 0 {
        return Some(WaitsFor::Files(facts.files));
    }
    if let Some(in_way) = &facts.in_way {
        return Some(WaitsFor::InWay(in_way.clone()));
    }
    if facts.has_agent {
        return Some(WaitsFor::Agent);
    }
    // A clock that was set back leaves a move in the future, which must not hold for ever.
    let moved_lately = facts.moved_at.is_some_and(|at| {
        let since = now.epoch_ms().div_euclid(1_000) - at;
        since.abs() < QUIET_SECONDS
    });
    (moved_lately || facts.is_index_locked).then_some(WaitsFor::Quiet)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000;

    fn now() -> Moment {
        Moment::at_epoch_ms(NOW * 1_000).unwrap()
    }

    /// All six hold, and one after another they end.
    #[test]
    fn the_first_rule_that_holds_is_told() {
        let mut facts = Facts {
            unfinished: Some(UnfinishedAct::Rebase),
            unsent: 1,
            files: 3,
            in_way: Some(InWay::File(".env".into())),
            has_agent: true,
            moved_at: Some(NOW - 60),
            is_index_locked: true,
        };
        let told = |facts: &Facts| waits_for(facts, now());
        assert_eq!(
            told(&facts),
            Some(WaitsFor::Unfinished(UnfinishedAct::Rebase))
        );
        facts.unfinished = None;
        assert_eq!(told(&facts), Some(WaitsFor::Unsent(1)));
        facts.unsent = 0;
        assert_eq!(told(&facts), Some(WaitsFor::Files(3)));
        facts.files = 0;
        let env = InWay::File(".env".into());
        assert_eq!(told(&facts), Some(WaitsFor::InWay(env)));
        facts.in_way = None;
        assert_eq!(told(&facts), Some(WaitsFor::Agent));
        facts.has_agent = false;
        assert_eq!(told(&facts), Some(WaitsFor::Quiet));
        facts.moved_at = None;
        assert_eq!(told(&facts), Some(WaitsFor::Quiet), "the lock alone");
        facts.is_index_locked = false;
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
