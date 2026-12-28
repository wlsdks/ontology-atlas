//! What each message and the whole conversation is held to, and which of it holds for the next call.

use agent_talk::program::TalkProgram;
use agent_talk::{RunsOn, TurnLimit, WrittenBy};
use uuid::Uuid;

use crate::sending::{HeldFrom, OwnMessage, is_the_command, squeezed};
use crate::talk::drawn_line::reads_as;

pub(super) struct Limits {
    program: &'static dyn TalkProgram,
    of_the_talk: TurnLimit,
    /// Of a program that is held by the words it is called with, so it changes only as that is called anew.
    called_with: Option<TurnLimit>,
    /// Of the message that is worked on, and once that is done until the next one: what it left running goes on.
    of_the_message: TurnLimit,
    given: Vec<Given>,
    works: bool,
    /// What the messages are held to that came in after a call last ended: the agent begins with them once
    /// it is done, and tells nothing of that.
    of_those_that_wait: Option<TurnLimit>,
}

/// A message of Atlas's that the agent did not say back yet.
struct Given {
    id: Uuid,
    text: String,
    limit: TurnLimit,
    by: Option<WrittenBy>,
    how: IsGiven,
}

/// What the agent took in.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Took {
    /// It wrote that itself.
    ItsOwn,
    /// Nothing that waited here to be said back.
    Words,
    /// A message of Atlas's, and who wrote it.
    Message(Option<WrittenBy>),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum IsGiven {
    /// It is being entered, and may be worked on though nothing tells of it.
    Now,
    /// As before, and a turn ended since.
    ATurnAgo,
    /// It may stand in the input line, where the person can enter it.
    LeftStanding,
    /// It may be said back in other words, or never.
    Command,
    /// The same, and it waits in the input line for the person to enter it.
    CommandLeft,
}

impl Limits {
    pub(super) fn of(
        program: &'static dyn TalkProgram,
        of_the_talk: TurnLimit,
        called_with: Option<TurnLimit>,
    ) -> Self {
        Self {
            program,
            of_the_talk,
            called_with,
            of_the_message: TurnLimit::default(),
            given: Vec::new(),
            works: false,
            of_those_that_wait: None,
        }
    }

    /// The next message is of the new limit in either case.
    pub(super) fn hold(&mut self, of_the_talk: TurnLimit) -> HeldFrom {
        self.of_the_talk = of_the_talk;
        if self.called_with.is_none_or(|held| of_the_talk <= held) {
            HeldFrom::Now
        } else {
            HeldFrom::ItsNextStart
        }
    }

    /// Whether a message with this limit can be given to the program as that runs. One that asks for less would
    /// find it held to more.
    pub(super) fn can_hold(&self, of_a_message: TurnLimit) -> bool {
        let asked = of_a_message.max(self.of_the_talk);
        self.called_with.is_none_or(|held| asked == held)
    }

    pub(super) fn give(&mut self, message: &OwnMessage) {
        let how = if message.is_a_command() {
            IsGiven::Command
        } else if message.is_for_the_shell() {
            IsGiven::CommandLeft
        } else {
            IsGiven::Now
        };
        self.given.push(Given {
            id: message.id,
            text: message.text.clone(),
            limit: message.limit,
            by: message.by,
            how,
        });
    }

    pub(super) fn take_back(&mut self, id: Uuid) {
        self.given.retain(|one| one.id != id);
    }

    pub(super) fn is_left_standing(&mut self, id: Uuid) {
        let mut given = self.given.iter_mut();
        if let Some(one) = given.find(|one| one.id == id) {
            one.how = IsGiven::LeftStanding;
        }
    }

    pub(super) fn line_is_clear(&mut self) {
        self.given.retain(|one| one.how != IsGiven::LeftStanding);
    }

    /// The agent took a message in, as it tells.
    pub(super) fn prompt(&mut self, text: &str) -> Took {
        if self.program.is_its_own_prompt(text) {
            self.works = true;
            return Took::ItsOwn;
        }
        let taken = self.taken(text);
        let (limit, took) = match taken {
            Some(one) => (one.limit, Took::Message(one.by)),
            None => (TurnLimit::default(), Took::Words),
        };
        if self.works {
            self.of_the_message = self.of_the_message.max(limit);
            self.of_those_that_wait = self.of_those_that_wait.max(Some(limit));
        } else {
            self.of_the_message = limit;
        }
        self.works = true;
        took
    }

    /// Whether the agent works on something, as far as it told.
    pub(super) const fn works(&self) -> bool {
        self.works
    }

