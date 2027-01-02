//! When Moru comes out over the taskbar, for whom and until when, and which face the icon has meanwhile.
//! Nothing here draws, and nothing here looks at a clock by itself.

use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use crate::app_shell::asks_of_tasks::AgentNow;
use crate::app_shell::outside_window::calls::{Call, Calls, Why};
use crate::app_shell::outside_window::card_time::{Before, CardTime};
use crate::app_shell::outside_window::sessions::{OfTask, Session, Shown, State};
use crate::app_shell::outside_window::task_ends::TaskEnds;

/// Of somebody who waits. Then he only sits there, and says it again to whoever points at him.
const CARD_STANDS: Duration = Duration::from_secs(20);
const CARD_AGAIN: Duration = Duration::from_secs(8);
/// What asks nothing goes by itself.
const NEWS_STANDS: Duration = Duration::from_secs(14);
/// He climbs out before he says anything.
const COMES: Duration = Duration::from_secs(2);

/// For what the person lets him come.
#[derive(Debug, Clone, Copy)]
pub(super) struct Wants {
    pub(super) for_waits: bool,
    pub(super) for_failures: bool,
    /// For the end of work that took this long; none for no such end.
    pub(super) after_work: Option<Duration>,
}

/// The person and the screen now.
#[derive(Debug, Clone, Copy)]
pub(super) struct Surroundings {
    /// At Atlas, or at the panel.
    pub(super) is_person_looking: bool,
    /// No app fills the screen, and it is not locked.
    pub(super) is_in_sight: bool,
    pub(super) is_pointed_at: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Face {
    Quiet,
    Done,
    Working,
    Failed,
    Waiting,
}

#[derive(Debug)]
pub(super) struct Out {
    /// Another each time he comes.
    pub(super) number: u64,
    pub(super) call: Call,
    pub(super) is_long: bool,
    pub(super) has_card: bool,
    card_time: CardTime,
}

#[derive(Debug)]
pub(super) struct Outings {
    shown: Shown,
    calls: Calls,
    ends: TaskEnds,
    /// News he has not come out with yet, the last one alone.
    untold: Option<Call>,
    /// Ends the person has not seen, neither in Atlas nor in the panel.
    unseen_ends: BTreeSet<String>,
    /// `None` before the first look: what failed before it is old.
    seen_failures: Option<BTreeSet<String>>,
    out: Option<Out>,
    came: u64,
}

impl Outings {
    pub(super) fn new(shown: Shown) -> Self {
        Self {
            shown,
            calls: Calls::default(),
            ends: TaskEnds::default(),
            untold: None,
            unseen_ends: BTreeSet::new(),
            seen_failures: None,
            out: None,
            came: 0,
        }
    }

    pub(super) fn hears(
        &mut self,
        agents: Vec<AgentNow>,
        shown: Shown,
        wants: Wants,
        now: Instant,
    ) {
        self.ends.hears(agents, now);
        let failed = self.calls.follow(&shown, now);
        self.shown = shown;
        if wants.for_failures && failed.is_some() {
            self.untold = failed;
        }
        let failures = self.failures();
        let seen = self.seen_failures.get_or_insert_with(|| failures.clone());
        seen.retain(|one| failures.contains(one));
        self.untold
            .take_if(|call| call.why == Why::Failed && !failures.contains(&call.session.agent));
        let rests = &self.shown.idle;
        self.unseen_ends
            .retain(|end| rests.iter().any(|one| one.agent == *end));
    }

    /// Takes the moment: who ended, who waits long enough, and whether he has said what he came with.
    pub(super) fn goes_on(&mut self, now: Instant, around: Surroundings, wants: Wants) {
        self.takes_ends(now, wants);
        if around.is_person_looking {
            self.is_seen();
            self.untold = None;
            self.out = None;
        }
        let may_come = !around.is_person_looking && around.is_in_sight;
        if !may_come {
            // So that whoever comes back is not called at once.
            self.calls.call(&self.shown, now, true);
        }
        self.out = self
            .out
            .take()
            .and_then(|out| self.still(out, now, around, wants));
        if self.out.is_none() && may_come {
            let for_a_wait = wants
                .for_waits
                .then(|| self.calls.call(&self.shown, now, false));
            let call = for_a_wait.flatten().or_else(|| self.untold.take());
            self.out = call.map(|call| self.comes(call, now));
        }
    }

