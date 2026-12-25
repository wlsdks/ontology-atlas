//! The agent's questions: each is judged first, and one the judge leaves to a person is a card that
//! stays until it is answered, taken back, or its turn ends.

use agent_programs::Tool;
use atlas_contract::wire;
use std::sync::Arc;

use super::remark::{Refusal, Remark};
use super::turn::TurnId;
use crate::protocol::question::Question;
use agent_protocol::{Json, ModeId, OptionId, OptionKind, RequestId, ToolCallId};

/// A question by Atlas's own number: a program numbers its questions again each time it starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[wire(output)]
pub struct AskId(u32);

impl AskId {
    /// As the page was told it.
    pub const fn told(number: u32) -> Self {
        Self(number)
    }
}

/// A question for the judge, with what it was asked under.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Asked {
    pub id: AskId,
    /// `None` when no turn was open.
    pub turn: Option<TurnId>,
    pub mode: Option<ModeId>,
    pub question: Arc<Question>,
}

/// The judge's answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Judged {
    pub subject: Subject,
    pub does: CallDoes,
    pub ruling: Ruling,
}

/// What a row or a card calls the question's object.
#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct Subject {
    /// A file as its folder names it, or a tool.
    pub target: String,
    pub concept: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum CallDoes {
    Reads,
    Writes,
    Runs,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Ruling {
    Allow(AllowedBy),
    /// `None` where nobody is told, as for a question whose moment is over.
    Refuse(Option<Refusal>),
    AskPerson(AskBecause),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AllowedBy {
    /// It changes nothing, so it leaves no row.
    Reading,
    /// A rule of Atlas's own that judged this very request.
    Rule,
    /// Not every write asks. It still asks when that was switched meanwhile.
    Setting,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum AskBecause {
    Permission,
    /// The turn has removed as many concepts as go without a card: those, and this one.
    Removals {
        concepts: Vec<String>,
    },
}

/// A question a person answers.
#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct Card {
    pub id: AskId,
    pub turn: Option<TurnId>,
    /// The call it is about, where the program named one.
    pub call: Option<ToolCallId>,
    /// What the program sent, which may leave the arguments out where the program told of the call before.
    pub request: Option<Json>,
    /// The arguments that were judged and that an allow is for. The row of the call may say others by now.
    /// `None` where nobody can read them.
    pub arguments: Option<Json>,
    /// The files that were judged beside them.
    pub files: Vec<String>,
    /// The answers that let it go.
    pub allowing: Vec<OptionId>,
    /// The tool of a tool server, where the program told of the call before it asked.
    pub told_tool: Option<ToldTool>,
    pub subject: Subject,
    pub does: CallDoes,
    pub because: AskBecause,
}

impl Card {
    /// Whether `option` would let the call go, as the program states its options.
    pub fn allows_by(&self, option: &OptionId) -> bool {
        self.allowing.contains(option)
    }
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToldTool {
    pub server: String,
    pub tool: String,
}

impl ToldTool {
    pub(super) fn of(tool: &Tool) -> Option<Self> {
        let server = tool
            .server
            .clone()
            .filter(|_| tool.named_in.is_verified())?;
        let own = tool.name.strip_prefix(&format!("mcp__{server}__"))?;
        Some(Self {
            tool: own.to_string(),
            server,
        })
    }
}

/// How a question ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum Closing {
    Allowed,
    Refused,
    /// The turn was stopped, and the question answered `cancelled`.
    Stopped,
    TakenBack,
    TurnEnded,
    ProgramEnded,
}

/// What became of an answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Answered {
    Taken,
    /// Another answer, or the end of the question, came first.
    AlreadySo(Closing),
    /// The question does not offer this option, and stays open.
    NotOffered,
    /// The judge left it to a person already, and its card waits for them.
    LeftToPerson,
    /// No person was asked this, or not yet.
    NotAsked,
}

#[derive(Debug)]
pub(super) struct Ask {
    pub(super) id: AskId,
    pub(super) request: RequestId,
    pub(super) turn: Option<TurnId>,
    pub(super) state: AskState,
}

#[derive(Debug, Clone)]
pub(super) enum AskState {
    Judging(Arc<Question>),
    Open {
        question: Arc<Question>,
        card: Arc<Card>,
    },
    Closed(Closing),
}

impl Ask {
    pub(super) const fn is_open(&self) -> bool {
        !matches!(self.state, AskState::Closed(_))
    }
}

/// Every question of the conversation; one that is closed keeps only how.
#[derive(Debug, Default)]
pub(super) struct Asks(Vec<Ask>);

impl Asks {
    pub(super) fn add(
        &mut self,
        request: RequestId,
        turn: Option<TurnId>,
        question: Arc<Question>,
    ) -> AskId {
        let id = AskId(u32::try_from(self.0.len()).unwrap_or(u32::MAX));
        self.0.push(Ask {
            id,
            request,
            turn,
            state: AskState::Judging(question),
        });
        id
    }

    pub(super) fn get_mut(&mut self, id: AskId) -> Option<&mut Ask> {
        self.0.get_mut(id.0 as usize)
    }

    pub(super) fn state(&self, id: AskId) -> Option<&AskState> {
        Some(&self.0.get(id.0 as usize)?.state)
    }

    /// The open question the program knows by `request`. The last ones are the open ones.
    pub(super) fn open_by(&self, request: &RequestId) -> Option<AskId> {
        let ask = self
            .0
            .iter()
            .rfind(|ask| ask.is_open() && ask.request == *request);
        ask.map(|ask| ask.id)
    }

    pub(super) fn open_where(&self, holds: impl Fn(&Ask) -> bool) -> Vec<AskId> {
        let open = self.0.iter().filter(|ask| ask.is_open() && holds(ask));
        open.map(|ask| ask.id).collect()
    }
}

/// The option that allows this one call. Atlas never chooses one that allows more.
pub(super) fn allow_once(question: &Question, by: AllowedBy) -> Option<&OptionId> {
    let options = question.request.options.iter().flatten();
    let mut once = options.filter(|option| option.kind == OptionKind::AllowOnce);
    let first = once.next()?;
    // Of two, nobody can say which the setting means.
    let is_plain = by != AllowedBy::Setting || once.next().is_none();
    is_plain.then_some(&first.option_id)
}

pub(super) fn kind_of<'a>(question: &'a Question, option: &OptionId) -> Option<&'a OptionKind> {
    let mut options = question.request.options.iter().flatten();
    let chosen = options.find(|offered| offered.option_id == *option)?;
    Some(&chosen.kind)
}

impl AllowedBy {
    pub(super) fn remark(self, subject: &Subject) -> Option<Remark> {
        match self {
            Self::Reading => None,
            Self::Rule => Some(Remark::AllowedByRule {
                subject: subject.clone(),
            }),
            Self::Setting => Some(Remark::AppliedUnasked {
                subject: subject.clone(),
            }),
        }
    }
}