    /// Of two that read the same, the stricter one. The commands before it are over, as the agent takes what it is
    /// given in turn. Where none reads the same it may be a command in other words, whose limit holds then and
    /// whose writer is not known.
    fn taken(&mut self, text: &str) -> Option<Given> {
        let words = squeezed(text);
        let reads = |one: &Given| {
            reads_as(self.program, &words, &one.text) || is_the_command(text, &one.text)
        };
        let is_a_command = |one: &Given| matches!(one.how, IsGiven::Command | IsGiven::CommandLeft);
        let strictest = |fits: &dyn Fn(&Given) -> bool| {
            let fitting = self.given.iter().enumerate().filter(|(_, one)| fits(one));
            let strictest = fitting.max_by_key(|(_, one)| (one.limit, one.by.is_none()));
            strictest.map(|(place, _)| place)
        };
        if let Some(place) = strictest(&reads) {
            let taken = self.given.remove(place);
            let mut at = 0;
            self.given.retain(|one| {
                at += 1;
                at > place || !is_a_command(one)
            });
            return Some(taken);
        }
        let place = strictest(&is_a_command)?;
        let by = None;
        Some(Given {
            by,
            ..self.given.remove(place)
        })
    }

    /// The agent takes what waits as a call of the conversation ends.
    pub(super) fn call_ended(&mut self) {
        self.of_those_that_wait = None;
    }

    pub(super) fn rests(&mut self, left_running: RunsOn) {
        let of_the_next = self.of_those_that_wait.take();
        self.works = of_the_next.is_some();
        if left_running == RunsOn::Nothing && self.given.is_empty() {
            self.of_the_message = of_the_next.unwrap_or_default();
        }
        for one in &mut self.given {
            one.how = match one.how {
                IsGiven::Now => IsGiven::ATurnAgo,
                IsGiven::ATurnAgo => IsGiven::LeftStanding,
                how => how,
            };
        }
    }

    /// What a call that comes now is held to.
    pub(super) fn now(&self) -> TurnLimit {
        let entered = self.given.iter();
        let entered =
            entered.filter(|one| !matches!(one.how, IsGiven::LeftStanding | IsGiven::CommandLeft));
        let entered = entered.map(|one| one.limit).max().unwrap_or_default();
        let called_with = self.called_with.unwrap_or_default();
        let of_the_talk = self.of_the_talk.max(called_with);
        of_the_talk.max(self.of_the_message).max(entered)
    }

