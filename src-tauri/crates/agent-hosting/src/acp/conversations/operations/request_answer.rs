use std::sync::Mutex;

use act_door::{Became, Claim, Cleared, OfferOf, Offered, Performs, PerformsProven, Record};
use agent_protocol::{OptionId, ToolCallId};
use atlas_contract::{
    Act, Budget, FailureClass, FailureCode, Halt, Operation, Text, lists_codes, wire,
};
use tauri::async_runtime::block_on;
use turn_engine::{
    AllowTaken, Answered, AskId, CallDoes, Delivery, JudgedAnswer, PersonAnswer, Rest, Taken,
};
use turn_judge::Allowed;

use crate::acp::conversations::Conversations;
use crate::acp::conversations::held::{HeldConversation, ProgramSeen, locked};
use crate::acp::conversations::operations::agent_start::LONGEST_NAME;
use crate::acp::conversations::undo::Behind;

/// What an agent asks for, answered by the person's press or by the judge's proof.
pub(crate) struct RequestAnswer;

#[wire(input)]
pub(crate) struct RequestAnswerInput {
    conversation: Text<LONGEST_NAME>,
    card: u32,
    /// One the card offers; null refuses, also where the program offers no such answer.
    option: Option<Text<LONGEST_NAME>>,
    /// Whether the turn's later removals go without a card too.
    allows_later_removals: bool,
}

pub(crate) struct RequestAnswerTarget {
    conversation: String,
    answer: Answer,
}

enum Answer {
    OfThePerson(PersonAnswer),
    /// Taken by the one change it is good for.
    OfTheJudge(Box<Mutex<Option<JudgedAnswer>>>),
}

#[derive(PartialEq, Eq)]
pub(crate) struct RequestAnswerSeen {
    /// `None` where the conversation is gone, which its `look` refuses.
    program: Option<ProgramSeen>,
    answers: Answers,
}

#[derive(PartialEq, Eq)]
enum Answers {
    /// This card is open. What it shows never changes.
    Card {
        id: AskId,
        /// Whether the answer lets the call go, by the options of the program.
        allows: bool,
    },
    /// The engine itself holds the proof against the question and the turn as they are.
    ProvenThere,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RequestAnswerFailure {
    ConversationGone,
    NotOpen,
    NotOffered,
    /// The turn may do less than when it was judged, so it is judged again.
    JudgedAgain,
    /// Its undo is gone since it was judged, so a person decides.
    NotUndoable,
}

#[lists_codes]
impl FailureCode for RequestAnswerFailure {
    fn code(&self) -> &'static str {
        match self {
            Self::ConversationGone => "request-conversation-gone",
            Self::NotOpen => "request-not-open",
            Self::NotOffered => "request-not-offered",
            Self::JudgedAgain => "request-judged-again",
            Self::NotUndoable => "request-not-undoable",
        }
    }

    fn class(&self) -> FailureClass {
        match self {
            Self::ConversationGone | Self::NotOpen | Self::JudgedAgain | Self::NotUndoable => {
                FailureClass::Changed
            }
            Self::NotOffered => FailureClass::Invalid,
        }
    }
}

impl Operation for RequestAnswer {
    const NAME: &'static str = "request_answer";
    const SUMMARY: &'static str = "Answers what an agent asks before a tool call.";
}

impl Act for RequestAnswer {
    type Input = RequestAnswerInput;
    type Shown = ();
    type Did = ();
    type Failure = RequestAnswerFailure;
}

const fn word_of(allowed: &Allowed) -> &'static str {
    match allowed {
        Allowed::Reads { .. } => "reads",
        Allowed::EditsFix { .. } => "edits-fix",
        Allowed::Applies { .. } => "applies",
    }
}

/// A call that may write waits until what others changed before it is a step of the undo of its own.
fn before_it_writes(conversation: &HeldConversation, call: Option<&ToolCallId>) -> Behind {
    let call = call.map(|call| call.as_str().to_string());
    block_on(conversation.undo.before_write(call))
}

impl Performs<RequestAnswer> for Conversations {
    type Target = RequestAnswerTarget;
    type Seen = RequestAnswerSeen;

    fn offer(&self, input: RequestAnswerInput, _: &Budget) -> OfferOf<RequestAnswer, Self> {
        let answer = PersonAnswer {
            ask: AskId::told(input.card),
            option: input.option.map(|option| OptionId::new(option.as_str())),
            rest: if input.allows_later_removals {
                Rest::Allowed
            } else {
                Rest::Asks
            },
        };
        let target = RequestAnswerTarget {
            conversation: input.conversation.as_str().to_string(),
            answer: Answer::OfThePerson(answer),
        };
        let seen = Performs::<RequestAnswer>::look(self, &target).map_err(Halt::Refused)?;
        Ok(Offered {
            shown: (),
            targets: vec![(target, seen)],
        })
    }

    fn look(
        &self,
        target: &RequestAnswerTarget,
    ) -> Result<RequestAnswerSeen, RequestAnswerFailure> {
        let conversation = self.get(&target.conversation);
        let conversation = conversation.ok_or(RequestAnswerFailure::ConversationGone)?;
        let answers = match &target.answer {
            Answer::OfTheJudge(_) => Answers::ProvenThere,
            Answer::OfThePerson(answer) => {
                let card = conversation.card(answer.ask);
                let card = card.ok_or(RequestAnswerFailure::NotOpen)?;
                Answers::Card {
                    id: card.id,
                    allows: (answer.option.as_ref()).is_some_and(|option| card.allows_by(option)),
                }
            }
        };
        Ok(RequestAnswerSeen {
            program: Some(conversation.program_seen()),
            answers,
        })
    }

