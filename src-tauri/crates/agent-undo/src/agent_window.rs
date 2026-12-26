//! When the agent may have written, so a file that changed at another time is not called its own.

use confined_files::folded_name;

use crate::content_store::content_hash;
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
    /// It cannot have run before.
    pub from_ms: i64,
    /// From then on it ran for certain, if it ended. Before, it may have waited for the person.
    pub surely_from_ms: i64,
    pub until: Until,
    pub writes: CallWrites,
    pub before_it: BeforeIt,
}

/// What is known of the folder at the moment from which the call ran for certain.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BeforeIt {
    FolderWasRead,
    /// Somebody may have changed a file since the last scan which the call then wrote over.
    FolderWasNotRead,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Until {
    EndedAt(i64),
    /// It ended, and the folder is read at once.
    ThisScan,
    /// Nothing told of an end so far. It may write still, or was refused and never ran.
    NotEnded,
    /// The turn is over, and nothing told of an end.
    NeverTold,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum CallWrites {
    AnyFile,
    OneFile {
        /// Below the folder.
        path: String,
        leaves: Leaves,
    },
}

/// What stands in the file of a call once it wrote.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Leaves {
    Text {
        hash: String,
    },
    /// Nobody could work it out, so nobody can tell whether somebody else wrote over it.
    NotKnown,
}

impl Leaves {
    pub fn text(text: &str) -> Self {
        let hash = content_hash(text.as_bytes());
        Self::Text { hash }
    }
}

impl CallWrites {
    fn is_for(&self, path: &str) -> bool {
        match self {
            Self::AnyFile => true,
            Self::OneFile { path: its, .. } => folded_name(its) == folded_name(path),
        }
    }

    /// A command says nothing of what it writes, so what it changed is taken as it is.
    fn can_have_left(&self, file: &GroupFile) -> bool {
        match self {
            Self::AnyFile => true,
            Self::OneFile { leaves, .. } => match leaves {
                Leaves::Text { hash } => file.after.as_ref() == Some(hash),
                Leaves::NotKnown => false,
            },
        }
    }
}

/// Whose a changed file is. Undo gives back the first by itself, leaves the second, and asks the person
/// about each of the third.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Whose {
    /// A call that ran for certain and ended can have made it.
    TheAgents,
    /// No call can have made it.
    Others,
    CannotTell,
}

/// What a scan can tell of a changed file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Verdict {
    Is(Whose),
    /// A call that did not end yet can have made it. Where it is not that one's, the doubt is what is left.
    WaitsForAnEnd {
        otherwise: LeftOver,
    },
}

/// Whose a file is that no call which is still open made.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum LeftOver {
    Others,
    CannotTell,
}

impl LeftOver {
    pub(crate) const fn whose(self) -> Whose {
        match self {
            Self::Others => Whose::Others,
            Self::CannotTell => Whose::CannotTell,
        }
    }
}

/// When a file changed, by the disk's own word where it has one, and between which scans it was found.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct ChangedWhen {
    pub(crate) disk_says: Option<i64>,
    pub(crate) last_scan_ms: i64,
    pub(crate) seen_ms: i64,
}

enum CanHaveMade {
    No,
    Surely,
    Perhaps,
    IfItEnds,
}

impl CallSpan {
    const fn of_any_file(from_ms: i64) -> Self {
        Self {
            from_ms,
            surely_from_ms: from_ms,
            until: Until::ThisScan,
            writes: CallWrites::AnyFile,
            before_it: BeforeIt::FolderWasRead,
        }
    }

    /// Of a turn whose calls nobody can name any more.
    const fn of_a_turn_that_was_left() -> Self {
        Self {
            from_ms: i64::MIN,
            surely_from_ms: i64::MAX,
            until: Until::NeverTold,
            writes: CallWrites::AnyFile,
            before_it: BeforeIt::FolderWasNotRead,
        }
    }

    fn can_have_made(&self, file: &GroupFile, when: ChangedWhen) -> CanHaveMade {
        let until_ms = match self.until {
            Until::EndedAt(at) => at,
            Until::ThisScan | Until::NotEnded | Until::NeverTold => i64::MAX,
        };
        let may_have_run = match when.disk_says {
            Some(at) => (self.from_ms.saturating_sub(CLOCK_STEP_MS)..=until_ms).contains(&at),
            None => self.from_ms < when.seen_ms && until_ms >= when.last_scan_ms,
        };
        if !(self.writes.is_for(&file.path) && may_have_run) {
            return CanHaveMade::No;
        }
        match self.until {
            Until::NotEnded => CanHaveMade::IfItEnds,
            Until::NeverTold => CanHaveMade::Perhaps,
            Until::EndedAt(_) | Until::ThisScan => {
                let ran_throughout = match when.disk_says {
                    Some(at) => at >= self.surely_from_ms.saturating_sub(CLOCK_STEP_MS),
                    None => until_ms >= when.seen_ms,
                };
                if ran_throughout
                    && self.found_the_folder_as_read(when)
                    && self.writes.can_have_left(file)
                {
                    CanHaveMade::Surely
                } else {
                    CanHaveMade::Perhaps
                }
            }
        }
    }

