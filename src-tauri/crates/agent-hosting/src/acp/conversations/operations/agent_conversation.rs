use std::sync::atomic::Ordering;

use act_door::{Attached, Opens};
use agent_protocol::{ModeId, ModelId, SessionId};
use atlas_contract::{FailureClass, FailureCode, Operation, Stream, Text, lists_codes, wire};
use turn_engine::{Change, EndedEarly, Memory, Remembered, View};

use crate::acp::conversations::Conversations;
use crate::acp::conversations::operations::agent_start::LONGEST_NAME;

/// Lines a program said beside the protocol, of which the page shows the last.
const KEPT_BESIDE: usize = 20;
/// What a program does not bring back with a conversation, for the page to hand back.
const KEPT_REMEMBERED: usize = 200;

pub(crate) struct AgentConversation;

#[wire(input)]
pub(crate) struct AgentConversationInput {
    conversation: Text<LONGEST_NAME>,
}

/// A conversation as it is now, for whichever page asks.
#[wire(output)]
#[derive(Debug, Clone, Default)]
pub(crate) struct ConversationShown {
    pub(crate) view: View,
    /// The one it speaks to, or spoke to last.
    program: Option<ProgramShown>,
    /// Why the last start gave no program, as the code of whoever refused.
    not_started: Option<String>,
    /// Why a line did not reach the program.
    not_written: Option<String>,
    /// The last word on its first download.
    notice: Option<String>,
    /// What the program said beside the protocol, the last lines.
    beside: Vec<String>,
    /// For the next start.
    remembered: Vec<RememberedShown>,
    /// The model the person chose, if they did.
    kept_model: Option<ModelId>,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ProgramShown {
    pub(crate) session: String,
    pub(crate) pid: u32,
}

#[wire(output)]
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum RememberedShown {
    SeenMode {
        session: SessionId,
        mode: ModeId,
    },
    EndedEarly {
        session: SessionId,
        text: String,
        /// How many requests before it had the same words.
        repeat: u32,
        how: EndedEarly,
        /// Whether the agent had done anything for it.
        has_begun: bool,
    },
}

#[wire(output)]
#[derive(Debug, Clone)]
pub(crate) enum ConversationItem {
    Changed { change: Change },
    Program { program: ProgramShown },
    NotStarted { why: String },
    NotWritten { why: String },
    Notice { notice: String },
    Beside { line: String },
    Remembered { remembered: RememberedShown },
    ModelKept { model: ModelId },
}

impl RememberedShown {
    pub(crate) fn of(Remembered { session, what }: Remembered) -> Self {
        match what {
            Memory::SeenMode(mode) => Self::SeenMode { session, mode },
            Memory::EndedEarly(ended) => Self::EndedEarly {
                session,
                text: ended.text,
                repeat: u32::try_from(ended.repeat).unwrap_or(u32::MAX),
                how: ended.how,
                has_begun: ended.has_begun,
            },
        }
    }

    /// Whether `later` says the same thing anew.
    fn is_replaced_by(&self, later: &Self) -> bool {
        match (self, later) {
            (Self::SeenMode { session, .. }, Self::SeenMode { session: later, .. }) => {
                session == later
            }
            _ => self == later,
        }
    }
}

fn keep_last<T>(kept: &mut Vec<T>, one: T, most: usize) {
    if kept.len() == most {
        kept.remove(0);
    }
    kept.push(one);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct ConversationGone;

#[lists_codes]
impl FailureCode for ConversationGone {
    fn code(&self) -> &'static str {
        "conversation-gone"
    }

    fn class(&self) -> FailureClass {
        FailureClass::Changed
    }
}

impl Operation for AgentConversation {
    const NAME: &'static str = "agent_conversation";
    const SUMMARY: &'static str =
        "A conversation with an agent that the app holds, as it is now and as it goes on.";
}

impl Stream for AgentConversation {
    const NEVER_WAITS: &'static str = "it looks one conversation up in a map in memory";
    type Input = AgentConversationInput;
    type Snapshot = ConversationShown;
    type Item = ConversationItem;
    type Failure = ConversationGone;

    fn fold(present: &mut ConversationShown, item: ConversationItem) {
        match item {
            ConversationItem::Changed { change } => present.view.take(&change),
            ConversationItem::Program { program } => {
                present.program = Some(program);
                present.not_started = None;
                present.not_written = None;
                present.notice = None;
                present.beside.clear();
            }
            ConversationItem::NotStarted { why } => present.not_started = Some(why),
            ConversationItem::NotWritten { why } => present.not_written = Some(why),
            ConversationItem::Notice { notice } => present.notice = Some(notice),
            ConversationItem::Beside { line } => keep_last(&mut present.beside, line, KEPT_BESIDE),
            ConversationItem::Remembered { remembered } => {
                present
                    .remembered
                    .retain(|kept| !kept.is_replaced_by(&remembered));
                keep_last(&mut present.remembered, remembered, KEPT_REMEMBERED);
            }
            ConversationItem::ModelKept { model } => present.kept_model = Some(model),
        }
    }
}

impl Opens<AgentConversation> for Conversations {
    fn open(
        &self,
        asked: AgentConversationInput,
    ) -> Result<Attached<AgentConversation>, ConversationGone> {
        let conversation = self.get(asked.conversation.as_str());
        let conversation = conversation.ok_or(ConversationGone)?;
        let page = self.pages_of(&conversation.window);
        conversation.page.store(page, Ordering::Release);
        Ok(conversation.shown.attach())
    }
}
