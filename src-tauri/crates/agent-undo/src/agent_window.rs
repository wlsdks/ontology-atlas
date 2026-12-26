//! What is known of when or by which calls the agent may have written, so a file that somebody else changed
//! is not called its own.

use crate::conversation_record::GroupFile;
use crate::told_turn::ToldTurn;
use crate::vault_scan::{FileVersion, VaultScan};

/// A person saving in another program while the agent works for less than this is not worth a word.
const BRIEF_WORK_MS: i64 = 5_000;

/// Since when a tool of the turn may have written, in milliseconds since the epoch.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum AgentWindow {
    /// Nobody can say: every change counts as the agent's.
    Unknown,
    /// No tool that may write was at work before this, the moment the folder began to be read. One
    /// may have started since.
    QuietUntil(i64),
    /// A tool that may write has been at work since then.
    Since(i64),
    /// Each call is told of. A change is the agent's only where its texts prove it.
    Told(ToldTurn),
}

/// What a look found changed since the one before, by the clock of the disk.
pub(crate) struct SplitByTime {
    pub(crate) agents: Vec<GroupFile>,
    pub(crate) others: Vec<GroupFile>,
}

impl AgentWindow {
    /// The span that holds both, of which `self` was told first.
    pub(crate) fn joined(self, other: Self) -> Self {
        match (self, other) {
            (Self::Told(earlier), Self::Told(later)) => Self::Told(earlier.then(later)),
            (Self::Told(told), _) | (_, Self::Told(told)) => Self::Told(told),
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

    /// Of a turn that is told by its calls, at an end that nobody may have told of.
    pub(crate) fn of_a_told_turn(self) -> ToldTurn {
        match self {
            Self::Told(told) => told.at_its_end(),
            Self::QuietUntil(_) => ToldTurn::default().at_its_end(),
            Self::Unknown | Self::Since(_) => {
                let mut told = ToldTurn::default();
                told.missed_something();
                told.at_its_end()
            }
        }
    }

    /// Splits `changed` by whose it is, since the scan that began at `last_scan_ms`. A file that is gone,
    /// one whose time of change the disk does not keep and one not changed after that scan began (moved in
    /// with its folder, which leaves the file's own time alone) say nothing of when. They are the agent's
    /// while a tool was at work.
    pub(crate) fn split(
        &self,
        changed: Vec<GroupFile>,
        scan: &VaultScan,
        last_scan_ms: i64,
    ) -> SplitByTime {
        let is_the_agents = |file: &GroupFile| {
            let version = scan.files.get(&file.path);
            let changed_at_ms = version
                .and_then(FileVersion::changed_at_ms)
                .filter(|changed_ms| *changed_ms > last_scan_ms);
            match self {
                Self::Unknown => true,
                Self::QuietUntil(began_ms) => changed_at_ms.is_some_and(|at| at >= *began_ms),
                Self::Since(began_ms) => changed_at_ms.is_none_or(|at| at >= *began_ms),
                Self::Told(_) => false,
            }
        };
        let (agents, others) = changed.into_iter().partition(is_the_agents);
        SplitByTime { agents, others }
    }

    /// Whether the agent was at work long enough for someone else to have saved a file meanwhile.
    pub(crate) const fn is_long(&self, now_ms: i64) -> bool {
        match self {
            Self::Unknown | Self::QuietUntil(_) | Self::Told(_) => false,
            Self::Since(began_ms) => now_ms - *began_ms > BRIEF_WORK_MS,
        }
    }
}
