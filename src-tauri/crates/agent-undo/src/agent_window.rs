//! When the agent may have written, so a file that changed at another time is not called its own.

use std::collections::BTreeSet;

use confined_files::folded_name;

use crate::conversation_record::GroupFile;
use crate::vault_scan::{FileVersion, VaultScan};

/// A person saving in another program while the agent works for less than this is not worth a word.
const BRIEF_WORK_MS: i64 = 5_000;
/// A disk's clock may stand a few milliseconds behind the system's.
const CLOCK_STEP_MS: i64 = 20;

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
    /// Each call is known by itself. A change is the agent's only where a call that ended can have made it.
    Calls(Vec<CallSpan>),
}

/// When one call of the agent's may have written, and what.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CallSpan {
    pub from_ms: i64,
    pub until: Until,
    pub writes: CallWrites,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Until {
    EndedAt(i64),
    /// It ended, and the folder is read at once.
    ThisScan,
    /// Nothing told of an end. It may write still, or was refused and never ran.
    NotEnded,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CallWrites {
    AnyFile,
    /// By its path below the folder.
    OneFile(String),
}

/// Whose a changed file is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Whose {
    TheAgents,
    Others,
    /// Of a call that did not end yet, or of somebody else where it never ran.
    NotKnownYet,
}

/// When a file changed: as the disk says, or else at some time between two scans.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ChangedWhen {
    At(i64),
    Between { last_scan_ms: i64, seen_ms: i64 },
}

impl CallSpan {
    const fn of_any_file(from_ms: i64) -> Self {
        Self {
            from_ms,
            until: Until::ThisScan,
            writes: CallWrites::AnyFile,
        }
    }

    fn can_have_made(&self, path: &str, when: ChangedWhen) -> bool {
        let is_its_file = match &self.writes {
            CallWrites::AnyFile => true,
            CallWrites::OneFile(file) => folded_name(file) == folded_name(path),
        };
        let until_ms = match self.until {
            Until::EndedAt(at) => at,
            Until::ThisScan | Until::NotEnded => i64::MAX,
        };
        is_its_file
            && match when {
                ChangedWhen::At(at) => (self.from_ms - CLOCK_STEP_MS..=until_ms).contains(&at),
                ChangedWhen::Between {
                    last_scan_ms,
                    seen_ms,
                } => self.from_ms < seen_ms && until_ms >= last_scan_ms,
            }
    }

    fn is_long(&self, now_ms: i64) -> bool {
        let ended_ms = match self.until {
            Until::NotEnded => return false,
            Until::EndedAt(at) => at,
            Until::ThisScan => now_ms,
        };
        self.writes == CallWrites::AnyFile && ended_ms - self.from_ms > BRIEF_WORK_MS
    }
}

fn whose(calls: &[CallSpan], path: &str, when: ChangedWhen) -> Whose {
    let mut makers = calls.iter().filter(|call| call.can_have_made(path, when));
    let Some(first) = makers.next() else {
        return Whose::Others;
    };
    let has_ended = |call: &CallSpan| call.until != Until::NotEnded;
    if has_ended(first) || makers.any(has_ended) {
        Whose::TheAgents
    } else {
        Whose::NotKnownYet
    }
}

/// What a scan found changed, by whose it is.
#[derive(Default)]
pub(crate) struct SplitChanges {
    pub(crate) agents: Vec<GroupFile>,
    pub(crate) others: BTreeSet<String>,
    pub(crate) not_known_yet: Vec<(GroupFile, ChangedWhen)>,
}

impl AgentWindow {
    /// The span that holds both, of which `self` was told first.
    pub(crate) fn joined(self, other: Self) -> Self {
        match (self, other) {
            (Self::Unknown, _) | (_, Self::Unknown) => Self::Unknown,
            (Self::QuietUntil(_), calls @ Self::Calls(_)) => calls,
            (Self::Since(from_ms), Self::Calls(mut calls)) => {
                calls.push(CallSpan::of_any_file(from_ms));
                Self::Calls(calls)
            }
            (earlier @ Self::Calls(_), later) => {
                let mut calls = earlier.without_the_open_ones();
                match later {
                    Self::Calls(later) => calls.extend(later),
                    Self::Since(from_ms) => calls.push(CallSpan::of_any_file(from_ms)),
                    Self::Unknown | Self::QuietUntil(_) => {}
                }
                Self::Calls(calls)
            }
            (Self::QuietUntil(one), Self::QuietUntil(another)) => {
                Self::QuietUntil(one.min(another))
            }
            (
                Self::Since(one) | Self::QuietUntil(one),
                Self::Since(another) | Self::QuietUntil(another),
            ) => Self::Since(one.min(another)),
        }
    }

    fn without_the_open_ones(self) -> Vec<CallSpan> {
        let Self::Calls(mut calls) = self else {
            return Vec::new();
        };
        calls.retain(|call| call.until != Until::NotEnded);
        calls
    }

