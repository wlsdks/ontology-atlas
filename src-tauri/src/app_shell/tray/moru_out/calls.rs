//! For whom Moru comes out on the screen, each once: a session that waits for the person a while, one that
//! failed, and one that ended long work.

use std::collections::{BTreeMap, BTreeSet};
use std::time::{Duration, Instant};

use atlas_contract::Moment;

use crate::app_shell::occasions::News;
use crate::app_shell::tray::rows::{Session, Shown, State, Wish};

/// Whoever sits before the session has answered by then.
const WAITS: Duration = Duration::from_secs(30);
/// A person who looks at Atlas is called once they no longer do, if it still waits then.
const LATER: Duration = Duration::from_mins(1);
/// From then on he is cross.
const LONG: Duration = Duration::from_mins(5);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Why {
    Waits(Wish),
    Failed,
    Ended { minutes: u64 },
}

/// One he comes for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) struct Call {
    pub(super) session: Session,
    pub(super) why: Why,
    /// How many more wait beside it.
    pub(super) others: usize,
}

/// What he is out for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum Matter {
    Of(Box<Call>),
    Is(News),
}

impl Matter {
    /// Somebody waits, and he stays until they have their answer.
    pub(super) const fn waits(&self) -> Option<&Call> {
        match self {
            Self::Of(call) if matches!(call.why, Why::Waits(_)) => Some(call),
            Self::Of(_) | Self::Is(_) => None,
        }
    }
}

/// A session that got its answer and asks anew has another wait.
type Wait = (String, Option<Moment>);

#[derive(Debug, Clone, Copy)]
struct Seen {
    first: Instant,
    due: Instant,
    was_called: bool,
}

#[derive(Debug, Default)]
pub(super) struct Calls {
    waits: BTreeMap<Wait, Seen>,
    /// Those known to have failed. `None` before the first look: what failed before it is old.
    failed: Option<BTreeSet<String>>,
}

impl Calls {
    /// Takes what is known now, and gives a session that failed since.
    pub(super) fn follow(&mut self, shown: &Shown, now: Instant) -> Option<Call> {
        let waits = shown.waits.iter().filter(|one| waits_now(one).is_some());
        self.waits = waits
            .map(|one| {
                let unseen = Seen {
                    first: now,
                    due: now + WAITS,
                    was_called: false,
                };
                let seen = self.waits.get(&wait_of(one)).copied().unwrap_or(unseen);
                (wait_of(one), seen)
            })
            .collect();
        if !shown.is_read() {
            return None;
        }
        let failed = || {
            let others = shown.others.iter();
            others.filter(|one| one.state == State::Failed)
        };
        let before = self
            .failed
            .replace(failed().map(|one| one.agent.clone()).collect());
        let session =
            failed().find(|one| before.as_ref().is_some_and(|it| !it.contains(&one.agent)));
        session.map(|session| Call {
            session: session.clone(),
            why: Why::Failed,
            others: 0,
        })
    }

    /// The wait to call the person for, the longest first. It counts as called for.
    pub(super) fn call(&mut self, shown: &Shown, now: Instant, is_in_front: bool) -> Option<Call> {
        let due = |seen: &Seen| !seen.was_called && seen.due <= now;
        if is_in_front {
            for seen in self.waits.values_mut().filter(|seen| due(seen)) {
                seen.due = now + LATER;
            }
            return None;
        }
        let is_due = |one: &&Session| self.waits.get(&wait_of(one)).is_some_and(due);
        let call = Self::of(shown, shown.waits.iter().find(is_due)?)?;
        // Those beside it are told on the same card.
        for seen in self.waits.values_mut() {
            seen.was_called = true;
        }
        Some(call)
    }

    /// What the card is to say, while he is out for `agent` or for another that waits since.
    pub(super) fn still(&self, shown: &Shown, agent: &str) -> Option<Call> {
        let mut called = shown.waits.iter().filter(|one| {
            let seen = self.waits.get(&wait_of(one));
            seen.is_some_and(|seen| seen.was_called)
        });
        let same = called.clone().find(|one| one.agent == agent);
        Self::of(shown, same.or_else(|| called.next())?)
    }

    fn of(shown: &Shown, session: &Session) -> Option<Call> {
        let waits = shown.waits.iter().filter(|one| waits_now(one).is_some());
        Some(Call {
            why: Why::Waits(waits_now(session)?),
            session: session.clone(),
            others: waits.count() - 1,
        })
    }

    /// How long this one waits already.
    pub(super) fn long_at(&self, session: &Session) -> Option<Instant> {
        Some(self.waits.get(&wait_of(session))?.first + LONG)
    }