    /// Whether one holds or may at any moment, for a hook that hears nothing of Atlas.
    pub(super) fn may_hold(&self) -> bool {
        let mut given = self.given.iter().map(|one| one.limit);
        self.now() > TurnLimit::Follows || given.any(|limit| limit > TurnLimit::Follows)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use TurnLimit::{AsksEachWrite, Follows, ReadsOnly};

    impl Default for Limits {
        fn default() -> Self {
            Self::of(&agent_programs::ClaudeCode, Follows, None)
        }
    }

    fn message(text: &str, limit: TurnLimit) -> OwnMessage {
        OwnMessage::new(Uuid::new_v4(), text)
            .unwrap()
            .held_to(limit)
    }

    #[test]
    fn a_limited_message_holds_until_the_next_one_and_no_longer() {
        let mut limits = Limits::default();
        limits.give(&message("look", ReadsOnly));
        assert_eq!(limits.now(), ReadsOnly);
        limits.prompt("look");
        limits.rests(RunsOn::MayBe);
        assert_eq!(limits.now(), ReadsOnly, "what it left running is held too");
        limits.prompt("typed by hand");
        assert_eq!((limits.now(), limits.may_hold()), (Follows, false));
    }

    #[test]
    fn a_message_that_leaves_nothing_running_holds_no_later_than_its_turn() {
        let mut limits = Limits::default();
        limits.give(&message("look", ReadsOnly));
        limits.prompt("look");
        limits.rests(RunsOn::Nothing);
        assert!(!limits.may_hold());
    }

    #[test]
    fn a_message_that_joins_a_turn_can_only_make_it_stricter() {
        let mut limits = Limits::default();
        limits.give(&message("look", ReadsOnly));
        limits.prompt("look");
        limits.prompt("and write");
        assert_eq!(limits.now(), ReadsOnly);
        limits.rests(RunsOn::Nothing);
        assert_eq!(
            limits.now(),
            Follows,
            "the second is worked on now, unheard, and nothing holds it"
        );
        limits.prompt("more");
        assert_eq!(limits.now(), Follows);
        limits.call_ended();
        limits.rests(RunsOn::MayBe);
        limits.prompt("then this");
        assert_eq!(limits.now(), Follows);
    }

    #[test]
    fn a_turn_that_ends_just_as_a_message_goes_in_does_not_take_its_limit_away() {
        let mut limits = Limits::default();
        limits.prompt("write");
        limits.give(&message("look", ReadsOnly));
        limits.rests(RunsOn::Nothing);
        assert_eq!(limits.now(), ReadsOnly);
        limits.prompt("look");
        assert_eq!(limits.now(), ReadsOnly);
    }

    #[test]
    fn words_that_were_left_standing_hold_once_the_person_enters_them() {
        let mut limits = Limits::default();
        let left = message("look", ReadsOnly);
        limits.give(&left);
        limits.is_left_standing(left.id);
        assert_eq!((limits.now(), limits.may_hold()), (Follows, true));
        limits.prompt("look");
        assert_eq!(limits.now(), ReadsOnly);
        let cleared = message("look again", ReadsOnly);
        limits.give(&cleared);
        limits.is_left_standing(cleared.id);
        limits.line_is_clear();
        limits.prompt("look again");
        assert_eq!(limits.now(), ReadsOnly, "it joined the one that runs");
        limits.call_ended();
        limits.rests(RunsOn::Nothing);
        assert!(!limits.may_hold());
    }

    #[test]
    fn a_command_holds_the_next_prompt_whatever_that_reads() {
        let mut limits = Limits::default();
        limits.give(&message("/look here", ReadsOnly));
        assert_eq!(limits.now(), ReadsOnly, "it was entered");
        limits.prompt("Look at what stands here.");
        assert_eq!(limits.now(), ReadsOnly);
        limits.rests(RunsOn::Nothing);
        limits.give(&message("!ls", ReadsOnly));
        assert_eq!((limits.now(), limits.may_hold()), (Follows, true));
    }

    #[test]
    fn a_command_of_which_nothing_came_leaves_nothing_to_the_message_behind_it() {
        let mut limits = Limits::default();
        let writer = Some(WrittenBy::Person);
        limits.give(&message("/model", AsksEachWrite).written_by(writer));
        limits.give(&message("write it", Follows));
        assert_eq!(limits.prompt("write it"), Took::Message(None));
        assert_eq!((limits.now(), limits.may_hold()), (Follows, false));
        limits.rests(RunsOn::Nothing);
        limits.give(&message("/model", Follows).written_by(writer));
        assert_eq!(limits.prompt("by hand"), Took::Message(None));
        assert_eq!(limits.prompt("again"), Took::Words);
        limits.give(&message("/rev", Follows).written_by(writer));
        assert_eq!(limits.prompt("/review"), Took::Message(writer));
    }

    #[test]
    fn what_claude_code_tells_itself_changes_no_limit() {
        let mut limits = Limits::default();
        limits.give(&message("look", ReadsOnly));
        limits.prompt("look");
        limits.rests(RunsOn::MayBe);
        limits.prompt("<task-notification>done</task-notification>");
        assert_eq!(limits.now(), ReadsOnly);
    }

    #[test]
    fn a_message_that_joins_a_turn_the_agent_began_itself_keeps_its_limit_to_the_end() {
        let mut limits = Limits::default();
        limits.prompt("<task-notification>done</task-notification>");
        limits.give(&message("look", ReadsOnly));
        limits.prompt("look");
        limits.rests(RunsOn::Nothing);
        assert_eq!(limits.now(), ReadsOnly, "it is worked on now, unheard");
    }

    #[test]
    fn the_limit_of_the_whole_talk_holds_beside_each_message() {
        let mut limits = Limits::of(&agent_programs::ClaudeCode, AsksEachWrite, None);
        limits.prompt("write");
        assert_eq!(limits.now(), AsksEachWrite);
        limits.give(&message("look", ReadsOnly));
        assert_eq!(limits.now(), ReadsOnly);
        limits.hold(Follows);
        limits.prompt("look");
        limits.call_ended();
        limits.rests(RunsOn::Nothing);
        assert_eq!(limits.now(), Follows);
    }

    #[test]
    fn a_program_that_is_held_by_its_call_takes_no_other_limit_until_it_is_called_anew() {
        let called =
            |of_the_talk, held| Limits::of(&agent_programs::Codex, of_the_talk, Some(held));
        let mut limits = called(Follows, ReadsOnly);
        limits.prompt("look");
        limits.rests(RunsOn::Nothing);
        assert_eq!((limits.now(), limits.may_hold()), (ReadsOnly, true));
        let taken =
            |limits: &Limits| [Follows, AsksEachWrite, ReadsOnly].map(|one| limits.can_hold(one));
        assert_eq!(taken(&limits), [false, false, true]);
        assert_eq!(
            limits.hold(AsksEachWrite),
            HeldFrom::Now,
            "it is held to more"
        );
        assert_eq!(limits.now(), ReadsOnly);
        assert_eq!(taken(&limits), [false, false, true]);
        limits.hold(ReadsOnly);
        assert_eq!(
            taken(&limits),
            [true, true, true],
            "the talk is held to it now"
        );
        let mut follows = called(Follows, Follows);
        assert_eq!(taken(&follows), [true, false, false]);
        for _ in 0..2 {
            assert_eq!(follows.hold(AsksEachWrite), HeldFrom::ItsNextStart);
        }
        assert_eq!(taken(&follows), [false; 3], "a new start is due");
        assert_eq!(follows.hold(Follows), HeldFrom::Now);
        assert_eq!(taken(&follows), [true, false, false]);
    }
}