    /// Never the option itself, which is the program's own text.
    fn recorded(target: &RequestAnswerTarget, seen: &RequestAnswerSeen) -> Record {
        let program = seen.program.as_ref();
        let record = program.map_or_else(Record::default, |program| {
            program.recorded(&target.conversation)
        });
        match &target.answer {
            Answer::OfThePerson(_) => {
                let is_allow = matches!(seen.answers, Answers::Card { allows: true, .. });
                record.name("answer", if is_allow { "allow" } else { "not-allow" })
            }
            Answer::OfTheJudge(judged) => match &*locked(judged) {
                Some(judged) => record.name("allowed", word_of(judged.proof().allowed())),
                None => record,
            },
        }
    }

    fn perform(
        &self,
        cleared: Cleared<'_, RequestAnswerTarget, RequestAnswerSeen>,
    ) -> Became<(), RequestAnswerFailure> {
        let target = cleared.target();
        let Some(conversation) = self.get(&target.conversation) else {
            return Became::NotDone(RequestAnswerFailure::ConversationGone);
        };
        match &target.answer {
            Answer::OfThePerson(answer) => answered(&conversation, answer),
            Answer::OfTheJudge(judged) => {
                let judged = locked(judged).take();
                let judged = judged.ok_or(RequestAnswerFailure::NotOpen);
                judged.map_or_else(Became::NotDone, |judged| {
                    allowed(self, &conversation, judged)
                })
            }
        }
    }

    fn claims(targets: &[(RequestAnswerTarget, RequestAnswerSeen)]) -> Vec<Claim> {
        let names = targets.iter().map(|(target, _)| &target.conversation);
        names
            .map(|name| Claim::named("answers", name.as_str()))
            .collect()
    }
}

fn answered(
    conversation: &HeldConversation,
    answer: &PersonAnswer,
) -> Became<(), RequestAnswerFailure> {
    let Some(card) = conversation.card(answer.ask) else {
        return Became::NotDone(RequestAnswerFailure::NotOpen);
    };
    let allows = (answer.option.as_ref()).is_some_and(|option| card.allows_by(option));
    if allows && card.does != CallDoes::Reads {
        // The person was asked, so it goes on without an undo too.
        before_it_writes(conversation, card.call.as_ref());
    }
    let Ok(taken) = block_on(conversation.handle.answer(answer.clone())) else {
        return Became::NotDone(RequestAnswerFailure::ConversationGone);
    };
    match taken.answer {
        Answered::Taken => delivered(taken),
        Answered::NotOffered => Became::NotDone(RequestAnswerFailure::NotOffered),
        Answered::NotAsked | Answered::AlreadySo(_) | Answered::LeftToPerson => {
            Became::NotDone(RequestAnswerFailure::NotOpen)
        }
    }
}

fn allowed(
    conversations: &Conversations,
    conversation: &HeldConversation,
    judged: JudgedAnswer,
) -> Became<(), RequestAnswerFailure> {
    let needs_undo = match judged.proof().allowed() {
        Allowed::Reads { .. } => None,
        // Its worktree goes as a whole.
        Allowed::EditsFix { .. } => Some(false),
        Allowed::Applies { .. } => Some(true),
    };
    if let Some(needs_undo) = needs_undo {
        let behind = before_it_writes(conversation, judged.call());
        if needs_undo && behind == Behind::Nothing {
            return Became::NotDone(RequestAnswerFailure::NotUndoable);
        }
    }
    // The page keeps the record of a write that nobody was asked about, so one with no page to keep it asks.
    let has_no_record = needs_undo.is_some() && !conversations.has_a_page(conversation);
    if conversation.is_ending() || has_no_record {
        return Became::NotDone(RequestAnswerFailure::NotOpen);
    }
    let Ok(taken) = block_on(conversation.handle.allow(judged)) else {
        return Became::NotDone(RequestAnswerFailure::ConversationGone);
    };
    match taken.answer {
        AllowTaken::Sent => delivered(taken),
        AllowTaken::JudgedAgain => Became::NotDone(RequestAnswerFailure::JudgedAgain),
        AllowTaken::NotSent(_) => Became::NotDone(RequestAnswerFailure::NotOpen),
    }
}

fn delivered<T>(answer: Taken<T>) -> Became<(), RequestAnswerFailure> {
    match block_on(answer.delivery()) {
        Delivery::Reached => Became::Done(()),
        Delivery::NotSent => Became::NotDone(RequestAnswerFailure::NotOpen),
        Delivery::Unknown => Became::Unknown,
    }
}

impl PerformsProven<RequestAnswer> for Conversations {
    type Proof = JudgedAnswer;

    fn proven(&self, judged: JudgedAnswer) -> (RequestAnswerTarget, RequestAnswerSeen) {
        let held = self.get(judged.conversation());
        let seen = RequestAnswerSeen {
            program: held.map(|held| held.program_seen()),
            answers: Answers::ProvenThere,
        };
        let target = RequestAnswerTarget {
            conversation: judged.conversation().to_string(),
            answer: Answer::OfTheJudge(Box::new(Mutex::new(Some(judged)))),
        };
        (target, seen)
    }
}
