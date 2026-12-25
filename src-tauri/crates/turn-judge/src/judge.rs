use atlas_contract::Why;

use crate::built_in::BuiltInCall;
use crate::facts::{
    AgentRuns, CardSlot, Copies, Fact, JudgeFacts, Placed, TurnRemovals, Undo, now,
};
use crate::hosted::{HostedCall, Review};
use crate::mandate::{Mandate, StartedBy, Within};
use crate::question::{Choice, Chosen, Question};
use crate::verdict::{Allowed, Because, JudgedAllow, ReadIn, Refusal, Verdict, WithUndo};

/// Concept files one turn may remove without a card. A turn that followed words planted in a note
/// could empty a vault, so the next removal waits on one card that lists them all.
pub const REMOVALS_WITHOUT_CARD: u32 = 5;

/// What an agent asks to do.
#[derive(Debug, Clone, Copy)]
pub enum Call<'a> {
    /// Through the permission question of its own program.
    Hosted(HostedCall<'a>),
    /// Of the tool server, in a turn Atlas runs itself.
    BuiltIn(BuiltInCall<'a>),
    /// One of the app's own reads, which the turn may be offered as a tool, by its name.
    TurnRead(&'a str),
}

#[derive(Debug, Clone, Copy)]
pub struct Request<'a> {
    pub question: Question<'a>,
    pub call: Call<'a>,
}

/// What a write that needs no card changes, before the turn is looked at.
pub(crate) struct Change {
    pub(crate) target: String,
    pub(crate) removes: Option<String>,
    /// The files the undo store must copy.
    pub(crate) copied: Vec<String>,
}

struct Ruled<'a> {
    allowed: Allowed,
    chosen: Chosen<'a>,
}

enum Stop {
    Held(Because),
    Refused(Refusal),
}

impl From<Because> for Stop {
    fn from(because: Because) -> Self {
        Self::Held(because)
    }
}

/// Whether `request` goes this one time, is refused or waits for the person. Without an open turn
/// there is no mandate, and nothing goes.
pub fn judge(mandate: Option<&Mandate>, request: &Request<'_>, facts: &JudgeFacts<'_>) -> Verdict {
    let Some(mandate) = mandate else {
        return outside_a_turn(&request.call);
    };
    match ruling(mandate, request, facts) {
        Ok(Ruled { allowed, chosen }) => {
            Verdict::Allow(JudgedAllow::under(mandate, chosen.into(), allowed))
        }
        Err(Stop::Refused(refusal)) => Verdict::Refuse(refusal),
        Err(Stop::Held(because)) if can_ask(mandate, facts) => Verdict::AskPerson(because),
        Err(Stop::Held(because)) => Verdict::Refuse(Refusal::NobodyToAsk(because)),
    }
}

/// The unknown fact the answer turns on, so that only what decides is read. `None` once no fact
/// that is still unknown could let the request go.
pub fn turns_on(mandate: &Mandate, request: &Request<'_>, facts: &JudgeFacts<'_>) -> Option<Fact> {
    match ruling(mandate, request, facts) {
        Err(Stop::Held(Because::Unknown { fact, .. })) => Some(fact),
        _ => None,
    }
}

const fn outside_a_turn(call: &Call<'_>) -> Verdict {
    match call {
        Call::Hosted(HostedCall {
            review: Review::OntologyWrite,
            ..
        })
        | Call::TurnRead(_) => Verdict::Refuse(Refusal::NoTurn),
        Call::Hosted(_) | Call::BuiltIn(_) => Verdict::AskPerson(Because::NoTurn),
    }
}

fn can_ask(mandate: &Mandate, facts: &JudgeFacts<'_>) -> bool {
    match mandate.started_by() {
        StartedBy::Person => true,
        StartedBy::Run => now(facts.card_slot) == Ok(CardSlot::Open),
    }
}

fn ruling<'a>(
    mandate: &Mandate,
    request: &Request<'a>,
    facts: &JudgeFacts<'_>,
) -> Result<Ruled<'a>, Stop> {
    let question = request.question;
    match &request.call {
        Call::Hosted(call) => hosted(mandate, question, call, facts),
        Call::BuiltIn(call) => built_in(mandate, question, call, facts),
        Call::TurnRead(tool) if mandate.offers(tool) => reads(question, ReadIn::OpenFolder),
        Call::TurnRead(_) => Err(Stop::Refused(Refusal::NotOffered)),
    }
}

