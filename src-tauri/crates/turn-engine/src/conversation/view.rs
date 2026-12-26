//! What a conversation shows, as a fold of its changes: whoever takes a [`View`] and then every
//! [`Change`] after it holds exactly what the conversation holds.

use std::sync::Arc;

use super::cards::{AskId, Card, Closing};
use super::choices::Offers;
use super::rows::{RowChange, Rows};
use super::told::{Command, PlanProgress, Usage, WaitsFor};
use super::trouble::Trouble;
use super::turn::{TurnId, TurnOutcome, TurnStage};
use agent_protocol::{Json, ModeId, ModelId, SessionId, ToolCallId};
use atlas_contract::{Moment, wire};

#[derive(Debug, Clone, PartialEq)]
#[wire(output)]
pub enum Change {
    /// The agent's own name for the conversation, which outlives the program.
    Session {
        session: SessionId,
    },
    Phase {
        phase: Phase,
    },
    LastTurn {
        outcome: TurnOutcome,
    },
    Row {
        change: RowChange,
    },
    /// The whole of an answer whose row keeps no more than a preview, once and kept by nobody, for whoever
    /// watches a turn that said it wants them.
    LargeAnswer {
        call: ToolCallId,
        output: Json,
    },
    CardOpened {
        card: Arc<Card>,
    },
    /// What went without a card because not every write asks, once and kept by nobody, for whoever keeps
    /// the record of the write.
    AppliedUnasked {
        question: Arc<Card>,
    },
    CardClosed {
        card: AskId,
        how: Closing,
    },
    Plan {
        plan: Option<PlanProgress>,
    },
    Commands {
        commands: Vec<Command>,
    },
    Offers {
        offers: Offers,
    },
    Model {
        model: Option<ModelId>,
    },
    Mode {
        mode: Option<ModeId>,
    },
    Usage {
        usage: Usage,
    },
    WaitsFor {
        waits_for: WaitsFor,
    },
    Past {
        past: Past,
    },
}

#[derive(Debug, Clone, Default, PartialEq)]
#[wire(output)]
pub struct View {
    pub session: Option<SessionId>,
    pub phase: Phase,
    /// How the last turn ended.
    pub last_turn: Option<TurnOutcome>,
    pub rows: Rows,
    /// In the order they were asked.
    pub cards: Vec<Arc<Card>>,
    pub plan: Option<PlanProgress>,
    pub commands: Vec<Command>,
    pub offers: Offers,
    pub model: Option<ModelId>,
    pub mode: Option<ModeId>,
    pub usage: Usage,
    pub waits_for: WaitsFor,
    pub past: Past,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[wire(output)]
pub enum Phase {
    /// No program runs. The next request needs one.
    #[default]
    AtRest,
    Starting,
    Ready,
    Working {
        turn: TurnId,
        stage: TurnStage,
    },
    /// The last request failed; the program still runs and takes the next one.
    Failed {
        trouble: Trouble,
    },
    /// The program ended under it or never opened the conversation.
    Broken {
        trouble: Trouble,
    },
}

/// The folder's conversations, newest first.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[wire(output)]
pub enum Past {
    #[default]
    NotAsked,
    Listed {
        conversations: Vec<PastConversation>,
    },
    /// The program lists them and the list could not be read, which is not an empty one.
    Unreadable,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct PastConversation {
    pub session: SessionId,
    pub title: Option<String>,
    pub updated_at: Option<Moment>,
}

impl View {
    pub fn take(&mut self, change: &Change) {
        match change {
            Change::Session { session } => self.session = Some(session.clone()),
            Change::Phase { phase } => self.phase.clone_from(phase),
            Change::LastTurn { outcome } => self.last_turn = Some(outcome.clone()),
            Change::Row { change } => self.rows.take(change),
            Change::LargeAnswer { .. } | Change::AppliedUnasked { .. } => {}
            Change::CardOpened { card } => self.cards.push(Arc::clone(card)),
            Change::CardClosed { card, .. } => self.cards.retain(|open| open.id != *card),
            Change::Plan { plan } => self.plan = *plan,
            Change::Commands { commands } => self.commands.clone_from(commands),
            Change::Offers { offers } => self.offers.clone_from(offers),
            Change::Model { model } => self.model.clone_from(model),
            Change::Mode { mode } => self.mode.clone_from(mode),
            Change::Usage { usage } => self.usage.clone_from(usage),
            Change::WaitsFor { waits_for } => self.waits_for.clone_from(waits_for),
            Change::Past { past } => self.past.clone_from(past),
        }
    }
}