    fn takes_ends(&mut self, now: Instant, wants: Wants) {
        for end in self.ends.settled(now) {
            let session = self.shown.idle.iter().find(|one| one.agent == end.terminal);
            let Some(session) = session.cloned() else {
                continue;
            };
            self.unseen_ends.insert(end.terminal);
            let is_long = wants.after_work.is_some_and(|after| end.took >= after);
            let holds_a_failure = |call: &Call| call.why == Why::Failed;
            if is_long && !self.untold.as_ref().is_some_and(holds_a_failure) {
                self.untold = Some(Call {
                    session,
                    why: Why::Ended {
                        minutes: end.took.as_secs() / 60,
                    },
                    others: 0,
                });
            }
        }
    }

    fn comes(&mut self, call: Call, now: Instant) -> Out {
        self.came += 1;
        let stands = match call.why {
            Why::Waits(_) => CARD_STANDS,
            Why::Failed | Why::Ended { .. } => NEWS_STANDS,
        };
        Out {
            number: self.came,
            call,
            is_long: false,
            has_card: true,
            card_time: CardTime::begins(now, COMES + stands),
        }
    }

    /// Him as he is to stand now, or `None` once he has nothing more to do here.
    fn still(&self, mut out: Out, now: Instant, around: Surroundings, wants: Wants) -> Option<Out> {
        out.card_time.goes_on(
            now,
            Before {
                is_in_sight: around.is_in_sight,
                is_under_the_pointer: around.is_pointed_at,
            },
        );
        let has_told = out.card_time.is_over(now);
        if !matches!(out.call.why, Why::Waits(_)) {
            return (!has_told).then_some(out);
        }
        let call = self.calls.still(&self.shown, &out.call.session.agent);
        out.call = call.filter(|_| wants.for_waits)?;
        out.is_long = self
            .calls
            .long_at(&out.call.session)
            .is_some_and(|at| at <= now);
        out.has_card &= !has_told;
        if around.is_pointed_at && !out.has_card {
            out.has_card = true;
            out.card_time = CardTime::begins(now, CARD_AGAIN);
        }
        Some(out)
    }

    /// The person saw in Atlas or in the panel what ended and what failed.
    pub(super) fn is_seen(&mut self) {
        self.unseen_ends.clear();
        self.seen_failures = Some(self.failures());
    }

    /// The person sent him off, or went to what he came for. The task of whoever he was out for.
    pub(super) fn is_sent_back(&mut self) -> Option<OfTask> {
        self.out.take()?.call.session.task
    }

    pub(super) const fn out(&self) -> Option<&Out> {
        self.out.as_ref()
    }

    pub(super) const fn shown(&self) -> &Shown {
        &self.shown
    }

    /// Something has to be looked at each second, as macOS's word of a full screen has no like here.
    pub(super) const fn is_busy(&self) -> bool {
        self.out.is_some() || self.untold.is_some()
    }

    /// When to look again with nothing heard.
    pub(super) fn due_at(&self) -> Option<Instant> {
        let out = self.out.as_ref();
        let card = out.map(|out| out.card_time.until());
        let long = out.and_then(|out| self.calls.long_at(&out.call.session));
        let of_out = card
            .into_iter()
            .chain(long.filter(|_| out.is_some_and(|out| !out.is_long)));
        let calls = self.calls.due_at().filter(|_| out.is_none());
        of_out.chain(calls).chain(self.ends.due_at()).min()
    }

    pub(super) fn face(&self) -> Face {
        let seen = self.seen_failures.as_ref();
        let is_new = |one: &String| seen.is_some_and(|seen| !seen.contains(one));
        if !self.shown.waits.is_empty() {
            Face::Waiting
        } else if self.failures().iter().any(is_new) {
            Face::Failed
        } else if !self.shown.works.is_empty() {
            Face::Working
        } else if !self.unseen_ends.is_empty() {
            Face::Done
        } else {
            Face::Quiet
        }
    }

