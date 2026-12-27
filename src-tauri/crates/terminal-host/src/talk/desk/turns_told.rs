//! What whoever judges the calls hears of the turns, so that it can hold something open for as long as one runs
//! and no longer.

use std::sync::Arc;

use agent_talk::program::TalkProgram;
use agent_talk::{TurnLimit, WrittenBy};

use super::limits::Took;
use crate::judging::{JudgesCalls, OfATurn};
use crate::sending::squeezed;
use crate::talk::drawn_line::reads_as;

pub(super) struct TurnsTold {
    judge: Option<Arc<dyn JudgesCalls>>,
    /// The message the agent was started with, until it says one back.
    first: Option<(String, WrittenBy)>,
    /// What the open turn is held to.
    open: Option<TurnLimit>,
    /// Who wrote what came in since a call last ended. The agent begins with it once its turn is over, and tells
    /// nothing of that.
    waits: Option<Waits>,
    /// Until it rests: what it works on is kept from the judge, whatever joins.
    is_untold: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Waits {
    By(WrittenBy),
    /// One of them keeps its turn from the judge.
    Untold,
}

impl TurnsTold {
    pub(super) fn to(
        judge: Option<Arc<dyn JudgesCalls>>,
        first: Option<(&str, WrittenBy)>,
    ) -> Self {
        Self {
            judge,
            first: first.map(|(text, by)| (text.to_owned(), by)),
            open: None,
            waits: None,
            is_untold: false,
        }
    }

    pub(super) fn judge(&self) -> Option<Arc<dyn JudgesCalls>> {
        self.judge.clone()
    }

    /// The first message is not among those that wait to be said back.
    pub(super) fn of_the_first(
        &mut self,
        program: &dyn TalkProgram,
        text: &str,
        took: Took,
    ) -> Took {
        if took == Took::ItsOwn {
            return took;
        }
        match self.first.take() {
            Some((first, by))
                if took == Took::Words && reads_as(program, &squeezed(text), &first) =>
            {
                Took::Message(Some(by))
            }
            _ => took,
        }
    }

    /// The agent took something in. What `joins` a turn that runs leaves it open, since a call of it may wait for
    /// the person.
    pub(super) fn prompt(&mut self, took: Took, joins: bool, limit: TurnLimit) {
        let by = match took {
            Took::ItsOwn => return,
            Took::Words if joins => return,
            Took::Words => None,
            Took::Message(by) => by,
        };
        if joins {
            self.waits = Some(match (self.waits, by) {
                (Some(Waits::Untold), _) | (_, None) => Waits::Untold,
                (Some(Waits::By(WrittenBy::Person)), Some(_)) => Waits::By(WrittenBy::Person),
                (_, Some(by)) => Waits::By(by),
            });
        }
        self.is_untold = (joins && self.is_untold) || took == Took::Message(None);
        match by {
            None => self.is_over(),
            Some(_) if joins && (self.open.is_some() || self.is_untold) => {}
            Some(by) => self.begins(by, limit),
        }
    }

    /// What waited is a part of the turn that runs.
    pub(super) const fn call_ended(&mut self) {
        self.waits = None;
    }

    pub(super) fn rests(&mut self, goes_on: bool, limit: TurnLimit) {
        self.is_over();
        self.is_untold = self.waits == Some(Waits::Untold);
        if let (true, Some(Waits::By(by))) = (goes_on, self.waits.take()) {
            self.begins(by, limit);
        }
    }

    pub(super) fn is_held_to(&mut self, limit: TurnLimit) {
        if self.open.is_some_and(|held| held < limit) {
            self.open = Some(limit);
            self.tell(OfATurn::IsHeldTo(limit));
        }
    }

    pub(super) fn is_over(&mut self) {
        if self.open.take().is_some() {
            self.tell(OfATurn::IsOver);
        }
    }

    pub(super) fn the_run_ended(&mut self) {
        self.open = None;
        self.tell(OfATurn::TheRunEnded);
        self.judge = None;
    }

    fn begins(&mut self, by: WrittenBy, limit: TurnLimit) {
        self.open = Some(limit);
        self.tell(OfATurn::Begins { by, limit });
    }