fn hosted<'a>(
    mandate: &Mandate,
    question: Question<'a>,
    call: &HostedCall<'_>,
    facts: &JudgeFacts<'_>,
) -> Result<Ruled<'a>, Stop> {
    let folders = mandate.folders();
    if mandate.is_only(Within::Organization)
        && let Some(file) = call.changes_outside_the_organization(folders)
    {
        return Err(Stop::Refused(Refusal::OutsideItsPlace { file }));
    }
    let placed = match now(facts.place) {
        Ok(placed) => placed,
        Err(why) if call.turns_on_its_place() => return Err(unknown(Fact::Place, why)),
        Err(_) => Placed::Elsewhere,
    };
    if let Some(place) = call.reads_in(placed) {
        return reads(question, place);
    }
    if let Some(target) = call.fix_edit(placed) {
        mandate.may_change()?;
        if !mandate.is_only(Within::FixWorktree) {
            return Err(Because::OutsideItsPlace.into());
        }
        return Ok(Ruled {
            allowed: Allowed::EditsFix { target },
            chosen: question.choose(Choice::TheFirst)?,
        });
    }
    match now(facts.agent_runs) {
        Ok(AgentRuns::InTheVault) => {}
        Ok(AgentRuns::InAnotherFolder) => return Err(Because::AnotherFolder.into()),
        Err(why) => return Err(unknown(Fact::AgentRuns, why)),
    }
    changes(mandate, question, facts, call.change(folders, facts))
}

fn built_in<'a>(
    mandate: &Mandate,
    question: Question<'a>,
    call: &BuiltInCall<'_>,
    facts: &JudgeFacts<'_>,
) -> Result<Ruled<'a>, Stop> {
    if call.is_listed_as_a_read() {
        return if call.reads_opened_folders(mandate.folders()) {
            reads(question, ReadIn::OpenFolder)
        } else {
            Err(Stop::Refused(Refusal::OutsideOpenedFolders))
        };
    }
    if call.is_a_preview() {
        return Err(Because::Preview.into());
    }
    // It names a concept and no file, so nobody can tell whether that is one of the organization's.
    if mandate.is_only(Within::Organization) {
        return Err(Because::OutsideItsPlace.into());
    }
    let change = call.change(mandate.folders()).ok_or(Because::Rule);
    changes(mandate, question, facts, change)
}

fn reads(question: Question<'_>, place: ReadIn) -> Result<Ruled<'_>, Stop> {
    Ok(Ruled {
        allowed: Allowed::Reads { place },
        chosen: question.choose(Choice::TheFirst)?,
    })
}

/// What holds a write whichever road it came by: the turn first, then `ruled`, which the rule of its
/// tool says, then what the turn has done.
fn changes<'a>(
    mandate: &Mandate,
    question: Question<'a>,
    facts: &JudgeFacts<'_>,
    ruled: Result<Change, Because>,
) -> Result<Ruled<'a>, Stop> {
    mandate.may_change()?;
    let chosen = question.choose(Choice::TheOnlyOne)?;
    let missing_undo = match now(facts.undo) {
        Ok(Undo::Ready) => None,
        Ok(Undo::NotReady) => Some(None),
        Err(why) => Some(Some(why)),
    };
    if let Some(unknown) = missing_undo {
        let with_undo = if ruled.is_ok() {
            WithUndo::Applies
        } else {
            WithUndo::Waits
        };
        return Err(Because::UndoNotReady { unknown, with_undo }.into());
    }
    mandate.may_change_the_vault()?;
    let Change {
        target,
        removes,
        copied,
    } = ruled?;
    if !copied.is_empty() {
        match now(facts.copies) {
            Ok(Copies::EveryFile) => {}
            Ok(Copies::NotEvery) => return Err(Because::NotCopied.into()),
            Err(why) => return Err(unknown(Fact::Copies(copied), why)),
        }
    }
    if let Some(removes) = &removes {
        match now(facts.removals) {
            Ok(TurnRemovals::Counted { so_far }) if so_far >= REMOVALS_WITHOUT_CARD => {
                let removes = removes.clone();
                return Err(Because::OverBudget { target, removes }.into());
            }
            Ok(TurnRemovals::Counted { .. } | TurnRemovals::RestAllowed {}) => {}
            Err(why) => return Err(unknown(Fact::Removals, why)),
        }
    }
    Ok(Ruled {
        allowed: Allowed::Applies { target, removes },
        chosen,
    })
}

const fn unknown(fact: Fact, why: Why) -> Stop {
    Stop::Held(Because::Unknown { fact, why })
}
