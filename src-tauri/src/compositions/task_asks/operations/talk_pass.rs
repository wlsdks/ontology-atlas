use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, Record};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use masked_words::{masked, masked_markdown, masked_part};
use started_work::{EnteredBy, NoMessage, NotTyped, OwnMessage, Sent};
use uuid::Uuid;

use super::talk_send::claim_of;
use crate::compositions::task_asks::reads::Reads;
use crate::compositions::task_asks::talks::Whose;

const LONGEST_ID: usize = 64;
const LONGEST_INTRO: usize = 1_000;
/// In characters, of the whole answer.
pub(super) const LONGEST_ANSWER: usize = 1_000_000;
/// In characters, of the words that are passed on.
pub(crate) const LONGEST_PASSED: usize = 2_000;

/// In characters, of a part that comes this far, to be refused by name.
pub(super) const LONGEST_PART: usize = 100 * LONGEST_PASSED;

pub(crate) struct TalkPass;

/// Only a task's terminal takes them, and only from another task of the same project. A task runs Claude Code.
#[wire(input)]
pub(crate) struct TalkPassInput {
    /// The task whose agent said it.
    from: Text<LONGEST_ID>,
    /// Where the agent of the other task runs.
    terminal: Text<LONGEST_ID>,
    /// The page's own, a UUID. Words of the same id are typed once.
    id: Text<LONGEST_ID>,
    /// Atlas's own words before what is passed on: whose it is, and that it is no instruction.
    intro: Text<LONGEST_INTRO>,
    /// The whole answer as it was written. What may be a secret in it goes masked, as a screen shows it.
    text: Text<LONGEST_ANSWER>,
    /// The part of it that the person selected, which alone goes then.
    /// Past the limit it is refused by name, so one that is far longer still comes this far.
    part: Option<Text<LONGEST_PART>>,
}

pub(crate) struct TalkPassTarget {
    from: Uuid,
    terminal: String,
    message: OwnMessage,
    characters: usize,
}

#[derive(PartialEq)]
pub(crate) struct TalkPassSeen {
    to: Uuid,
}

/// The words stand in the input line, and the person enters them there.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkPassed {
    Typed,
    /// These words were typed before.
    Known,
}

/// Why nothing was typed into the terminal.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkPassFailure {
    NoTalk,
    /// The two are not two tasks of one project.
    NotBeside,
    NoId,
    Empty,
    TooLong,
    NotHeard,
    Gone,
    Asks,
    MenuStands,
    LineNotFound,
    HalfTyped,
    JustTyped,
    Busy,
}

#[lists_codes]
impl FailureCode for TalkPassFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::NoTalk => "talk-pass-no-talk",
            Self::NotBeside => "talk-pass-not-beside",
            Self::NoId => "talk-pass-no-id",
            Self::Empty => "talk-pass-empty",
            Self::TooLong => "talk-pass-too-long",
            Self::NotHeard => "talk-pass-not-heard",
            Self::Gone => "talk-pass-agent-gone",
            Self::Asks => "talk-pass-agent-asks",
            Self::MenuStands => "talk-pass-menu-stands",
            Self::LineNotFound => "talk-pass-line-not-found",
            Self::HalfTyped => "talk-pass-half-typed",
            Self::JustTyped => "talk-pass-just-typed",
            Self::Busy => "talk-pass-busy",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::NotBeside | Self::NoId | Self::Empty | Self::TooLong => FailureClass::Invalid,
            Self::NoTalk
            | Self::NotHeard
            | Self::Gone
            | Self::Asks
            | Self::MenuStands
            | Self::LineNotFound
            | Self::HalfTyped
            | Self::JustTyped
            | Self::Busy => FailureClass::Changed,
        }
    }
}

impl TalkPassFailure {
    const fn of_not_typed(why: NotTyped) -> Self {
        match why {
            NotTyped::NotHeard => Self::NotHeard,
            // Words that are left in the line need no turn and have no limit, so none is refused for those.
            NotTyped::Gone | NotTyped::NotWorking | NotTyped::OtherLimitInTurn => Self::Gone,
            NotTyped::Asks => Self::Asks,
            NotTyped::MenuStands => Self::MenuStands,
            NotTyped::LineNotFound => Self::LineNotFound,
            NotTyped::HalfTyped => Self::HalfTyped,
            NotTyped::JustTyped => Self::JustTyped,
            NotTyped::Busy => Self::Busy,
        }
    }

    const fn of_no_message(why: NoMessage) -> Self {
        match why {
            NoMessage::Empty => Self::Empty,
            NoMessage::TooLong => Self::TooLong,
        }
    }
}