    fn failures(&self) -> BTreeSet<String> {
        let failed = |one: &&Session| one.state == State::Failed;
        let failures = self.shown.others.iter().filter(failed);
        failures.map(|one| one.agent.clone()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::app_shell::asks_of_tasks::{TaskDoing, TasksNow};
    use crate::app_shell::taskbar::tasks::Tasks;
    use crate::app_shell::taskbar::tasks::tests::{agent, at, request, task};

    const ALL: Wants = Wants {
        for_waits: true,
        for_failures: true,
        after_work: Some(Duration::from_mins(15)),
    };
    const ELSEWHERE: Surroundings = Surroundings {
        is_person_looking: false,
        is_in_sight: true,
        is_pointed_at: false,
    };
    const IN_ATLAS: Surroundings = Surroundings {
        is_person_looking: true,
        ..ELSEWHERE
    };
    const IN_A_FILM: Surroundings = Surroundings {
        is_in_sight: false,
        ..ELSEWHERE
    };
    const POINTING: Surroundings = Surroundings {
        is_pointed_at: true,
        ..ELSEWHERE
    };

    struct Desk {
        tasks: Tasks,
        outings: Outings,
        start: Instant,
    }

    impl Desk {
        fn new() -> Self {
            let mut tasks = Tasks::default();
            let nothing = tasks.shown(&TasksNow::default(), |_| None, at(0));
            Self {
                tasks,
                outings: Outings::new(nothing),
                start: Instant::now(),
            }
        }

        fn hears(&mut self, second: u64, agents: &[(&str, TaskDoing)], asks: &[&str]) {
            let now = TasksNow {
                requests: asks.iter().map(|id| request(id, 1)).collect(),
                agents: agents.iter().map(|(id, doing)| agent(id, *doing)).collect(),
            };
            let shown = self.tasks.shown(&now, |id| Some(task(id)), at(1));
            let moment = self.start + Duration::from_secs(second);
            self.outings.hears(now.agents, shown, ALL, moment);
        }

        /// For whom he is out, and whether he says it.
        fn sees(&mut self, second: u64, around: Surroundings) -> Option<(&str, bool)> {
            let moment = self.start + Duration::from_secs(second);
            self.outings.goes_on(moment, around, ALL);
            let out = self.outings.out()?;
            Some((&out.call.session.agent, out.has_card))
        }
    }

    use TaskDoing::{Asks, Failed, Finished, Works};

    #[test]
    fn he_comes_for_a_wait_of_half_a_minute_and_sits_until_it_is_answered() {
        let mut desk = Desk::new();
        desk.hears(0, &[("checkout", Asks)], &["checkout"]);
        assert_eq!(desk.sees(1, ELSEWHERE), None);
        assert_eq!(desk.outings.face(), Face::Waiting);
        assert_eq!(desk.sees(30, ELSEWHERE), Some(("checkout", true)));
        assert_eq!(desk.sees(51, ELSEWHERE), Some(("checkout", true)));
        assert_eq!(desk.sees(52, ELSEWHERE), Some(("checkout", false)));
        assert_eq!(desk.sees(3_000, ELSEWHERE), Some(("checkout", false)));
        assert!(desk.outings.out().is_some_and(|out| out.is_long));
        desk.hears(3_001, &[("checkout", Works)], &[]);
        assert_eq!(desk.sees(3_001, ELSEWHERE), None);
        assert_eq!(desk.outings.face(), Face::Working);
    }

    #[test]
    fn whoever_points_at_him_is_told_again() {
        let mut desk = Desk::new();
        desk.hears(0, &[("checkout", Asks)], &["checkout"]);
        desk.sees(30, ELSEWHERE);
        assert_eq!(desk.sees(60, ELSEWHERE), Some(("checkout", false)));
        assert_eq!(desk.sees(70, POINTING), Some(("checkout", true)));
        assert_eq!(desk.sees(77, ELSEWHERE), Some(("checkout", true)));
        assert_eq!(desk.sees(78, ELSEWHERE), Some(("checkout", false)));
    }

    #[test]
    fn sent_off_he_does_not_come_again_for_the_same_wait() {
        let mut desk = Desk::new();
        desk.hears(0, &[("checkout", Asks)], &["checkout"]);
        desk.sees(30, ELSEWHERE);
        let of = desk.outings.is_sent_back().map(|task| task.id);
        assert_eq!(of.as_deref(), Some("checkout"));
        assert_eq!(desk.sees(600, ELSEWHERE), None);
        assert_eq!(desk.outings.face(), Face::Waiting, "the icon still says so");
        assert_eq!(desk.outings.shown().waits.len(), 1, "and the panel");
    }

    #[test]
    fn he_comes_over_no_full_screen_and_not_over_atlas() {
        for around in [IN_ATLAS, IN_A_FILM] {
            let mut desk = Desk::new();
            desk.hears(0, &[("checkout", Asks)], &["checkout"]);
            assert_eq!(desk.sees(30, around), None);
            assert_eq!(desk.sees(89, ELSEWHERE), None);
            assert_eq!(desk.sees(90, ELSEWHERE), Some(("checkout", true)));
        }
    }

    #[test]
    fn a_failure_waits_for_the_film_to_end_and_is_told_once() {
        let mut desk = Desk::new();
        desk.hears(0, &[("prices", Works)], &[]);
        desk.hears(5, &[("prices", Failed)], &[]);
        assert_eq!(desk.sees(5, IN_A_FILM), None);
        assert_eq!(desk.outings.face(), Face::Failed);
        assert_eq!(desk.sees(900, ELSEWHERE), Some(("prices", true)));
        assert_eq!(desk.sees(915, ELSEWHERE), Some(("prices", true)));
        assert_eq!(desk.sees(916, ELSEWHERE), None);
        assert_eq!(desk.outings.face(), Face::Failed, "nobody has looked yet");
        desk.sees(917, IN_ATLAS);
        assert_eq!(desk.outings.face(), Face::Quiet);
    }

    #[test]
    fn what_failed_before_atlas_looked_is_old() {
        let mut desk = Desk::new();
        desk.hears(0, &[("prices", Failed)], &[]);
        assert_eq!(desk.sees(1, ELSEWHERE), None);
        assert_eq!(desk.outings.face(), Face::Quiet);
    }

    #[test]
    fn he_tells_of_the_end_of_long_work_alone_and_the_icon_of_any() {
        for (seconds, comes) in [(60, false), (20 * 60, true)] {
            let mut desk = Desk::new();
            desk.hears(0, &[("search", Works)], &[]);
            desk.hears(seconds, &[("search", Finished)], &[]);
            assert_eq!(desk.sees(seconds + 1, ELSEWHERE), None, "it may go on");
            let told = desk.sees(seconds + 3, ELSEWHERE).is_some();
            assert_eq!(told, comes, "after {seconds} s");
            assert_eq!(desk.outings.face(), Face::Done);
            desk.outings.is_seen();
            assert_eq!(desk.outings.face(), Face::Quiet);
        }
    }

    #[test]
    fn each_time_he_comes_has_a_number_of_its_own() {
        let mut desk = Desk::new();
        let mut number = |second: u64, one: &str| {
            desk.hears(second, &[(one, Asks)], &[one]);
            desk.sees(second + 30, ELSEWHERE);
            desk.outings.out().map(|out| out.number)
        };
        let first = number(0, "checkout");
        assert!(first.is_some());
        assert_ne!(first, number(60, "login"));
    }

    #[test]
    fn with_nothing_to_tell_nothing_is_timed() {
        let mut desk = Desk::new();
        desk.hears(0, &[("search", Works)], &[]);
        desk.sees(1, ELSEWHERE);
        assert!(!desk.outings.is_busy());
        assert_eq!(desk.outings.due_at(), None);
    }

    #[test]
    fn he_comes_for_nothing_the_person_switched_off() {
        let none = Wants {
            for_waits: false,
            for_failures: false,
            after_work: None,
        };
        let mut desk = Desk::new();
        desk.hears(0, &[("checkout", Asks)], &["checkout"]);
        let moment = desk.start + Duration::from_mins(2);
        desk.outings.goes_on(moment, ELSEWHERE, none);
        assert!(desk.outings.out().is_none());
    }
}
