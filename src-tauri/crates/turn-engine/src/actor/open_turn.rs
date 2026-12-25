use std::time::Instant;

use turn_judge::{Asking, Known, Mandate, TurnId as MandateOf, TurnRemovals, TurnStart, Undo};

use super::command::Rest;
use super::host::{TurnTerms, UndoTaken, WhatTurnDid};
use crate::conversation::TurnId;

/// The open turn, as far as its questions are judged by it.
#[derive(Debug)]
pub(super) struct OpenTurn {
    pub(super) id: TurnId,
    /// `None` when the program went on by itself and no turn came before: nothing goes unasked.
    pub(super) mandate: Option<Mandate>,
    undo: TurnUndo,
    /// The concepts it removed, in order.
    removed: Vec<String>,
    rest: Rest,
    pub(super) undo_told: UndoTold,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum TurnUndo {
    BeingTaken { until: Instant },
    Is(Undo),
}

/// Whether the conversation has said that writes ask for want of an undo.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum UndoTold {
    No,
    Yes,
}

/// The mandate a turn starts with.
pub(super) fn mandate_of(
    conversation: &str,
    turn: TurnId,
    terms: TurnTerms,
    asking: Asking,
) -> Mandate {
    let TurnTerms {
        started_by,
        folders,
        work,
        within,
        tools,
        wants_large_answers: _,
    } = terms;
    Mandate::new(TurnStart {
        turn: MandateOf {
            conversation: conversation.to_string(),
            turn: turn.to_string(),
        },
        started_by,
        folders,
        asking,
        work,
        within,
        tools,
    })
}

impl OpenTurn {
    pub(super) const fn new(id: TurnId, mandate: Option<Mandate>, undo_until: Instant) -> Self {
        Self {
            id,
            mandate,
            undo: TurnUndo::BeingTaken { until: undo_until },
            removed: Vec::new(),
            rest: Rest::Asks,
            undo_told: UndoTold::No,
        }
    }

    pub(super) const fn takes_its_undo(&self) -> bool {
        self.undo_deadline().is_some()
    }

    /// When the store has had its time to take the undo; `None` once it is known.
    pub(super) const fn undo_deadline(&self) -> Option<Instant> {
        match self.undo {
            TurnUndo::BeingTaken { until } => Some(until),
            TurnUndo::Is(_) => None,
        }
    }

    pub(super) const fn undo_taken(&mut self, taken: &UndoTaken) {
        self.undo = TurnUndo::Is(match taken {
            UndoTaken::Ready => Undo::Ready,
            UndoTaken::NotForThisTurn | UndoTaken::Unavailable { .. } => Undo::NotReady,
        });
    }

    pub(super) fn did(&self) -> WhatTurnDid {
        WhatTurnDid {
            undo: Known::Yes(match self.undo {
                TurnUndo::BeingTaken { .. } => Undo::NotReady,
                TurnUndo::Is(undo) => undo,
            }),
            removals: Known::Yes(match self.rest {
                Rest::Allowed => TurnRemovals::RestAllowed {},
                Rest::Asks => TurnRemovals::Counted {
                    so_far: u32::try_from(self.removed.len()).unwrap_or(u32::MAX),
                },
            }),
        }
    }

    /// What it removed, and `next`.
    pub(super) fn removals_with(&self, next: String) -> Vec<String> {
        self.removed.iter().cloned().chain([next]).collect()
    }

    pub(super) fn removes(&mut self, concept: String) {
        self.removed.push(concept);
    }

    pub(super) const fn allow_the_rest(&mut self) {
        self.rest = Rest::Allowed;
    }
}