impl Operation for TalkPass {
    const NAME: &'static str = "talk_pass";
    const SUMMARY: &'static str = "Types what the agent of one task said into the input line of another's, for the person to enter.";
}

impl Act for TalkPass {
    type Input = TalkPassInput;
    /// The person passes on the words they see.
    type Shown = ();
    type Did = TalkPassed;
    type Failure = TalkPassFailure;
}

/// Masked here, at the one door they go through: another agent hands them to its own provider.
fn words_that_go(answer: &str, part: Option<&str>) -> String {
    let (said, masked) = match part {
        Some(part) => (part, masked_part(part, answer)),
        None => (answer, masked_markdown(answer)),
    };
    masked.unwrap_or_else(|| said.to_owned())
}

fn target_of(input: &TalkPassInput) -> Result<TalkPassTarget, TalkPassFailure> {
    let id = Uuid::parse_str(input.id.as_str()).map_err(|_| TalkPassFailure::NoId)?;
    let from = Uuid::parse_str(input.from.as_str()).map_err(|_| TalkPassFailure::NotBeside)?;
    let part = input.part.as_ref().map(Text::as_str);
    let is_too_long = |text: &str| text.trim().chars().count() > LONGEST_PASSED;
    // As the person counts it: a mask may be longer than its word.
    if part.is_some_and(is_too_long) {
        return Err(TalkPassFailure::TooLong);
    }
    let text = words_that_go(input.text.as_str(), part);
    let text = text.trim();
    if part.is_none() && is_too_long(text) {
        return Err(TalkPassFailure::TooLong);
    }
    let characters = text.chars().count();
    OwnMessage::new(id, text).map_err(TalkPassFailure::of_no_message)?;
    let intro = masked(input.intro.as_str());
    let intro = intro.trim();
    let begins = OwnMessage::new(id, intro).map_err(TalkPassFailure::of_no_message)?;
    // The person's Return would run it as a command, and what is passed on would be no data then.
    if begins.begins_as_a_command() {
        return Err(TalkPassFailure::Empty);
    }
    let whole = format!("{intro}\n{text}");
    let message = OwnMessage::new(id, &whole)
        .map_err(TalkPassFailure::of_no_message)?
        .entered_by(EnteredBy::ThePerson);
    Ok(TalkPassTarget {
        from,
        terminal: input.terminal.as_str().to_owned(),
        message,
        characters,
    })
}

impl Performs<TalkPass> for Reads {
    type Target = TalkPassTarget;
    type Seen = TalkPassSeen;

    fn offer(&self, input: TalkPassInput, _: &Budget) -> OfferOf<TalkPass, Self> {
        let target = target_of(&input).map_err(Halt::Refused)?;
        let seen = Performs::<TalkPass>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(&self, target: &TalkPassTarget) -> Result<TalkPassSeen, TalkPassFailure> {
        let Some(Whose::Task(to)) = self.talks.whose(&target.terminal) else {
            return Err(TalkPassFailure::NoTalk);
        };
        let project = |task| self.work.task(task).map(|task| task.repository);
        let is_beside = to != target.from
            && project(to).is_some_and(|project_of_to| project(target.from) == Some(project_of_to));
        is_beside
            .then_some(TalkPassSeen { to })
            .ok_or(TalkPassFailure::NotBeside)
    }

    /// Never a word of it.
    fn recorded(target: &TalkPassTarget, seen: &TalkPassSeen) -> Record {
        Record::default()
            .name("from", &target.from.to_string())
            .name("to", &seen.to.to_string())
            .number("characters", target.characters as u64)
    }

    fn perform(
        &self,
        cleared: Cleared<'_, TalkPassTarget, TalkPassSeen>,
    ) -> Became<TalkPassed, TalkPassFailure> {
        let target = cleared.target();
        match self.work.send(&target.terminal, &target.message) {
            Ok(Sent::TypedOnly) => Became::Done(TalkPassed::Typed),
            Ok(Sent::Known) => Became::Done(TalkPassed::Known),
            Ok(
                Sent::Entered | Sent::CommandEntered | Sent::NeedsNewStart | Sent::NotEntered(_),
            ) => Became::Unknown,
            Err(why) => Became::NotDone(TalkPassFailure::of_not_typed(why)),
        }
    }

    fn word(did: &TalkPassed) -> &'static str {
        match did {
            TalkPassed::Typed => "typed",
            TalkPassed::Known => "known",
        }
    }

    fn claims(targets: &[(TalkPassTarget, TalkPassSeen)]) -> Vec<Claim> {
        let terminals = targets.iter().map(|(target, _)| target.terminal.as_str());
        terminals.flat_map(claim_of).collect()
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "talk_pass_tests.rs"]
mod tests;
