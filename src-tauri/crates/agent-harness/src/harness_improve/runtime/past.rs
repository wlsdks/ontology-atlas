//! What Improve's store holds of a repository's past sessions, for a reader that draws no proposal.
//! It opens the store alone, never a config home, and starts no check.

use super::super::analysis::past_sessions::{PastSession, past_sessions};
use super::super::contract::OffReason;
use super::Runtime;
use super::store::{Store, repo_key};
use std::io;
use std::path::Path;

/// Why the store tells less than all, or nothing.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PastGap {
    /// Checks run on a Mac alone.
    Unsupported,
    /// Checks are off, so what is told ends at the last one.
    Off,
    NeverChecked,
    /// A newer Atlas wrote the history or the settings.
    NewerAtlas,
    Unreadable,
}

#[derive(Debug, Default)]
pub(crate) struct Past {
    pub(crate) checked_at_ms: Option<u64>,
    pub(crate) sessions: Vec<PastSession>,
    pub(crate) gaps: Vec<PastGap>,
}

impl Past {
    fn untold(gap: PastGap) -> Self {
        Self {
            gaps: vec![gap],
            ..Self::default()
        }
    }

    /// `root` is a real path the person granted.
    pub(crate) fn of(runtime: Option<&Runtime>, root: &Path) -> Self {
        let Some(runtime) = runtime else {
            return Self::untold(PastGap::Unreadable);
        };
        if !runtime.env.supported {
            return Self::untold(PastGap::Unsupported);
        }
        Self::read(&runtime.store, root).unwrap_or_else(|_| Self::untold(PastGap::Unreadable))
    }

    fn read(store: &Store, root: &Path) -> io::Result<Self> {
        let key = repo_key(root);
        if store.keeps_for_newer_atlas(&key)? {
            return Ok(Self::untold(PastGap::NewerAtlas));
        }
        let checked_at_ms = store.state(&key)?.and_then(|state| state.checked_at_ms);
        let settings = store.settings();
        let mut gaps = Vec::new();
        if !settings.shown_on() {
            gaps.push(match settings.off_reason() {
                Some(OffReason::NewerSettings) => PastGap::NewerAtlas,
                Some(OffReason::UnreadSettings) => PastGap::Unreadable,
                _ => PastGap::Off,
            });
        }
        if checked_at_ms.is_none() {
            gaps.push(PastGap::NeverChecked);
        }
        Ok(Self {
            checked_at_ms,
            sessions: past_sessions(&store.ledger(&key)?.sessions),
            gaps,
        })
    }
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use crate::harness_improve::contract::SessionRow;
    use crate::harness_improve::runtime::store::LEDGER;
    use crate::harness_improve::test_support::scratch;

    fn told(store: &Store, root: &Path) -> (usize, Vec<PastGap>) {
        let past = Past::read(store, root).expect("the store reads");
        (past.sessions.len(), past.gaps)
    }

    #[test]
    fn the_store_says_why_it_tells_nothing_and_an_off_switch_hides_no_past() {
        let root = scratch("improve-past");
        let store = Store::new(&root);
        assert_eq!(told(&store, &root), (0, vec![PastGap::NeverChecked]));

        let key = repo_key(&root);
        store.ensure_repo(&key).expect("a folder");
        let mut state = store.state_or_new(&key, &root).expect("a state");
        state.checked_at_ms = Some(9);
        store.save_state(&key, &mut state).expect("saved");
        let mut ledger = store.ledger(&key).expect("a ledger");
        ledger.sessions.push(SessionRow::default());
        store.save_ledger(&key, &mut ledger).expect("saved");
        assert_eq!(told(&store, &root), (1, vec![]));

        store.choose(false).expect("the switch");
        assert_eq!(told(&store, &root), (1, vec![PastGap::Off]));

        std::fs::write(store.repo_dir(&key).join(LEDGER), r#"{"schema":2}"#).expect("a file");
        assert_eq!(told(&store, &root), (0, vec![PastGap::NewerAtlas]));
    }
}