    fn found_the_folder_as_read(&self, when: ChangedWhen) -> bool {
        self.surely_from_ms <= when.last_scan_ms || self.before_it == BeforeIt::FolderWasRead
    }

    fn is_long(&self, now_ms: i64) -> bool {
        let ended_ms = match self.until {
            Until::NotEnded | Until::NeverTold => return false,
            Until::EndedAt(at) => at,
            Until::ThisScan => now_ms,
        };
        self.writes == CallWrites::AnyFile
            && ended_ms.saturating_sub(self.surely_from_ms) > BRIEF_WORK_MS
    }
}

fn verdict(calls: &[CallSpan], file: &GroupFile, when: ChangedWhen) -> Verdict {
    let mut otherwise = LeftOver::Others;
    let mut waits = false;
    for call in calls {
        match call.can_have_made(file, when) {
            CanHaveMade::No => {}
            CanHaveMade::Surely => return Verdict::Is(Whose::TheAgents),
            CanHaveMade::Perhaps => otherwise = LeftOver::CannotTell,
            CanHaveMade::IfItEnds => waits = true,
        }
    }
    if waits {
        Verdict::WaitsForAnEnd { otherwise }
    } else {
        Verdict::Is(otherwise.whose())
    }
}

/// A changed file that only a call which is still open can have made.
#[derive(Clone)]
pub(crate) struct Waiting {
    pub(crate) file: GroupFile,
    pub(crate) when: ChangedWhen,
    pub(crate) otherwise: LeftOver,
}

/// What a scan found changed, by whose it is.
#[derive(Default)]
pub(crate) struct SplitChanges {
    pub(crate) agents: Vec<GroupFile>,
    pub(crate) others: Vec<GroupFile>,
    pub(crate) cannot_tell: Vec<GroupFile>,
    pub(crate) waiting: Vec<Waiting>,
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