    fn tell(&self, what: OfATurn) {
        if let Some(judge) = &self.judge {
            judge.hears_of_a_turn(what);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;

    use super::*;
    use crate::judging::{CallToJudge, Judged, KeepsTurns};
    use OfATurn::{Begins, IsOver};
    use TurnLimit::{AsksEachWrite, Follows};
    use WrittenBy::{App, Person};

    #[derive(Default)]
    struct Hears(Mutex<Vec<OfATurn>>);

    impl JudgesCalls for Hears {
        fn judge(&self, _: &CallToJudge<'_>, _: TurnLimit) -> Judged {
            unreachable!("no call is made")
        }

        fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
            None
        }

        fn hears_of_a_turn(&self, what: OfATurn) {
            self.0.lock().unwrap().push(what);
        }
    }

    fn told() -> (TurnsTold, impl Fn() -> Vec<OfATurn>) {
        let hears = Arc::new(Hears::default());
        let turns = TurnsTold::to(Some(Arc::<Hears>::clone(&hears) as _), None);
        (turns, move || std::mem::take(&mut *hears.0.lock().unwrap()))
    }

    const fn begins(by: WrittenBy, limit: TurnLimit) -> OfATurn {
        Begins { by, limit }
    }

    #[test]
    fn a_message_that_joins_leaves_the_turn_open_and_begins_one_where_it_still_waits_at_its_end() {
        let (mut turns, told) = told();
        turns.prompt(Took::Message(Some(Person)), false, Follows);
        assert_eq!(told(), [begins(Person, Follows)]);
        turns.prompt(Took::Message(Some(App)), true, Follows);
        assert_eq!(told(), [], "a call may wait for the person");
        turns.rests(true, AsksEachWrite);
        assert_eq!(told(), [IsOver, begins(App, AsksEachWrite)]);
        turns.prompt(Took::Message(Some(App)), true, Follows);
        turns.call_ended();
        turns.rests(false, Follows);
        assert_eq!(told(), [IsOver], "it was taken in while a call ended");
    }

    #[test]
    fn what_is_typed_in_the_terminal_and_what_the_agent_begins_has_no_turn() {
        let (mut turns, told) = told();
        for took in [Took::Words, Took::ItsOwn] {
            turns.prompt(took, false, Follows);
            turns.prompt(took, true, Follows);
            turns.rests(true, Follows);
        }
        assert_eq!(told(), []);
        turns.prompt(Took::ItsOwn, false, Follows);
        turns.prompt(Took::Message(Some(Person)), true, Follows);
        assert_eq!(told(), [begins(Person, Follows)]);
        turns.prompt(Took::Words, true, Follows);
        assert_eq!(told(), [], "it goes on with what the person asked for");
    }

    #[test]
    fn a_message_that_is_kept_from_the_judge_ends_the_turn_it_joins_and_no_other_opens_beside_it() {
        let (mut turns, told) = told();
        turns.prompt(Took::Message(Some(Person)), false, Follows);
        turns.prompt(Took::Message(None), true, Follows);
        assert_eq!(told(), [begins(Person, Follows), IsOver]);
        turns.prompt(Took::Message(Some(Person)), true, Follows);
        turns.rests(true, Follows);
        turns.prompt(Took::Message(Some(Person)), true, Follows);
        assert_eq!(told(), [], "the one that is kept from it is worked on");
        turns.call_ended();
        turns.rests(false, Follows);
        turns.prompt(Took::Message(Some(Person)), false, Follows);
        assert_eq!(told(), [begins(Person, Follows)]);
    }

    #[test]
    fn a_stop_ends_the_turn_though_a_message_waits() {
        let (mut turns, told) = told();
        turns.prompt(Took::Message(Some(Person)), false, Follows);
        turns.prompt(Took::Message(Some(Person)), true, Follows);
        turns.is_over();
        turns.rests(false, Follows);
        assert_eq!(told(), [begins(Person, Follows), IsOver]);
        turns.the_run_ended();
        turns.prompt(Took::Message(Some(Person)), false, Follows);
        assert_eq!(told(), [OfATurn::TheRunEnded]);
    }
}
