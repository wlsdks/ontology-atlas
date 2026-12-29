//! The last list of each config home. A home that was not read keeps what it said, and each of its
//! sessions its last word for a while: a list that did not come says nothing of anybody.

use std::path::{Path, PathBuf};

use super::ReadStatus;
use super::parse::{ListedSession, SessionState};

#[cfg(test)]
mod tests;

/// How long a word stands with no newer list: as long as a sign of work does before its agent is
/// quiet (`docs/specs/2026-12-21-running-tab.md`).
const WORD_HELD_MS: i64 = 10 * 60 * 1000;

/// One read of the list, home by home.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct ListRead {
    pub(crate) status: ReadStatus,
    pub(crate) homes: Vec<HomeRead>,
    /// As many config homes were asked as one read asks at most.
    pub(crate) may_leave_one_out: bool,
}

/// What one config home that holds session files said, or why it said nothing.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct HomeRead {
    pub(super) home: PathBuf,
    pub(super) sessions: Result<Vec<ListedSession>, ReadStatus>,
}

impl ListRead {
    /// `Read` when any home was, though another failed; else the first failure.
    pub(crate) fn across(homes: Vec<HomeRead>) -> Self {
        let failure = homes
            .iter()
            .find_map(|read| read.sessions.as_ref().err().copied());
        let status = match failure {
            Some(failure) if homes.iter().all(|read| read.sessions.is_err()) => failure,
            _ => ReadStatus::Read,
        };
        Self {
            status,
            homes,
            may_leave_one_out: false,
        }
    }

    /// Whether it tells of every session: each config home gave its list.
    pub(super) fn is_whole(&self) -> bool {
        let mut homes = self.homes.iter();
        self.status == ReadStatus::Read
            && !self.may_leave_one_out
            && homes.all(|home| home.sessions.is_ok())
    }

    /// There is no session to hold a word of.
    pub(super) const fn of_nobody(status: ReadStatus) -> Self {
        Self {
            status,
            homes: vec![],
            may_leave_one_out: false,
        }
    }
}

#[cfg(test)]
impl ListRead {
    pub(crate) fn of_one_home(sessions: Vec<ListedSession>) -> Self {
        Self::across(vec![HomeRead {
            home: "/home".into(),
            sessions: Ok(sessions),
        }])
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LastRead {
    Good,
    Failed,
}

#[derive(Debug)]
struct HomeList {
    home: PathBuf,
    sessions: Vec<ListedSession>,
    /// When a read last brought `sessions`.
    said_at_ms: i64,
    last_read: LastRead,
}

impl HomeList {
    /// What `session` last said, while that still stands: after a failed read, until it used a tool
    /// or `WORD_HELD_MS` passed.
    fn word_of(
        &self,
        session: &ListedSession,
        last_tool_use_ms: Option<i64>,
        now_ms: i64,
    ) -> Option<SessionState> {
        let stands = match self.last_read {
            LastRead::Good => true,
            LastRead::Failed => {
                now_ms - self.said_at_ms < WORD_HELD_MS
                    && last_tool_use_ms.is_none_or(|used| used <= self.said_at_ms)
            }
        };
        stands.then_some(session.state)
    }
}

#[derive(Debug, Default)]
pub(crate) struct HeldList(Vec<HomeList>);

impl HeldList {
    /// Takes one read. A home it does not name holds no session file, so its list goes. Whether the
    /// sessions held changed. O(homes² + sessions).
    pub(super) fn take(&mut self, homes: Vec<HomeRead>, now_ms: i64) -> bool {
        let mut before = std::mem::take(&mut self.0);
        let mut has_changed = false;
        for HomeRead { home, sessions } in homes {
            let held = before
                .iter()
                .position(|list| list.home == home)
                .map(|at| before.swap_remove(at));
            match sessions {
                Ok(sessions) => {
                    has_changed |=
                        held.map_or(!sessions.is_empty(), |list| list.sessions != sessions);
                    self.0.push(HomeList {
                        home,
                        sessions,
                        said_at_ms: now_ms,
                        last_read: LastRead::Good,
                    });
                }
                Err(_) => self.0.extend(held.map(|list| HomeList {
                    last_read: LastRead::Failed,
                    ..list
                })),
            }
        }
        has_changed || before.iter().any(|gone| !gone.sessions.is_empty())
    }

    /// The homes, those read last before those held over a failure, whose word is older.
    fn by_trust(&self) -> impl Iterator<Item = &HomeList> {
        [LastRead::Good, LastRead::Failed]
            .into_iter()
            .flat_map(|last_read| {
                self.0
                    .iter()
                    .filter(move |list| list.last_read == last_read)
            })
    }

    /// Every session once, though two homes list it. O(sessions²).
    pub(super) fn sessions(&self) -> Vec<&ListedSession> {
        let sessions = self.sessions_by_home().into_iter();
        sessions.map(|(_, session)| session).collect()
    }

    /// Those sessions, each with the config home it runs with. O(sessions²).
    pub(super) fn sessions_by_home(&self) -> Vec<(&Path, &ListedSession)> {
        let mut merged: Vec<(&Path, &ListedSession)> = vec![];
        for list in self.by_trust() {
            for session in &list.sessions {
                if !merged
                    .iter()
                    .any(|(_, kept)| is_same_session(kept, session))
                {
                    merged.push((&list.home, session));
                }
            }
        }
        merged
    }

    /// The word `session` has now; `None` when the list has none that still stands. O(sessions).
    pub(super) fn word_of(
        &self,
        session: &ListedSession,
        last_tool_use_ms: Option<i64>,
        now_ms: i64,
    ) -> Option<SessionState> {
        self.by_trust()
            .find(|list| {
                let mut listed = list.sessions.iter();
                listed.any(|listed| is_same_session(listed, session))
            })?
            .word_of(session, last_tool_use_ms, now_ms)
    }

    pub(super) fn forget_names(&mut self) {
        for session in self.0.iter_mut().flat_map(|list| &mut list.sessions) {
            session.name = None;
        }
    }
}

/// Two homes list one session when they give the same process start: its pid and when it began.
/// A session id alone is no key, since two `claude -c` runs share one.
fn is_same_session(kept: &ListedSession, other: &ListedSession) -> bool {
    kept.pid == other.pid && kept.started_at_ms == other.started_at_ms
}