    /// At the end of a turn of which each call is known.
    pub(crate) fn at_the_end(self) -> Self {
        let mut calls = match self {
            Self::Calls(calls) => calls,
            Self::QuietUntil(_) => Vec::new(),
            Self::Unknown | Self::Since(_) => vec![CallSpan::of_a_turn_that_was_left()],
        };
        for call in &mut calls {
            if call.until == Until::NotEnded {
                call.until = Until::NeverTold;
            }
        }
        Self::Calls(calls)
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

    /// Of a change that waited for a call to end when it was found.
    pub(crate) fn whose_after_all(&self, file: &GroupFile, when: ChangedWhen) -> Verdict {
        match self {
            Self::Calls(calls) => verdict(calls, file, when),
            Self::Unknown | Self::QuietUntil(_) | Self::Since(_) => Verdict::Is(Whose::CannotTell),
        }
    }

    /// Splits `changed` by whose it is, since the scan that began at `last_scan_ms`. A file that is gone,
    /// one whose time of change the disk does not keep and one not changed after that scan began (moved in
    /// with its folder, which leaves the file's own time alone) say nothing of when. Of a window that names
    /// no calls they are the agent's while a tool was at work.
    pub(crate) fn split(
        &self,
        changed: Vec<GroupFile>,
        scan: &VaultScan,
        last_scan_ms: i64,
        seen_ms: i64,
    ) -> SplitChanges {
        let is_the_agents = |agent: bool| {
            Verdict::Is(if agent {
                Whose::TheAgents
            } else {
                Whose::Others
            })
        };
        let mut split = SplitChanges::default();
        for file in changed {
            let version = scan.files.get(&file.path);
            let when = ChangedWhen {
                disk_says: version
                    .and_then(FileVersion::changed_at_ms)
                    .filter(|changed_ms| *changed_ms > last_scan_ms),
                last_scan_ms,
                seen_ms,
            };
            let verdict = match self {
                Self::Unknown => is_the_agents(true),
                Self::QuietUntil(began_ms) => is_the_agents(
                    when.disk_says
                        .is_some_and(|changed_ms| changed_ms >= *began_ms),
                ),
                Self::Since(began_ms) => is_the_agents(
                    when.disk_says
                        .is_none_or(|changed_ms| changed_ms >= *began_ms),
                ),
                Self::Calls(calls) => verdict(calls, &file, when),
            };
            match verdict {
                Verdict::Is(Whose::TheAgents) => split.agents.push(file),
                Verdict::Is(Whose::Others) => split.others.push(file),
                Verdict::Is(Whose::CannotTell) => split.cannot_tell.push(file),
                Verdict::WaitsForAnEnd { otherwise } => split.waiting.push(Waiting {
                    file,
                    when,
                    otherwise,
                }),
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
            until,
            ..CallSpan::of_any_file(from_ms)
        }
    }

    const fn at(at_ms: i64) -> ChangedWhen {
        ChangedWhen {
            disk_says: Some(at_ms),
            last_scan_ms: 90,
            seen_ms: 1_000,
        }
    }

    fn holds(text: &str) -> GroupFile {
        GroupFile {
            path: "a.md".into(),
            before: None,
            after: Some(content_hash(text.as_bytes())),
            before_mode: None,
        }
    }

    fn whose(call: CallSpan, when: ChangedWhen) -> Verdict {
        AgentWindow::Calls(vec![call]).whose_after_all(&holds("a"), when)
    }

    #[test]
    fn a_call_that_names_its_text_made_that_text_and_no_other() {
        let of = |path: &str, leaves| {
            let writes = CallWrites::OneFile {
                path: path.into(),
                leaves,
            };
            let ended = call(100, Until::ThisScan);
            whose(CallSpan { writes, ..ended }, at(600))
        };
        let is = Verdict::Is;
        assert_eq!(of("a.md", Leaves::text("a")), is(Whose::TheAgents));
        assert_eq!(of("a.md", Leaves::text("b")), is(Whose::CannotTell));
        assert_eq!(of("a.md", Leaves::NotKnown), is(Whose::CannotTell));
        assert_eq!(of("b.md", Leaves::text("a")), is(Whose::Others));
    }

    #[test]
    fn a_scan_that_failed_leaves_its_calls_to_the_next_one_and_lengthens_none() {
        let failed =
            AgentWindow::Calls(vec![call(100, Until::ThisScan), call(120, Until::NotEnded)]);
        let next = AgentWindow::Calls(vec![call(500, Until::ThisScan)]);
        let window = failed.after_the_scan(200).joined(next);
        let whose = |at_ms| window.whose_after_all(&holds("a"), at(at_ms));
        assert_eq!(whose(150), Verdict::Is(Whose::TheAgents));
        assert_eq!(whose(300), Verdict::Is(Whose::Others), "between the two");
        assert_eq!(whose(600), Verdict::Is(Whose::TheAgents));
    }

    #[test]
    fn what_has_no_time_is_the_agents_only_where_one_call_ran_from_scan_to_scan() {
        let between = ChangedWhen {
            disk_says: None,
            last_scan_ms: 200,
            seen_ms: 300,
        };
        let of = |from_ms, until| whose(call(from_ms, until), between);
        assert_eq!(of(100, Until::EndedAt(150)), Verdict::Is(Whose::Others));
        assert_eq!(of(100, Until::EndedAt(250)), Verdict::Is(Whose::CannotTell));
        assert_eq!(of(100, Until::ThisScan), Verdict::Is(Whose::TheAgents));
        assert_eq!(
            of(300, Until::ThisScan),
            Verdict::Is(Whose::Others),
            "it began later"
        );
        let otherwise = LeftOver::Others;
        assert_eq!(
            of(100, Until::NotEnded),
            Verdict::WaitsForAnEnd { otherwise }
        );
    }

    #[test]
    fn every_doubt_about_a_call_is_told_as_a_doubt() {
        let waited = CallSpan {
            surely_from_ms: 500,
            ..call(100, Until::ThisScan)
        };
        assert_eq!(
            whose(waited.clone(), at(300)),
            Verdict::Is(Whose::CannotTell)
        );
        assert_eq!(whose(waited, at(600)), Verdict::Is(Whose::TheAgents));
        let after_an_unread_gap = CallSpan {
            before_it: BeforeIt::FolderWasNotRead,
            ..call(100, Until::ThisScan)
        };
        assert_eq!(
            whose(after_an_unread_gap.clone(), at(600)),
            Verdict::Is(Whose::CannotTell),
            "somebody may have changed the same file before it"
        );
        let read_since = ChangedWhen {
            last_scan_ms: 100,
            ..at(600)
        };
        assert_eq!(
            whose(after_an_unread_gap, read_since),
            Verdict::Is(Whose::TheAgents)
        );
        for left in [
            AgentWindow::Unknown,
            AgentWindow::Since(100),
            AgentWindow::Calls(vec![call(100, Until::NotEnded)]),
        ] {
            let window = left.at_the_end();
            assert_eq!(
                window.whose_after_all(&holds("a"), at(600)),
                Verdict::Is(Whose::CannotTell)
            );
        }
    }
}