    pub(super) fn is_due(&self, now: Instant) -> bool {
        self.due_at().is_some_and(|due| due <= now)
    }

    pub(super) fn due_at(&self) -> Option<Instant> {
        let uncalled = self.waits.values().filter(|seen| !seen.was_called);
        uncalled.map(|seen| seen.due).min()
    }
}

fn wait_of(session: &Session) -> Wait {
    (session.agent.clone(), session.since_at)
}

const fn waits_now(session: &Session) -> Option<Wish> {
    match session.state {
        State::Waits(wish) => Some(wish),
        _ => None,
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;

    const S: Duration = Duration::from_secs(1);

    pub(in crate::app_shell::tray::moru_out) fn session(agent: &str, state: State) -> Session {
        Session {
            agent: agent.into(),
            project: "shop".into(),
            worktree: None,
            state,
            since_at: None,
            is_in_background: false,
            lives: None,
            task: None,
        }
    }

    fn shown(sessions: &[(&str, State)]) -> Shown {
        let of = |waits: bool| {
            let those = sessions
                .iter()
                .filter(|(_, state)| matches!(state, State::Waits(_)) == waits);
            those.map(|(agent, state)| session(agent, *state)).collect()
        };
        Shown {
            waits: of(true),
            statement: None,
            others: of(false),
            works: vec![],
            idle: vec![],
            sessions: BTreeMap::new(),
            leaves: false,
        }
    }

    const LEAVE: State = State::Waits(Wish::Leave);

    fn who(call: Option<Call>) -> Option<(String, usize)> {
        call.map(|call| (call.session.agent, call.others))
    }

    #[test]
    fn a_wait_of_half_a_minute_calls_once() {
        let (mut calls, start) = (Calls::default(), Instant::now());
        let one = shown(&[("1", LEAVE)]);
        calls.follow(&one, start);
        assert_eq!(who(calls.call(&one, start + 29 * S, false)), None);
        assert_eq!(calls.due_at(), Some(start + WAITS));
        let called = who(calls.call(&one, start + 30 * S, false));
        assert_eq!(called, Some(("1".into(), 0)));
        assert_eq!(calls.due_at(), None, "nothing is timed any more");
        assert_eq!(who(calls.call(&one, start + 90 * S, false)), None);
    }

    #[test]
    fn a_new_ask_of_the_same_session_calls_again() {
        let (mut calls, start) = (Calls::default(), Instant::now());
        let mut one = shown(&[("1", LEAVE)]);
        calls.follow(&one, start);
        assert!(calls.call(&one, start + WAITS, false).is_some());
        one.waits[0].since_at = Moment::at_epoch_ms(60_000);
        calls.follow(&one, start + WAITS);
        assert_eq!(who(calls.call(&one, start + 40 * S, false)), None);
        assert!(calls.call(&one, start + 2 * WAITS, false).is_some());
    }

    #[test]
    fn whoever_looks_at_atlas_is_called_after_they_turned_away() {
        let (mut calls, start) = (Calls::default(), Instant::now());
        let one = shown(&[("1", LEAVE)]);
        calls.follow(&one, start);
        assert_eq!(who(calls.call(&one, start + WAITS, true)), None);
        assert_eq!(calls.due_at(), Some(start + WAITS + LATER));
        assert!(calls.call(&one, start + WAITS + LATER, false).is_some());
    }

    #[test]
    fn those_that_wait_together_are_one_call_that_goes_on_with_the_next() {
        let (mut calls, start) = (Calls::default(), Instant::now());
        let both = shown(&[("1", LEAVE), ("2", LEAVE)]);
        calls.follow(&both, start);
        let called = who(calls.call(&both, start + WAITS, false));
        assert_eq!(called, Some(("1".into(), 1)));
        let second = shown(&[("2", LEAVE)]);
        calls.follow(&second, start + WAITS);
        assert_eq!(who(calls.still(&second, "1")), Some(("2".into(), 0)));
        calls.follow(&shown(&[]), start + WAITS);
        assert_eq!(who(calls.still(&shown(&[]), "2")), None);
    }

    #[test]
    fn a_failure_is_told_once_and_none_from_before_atlas_looked() {
        let (mut calls, now) = (Calls::default(), Instant::now());
        let old = shown(&[("1", State::Failed)]);
        assert_eq!(who(calls.follow(&old, now)), None);
        let new = shown(&[("1", State::Failed), ("2", State::Failed)]);
        assert_eq!(who(calls.follow(&new, now)), Some(("2".into(), 0)));
        assert_eq!(who(calls.follow(&new, now)), None);
    }
}
