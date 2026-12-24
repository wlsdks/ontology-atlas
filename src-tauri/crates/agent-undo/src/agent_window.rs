//! When the agent may have written, so a file that changed at another time is not called its own.

use std::collections::BTreeSet;

use crate::conversation_record::GroupFile;
use crate::vault_scan::{FileVersion, VaultScan};

/// A person saving in another program while the agent works for less than this is not worth a word.
const BRIEF_WORK_MS: i64 = 5_000;

/// Since when a tool of the turn may have written, in milliseconds since the epoch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AgentWindow {
    /// Nobody can say: every change counts as the agent's.
    Unknown,
    /// No tool that may write was at work before this, the moment the folder began to be read. One
    /// may have started since.
    QuietUntil(i64),
    /// A tool that may write has been at work since then.
    Since(i64),
}

impl AgentWindow {
    /// The span that holds both.
    pub(crate) fn joined(self, other: Self) -> Self {
        match (self, other) {
            (Self::Unknown, _) | (_, Self::Unknown) => Self::Unknown,
            (Self::QuietUntil(one), Self::QuietUntil(another)) => {
                Self::QuietUntil(one.min(another))
            }
            (
                Self::Since(one) | Self::QuietUntil(one),
                Self::Since(another) | Self::QuietUntil(another),
            ) => Self::Since(one.min(another)),
        }
    }

    /// Splits `changed` into the agent's files and the paths someone else changed since the scan that
    /// began at `last_scan_ms`. A file that is gone, one whose time of change the disk does not keep
    /// and one not changed after that scan began (moved in with its folder, which leaves the file's own
    /// time alone) say nothing of when: they are the agent's while a tool was at work.
    pub(crate) fn split(
        self,
        changed: Vec<GroupFile>,
        scan: &VaultScan,
        last_scan_ms: i64,
    ) -> (Vec<GroupFile>, BTreeSet<String>) {
        let (began_ms, was_at_work) = match self {
            Self::Unknown => return (changed, BTreeSet::new()),
            Self::QuietUntil(began_ms) => (began_ms, false),
            Self::Since(began_ms) => (began_ms, true),
        };
        let is_agents = |file: &GroupFile| {
            scan.files
                .get(&file.path)
                .and_then(FileVersion::changed_at_ms)
                .filter(|changed_ms| *changed_ms > last_scan_ms)
                .map_or(was_at_work, |changed_ms| changed_ms >= began_ms)
        };
        let (agents, others): (Vec<_>, Vec<_>) = changed.into_iter().partition(is_agents);
        (agents, others.into_iter().map(|file| file.path).collect())
    }

    /// Whether the agent was at work long enough for someone else to have saved a file meanwhile.
    pub(crate) fn is_long(self, now_ms: i64) -> bool {
        matches!(self, Self::Since(began_ms) if now_ms - began_ms > BRIEF_WORK_MS)
    }
}