    /// At the end of a turn of which each call is known: one that did not end by then made nothing.
    pub(crate) fn at_the_end(self) -> Self {
        Self::Calls(self.without_the_open_ones())
    }

    /// As it stands once the scan it was for is over.
    pub(crate) fn after_the_scan(self, now_ms: i64) -> Self {
        let Self::Calls(mut calls) = self else {
            return self;
        };
        for call in &mut calls {
            if call.until == Until::ThisScan {
                call.until = Until::EndedAt(now_ms);
            }
        }
        Self::Calls(calls)
    }

    /// Of a change that was not known to be anybody's when it was found.
    pub(crate) fn whose_after_all(&self, path: &str, when: ChangedWhen) -> Whose {
        match self {
            Self::Calls(calls) => whose(calls, path, when),
            Self::Unknown | Self::QuietUntil(_) | Self::Since(_) => Whose::Others,
        }
    }

    /// Splits `changed` into the agent's files and the paths someone else changed since the scan that
    /// began at `last_scan_ms`. A file that is gone, one whose time of change the disk does not keep
    /// and one not changed after that scan began (moved in with its folder, which leaves the file's own
    /// time alone) say nothing of when: they are the agent's while a tool was at work.
    pub(crate) fn split(
        &self,
        changed: Vec<GroupFile>,
        scan: &VaultScan,
        last_scan_ms: i64,
        seen_ms: i64,
    ) -> SplitChanges {
        let changed_at = |file: &GroupFile| {
            scan.files
                .get(&file.path)
                .and_then(FileVersion::changed_at_ms)
                .filter(|changed_ms| *changed_ms > last_scan_ms)
        };
        let when = |changed_ms: Option<i64>| {
            let between = ChangedWhen::Between {
                last_scan_ms,
                seen_ms,
            };
            changed_ms.map_or(between, ChangedWhen::At)
        };
        let is_of = |agent: bool| {
            if agent {
                Whose::TheAgents
            } else {
                Whose::Others
            }
        };
        let whose = |file: &GroupFile| match self {
            Self::Unknown => Whose::TheAgents,
            Self::QuietUntil(began_ms) => {
                is_of(changed_at(file).is_some_and(|changed_ms| changed_ms >= *began_ms))
            }
            Self::Since(began_ms) => {
                is_of(changed_at(file).is_none_or(|changed_ms| changed_ms >= *began_ms))
            }
            Self::Calls(calls) => whose(calls, &file.path, when(changed_at(file))),
        };
        let mut split = SplitChanges::default();
        for file in changed {
            match whose(&file) {
                Whose::TheAgents => split.agents.push(file),
                Whose::Others => drop(split.others.insert(file.path)),
                Whose::NotKnownYet => {
                    let when = when(changed_at(&file));
                    split.not_known_yet.push((file, when));
                }
            }
        }
        split
    }

    /// Whether the agent was at work long enough for someone else to have saved a file meanwhile.
    pub(crate) fn is_long(&self, now_ms: i64) -> bool {
        match self {
            Self::Unknown | Self::QuietUntil(_) => false,
            Self::Since(began_ms) => now_ms - began_ms > BRIEF_WORK_MS,
            Self::Calls(calls) => calls.iter().any(|call| call.is_long(now_ms)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(from_ms: i64, until: Until) -> CallSpan {
        CallSpan {
            from_ms,
            until,
            writes: CallWrites::AnyFile,
        }
    }

    #[test]
    fn a_scan_that_failed_leaves_its_calls_to_the_next_one_and_lengthens_none() {
        let failed =
            AgentWindow::Calls(vec![call(100, Until::ThisScan), call(120, Until::NotEnded)]);
        let next = AgentWindow::Calls(vec![call(500, Until::ThisScan)]);
        let window = failed.after_the_scan(200).joined(next);
        let whose = |at| window.whose_after_all("a.md", ChangedWhen::At(at));
        assert_eq!(whose(150), Whose::TheAgents);
        assert_eq!(whose(300), Whose::Others, "between the two");
        assert_eq!(whose(600), Whose::TheAgents);
    }

    #[test]
    fn what_has_no_time_is_of_a_call_that_ran_between_the_two_scans() {
        let between = ChangedWhen::Between {
            last_scan_ms: 200,
            seen_ms: 300,
        };
        let of = |from_ms, until| {
            AgentWindow::Calls(vec![call(from_ms, until)]).whose_after_all("a.md", between)
        };
        assert_eq!(of(100, Until::EndedAt(150)), Whose::Others);
        assert_eq!(of(100, Until::EndedAt(250)), Whose::TheAgents);
        assert_eq!(of(100, Until::NotEnded), Whose::NotKnownYet);
        assert_eq!(of(300, Until::ThisScan), Whose::Others, "it began later");
    }
}
