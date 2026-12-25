//! What a conversation shows, as a fold of its changes: whoever takes a [`Shown`] and then every
//! [`Published`] after it holds exactly what the conversation holds.

use std::sync::Arc;

use super::cards::{AskId, Card, Closing};
use super::choices::Offers;
use super::rows::{RowChange, Rows};
use super::told::{PlanProgress, Usage, WaitsFor};
use super::trouble::Trouble;
use super::turn::{TurnId, TurnOutcome, TurnStage};
use crate::protocol::wire::{ModeId, ModelId, SessionId, SessionRow, SlashCommand};

/// How many changes came before, the one it stands on included.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct Position(pub u64);

/// One change, and the position it leads to.
#[derive(Debug, Clone, PartialEq)]
pub struct Published {
    pub position: Position,
    pub change: Change,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Change {
    /// The agent's own name for the conversation, which outlives the program.
    Session(SessionId),
    Phase(Phase),
    LastTurn(TurnOutcome),
    Row(RowChange),
    CardOpened(Arc<Card>),
    CardClosed {
        card: AskId,
        how: Closing,
    },
    Plan(Option<PlanProgress>),
    Commands(Vec<SlashCommand>),
    Offers(Offers),
    Model(Option<ModelId>),
    Mode(Option<ModeId>),
    Usage(Usage),
    WaitsFor(WaitsFor),
    Past(Past),
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct View {
    pub session: Option<SessionId>,
    pub phase: Phase,
    /// How the last turn ended.
    pub last_turn: Option<TurnOutcome>,
    pub rows: Rows,
    /// In the order they were asked.
    pub cards: Vec<Arc<Card>>,
    pub plan: Option<PlanProgress>,
    pub commands: Vec<SlashCommand>,
    pub offers: Offers,
    pub model: Option<ModelId>,
    pub mode: Option<ModeId>,
    pub usage: Usage,
    pub waits_for: WaitsFor,
    pub past: Past,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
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
    Failed(Trouble),
    /// The program ended under it or never opened the conversation.
    Broken(Trouble),
}

/// The folder's conversations, newest first.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum Past {
    #[default]
    NotAsked,
    Listed(Vec<SessionRow>),
    /// The program lists them and the list could not be read, which is not an empty one.
    Unreadable,
}

/// A view and the position it stands on.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Shown {
    pub position: Position,
    pub view: View,
}

/// What became of a change someone was given.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Followed {
    Taken,
    /// It is part of what they had already.
    Known,
    /// Changes before it are missing: they need a new [`Shown`].
    Missed,
}

impl Position {
    pub(super) const fn next(self) -> Self {
        Self(self.0 + 1)
    }
}

impl Shown {
    pub fn follow(&mut self, published: &Published) -> Followed {
        if published.position <= self.position {
            return Followed::Known;
        }
        if published.position != self.position.next() {
            return Followed::Missed;
        }
        self.position = published.position;
        self.view.take(&published.change);
        Followed::Taken
    }
}

impl View {
    fn take(&mut self, change: &Change) {
        match change {
            Change::Session(session) => self.session = Some(session.clone()),
            Change::Phase(phase) => self.phase.clone_from(phase),
            Change::LastTurn(outcome) => self.last_turn = Some(outcome.clone()),
            Change::Row(change) => self.rows.take(change),
            Change::CardOpened(card) => self.cards.push(Arc::clone(card)),
            Change::CardClosed { card, .. } => self.cards.retain(|open| open.id != *card),
            Change::Plan(plan) => self.plan = *plan,
            Change::Commands(commands) => self.commands.clone_from(commands),
            Change::Offers(offers) => self.offers.clone_from(offers),
            Change::Model(model) => self.model.clone_from(model),
            Change::Mode(mode) => self.mode.clone_from(mode),
            Change::Usage(usage) => self.usage.clone_from(usage),
            Change::WaitsFor(waits_for) => self.waits_for.clone_from(waits_for),
            Change::Past(past) => self.past.clone_from(past),
        }
    }
}
