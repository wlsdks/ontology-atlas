//! How a turn ends: nothing of it stays open, and an answer that is not whole says so.

use super::Conversation;
use super::calls::{CallPatch, Told};
use super::cards::Closing;
use super::effect::{Effect, Memory, Remembered};
use super::ended_early::{EndedRequest, since_last_request};
use super::remark::EndedEarly;
use super::rows::{RowBody, RowChange, RowId};
use super::trouble::Trouble;
use super::turn::TurnOutcome;
use super::view::{Change, Phase};

impl Conversation {
    /// The agent often says its failure in its own words too, and the trouble says it once.
    pub(super) fn drop_echo(&mut self, trouble: &Trouble) {
        let echo = self.view().rows.last().filter(|row| match &row.body {
            RowBody::Agent { text: said } => trouble.is_echoed_by(said),
            _ => false,
        });
        if let Some(row) = echo.map(|row| row.id) {
            self.publish(Change::Row {
                change: RowChange::Removed { row },
            });
        }
    }

    pub(super) fn end_turn(&mut self, outcome: TurnOutcome, phase: Phase) {
        let Some(turn) = self.turn.take() else { return };
        let outcome = if turn.is_stopping() {
            TurnOutcome::Stopped
        } else {
            outcome
        };
        // A card of an ended turn must not stay: its write would be allowed after the turn is over.
        for ask in self.asks.open_where(|ask| ask.turn == Some(turn.id)) {
            self.refuse_at_agent(ask, Closing::TurnEnded);
        }
        self.write_steps();
        if outcome == TurnOutcome::Stopped {
            self.interrupt_calls(Told::Live, turn.after);
        } else {
            self.allowed.forget_ended();
        }
        self.note_ended_early(&outcome, turn.is_with_agent());
        self.publish(Change::LastTurn {
            outcome: outcome.clone(),
        });
        self.publish(Change::Phase { phase });
        let turn = turn.id;
        self.effects.push_back(Effect::TurnEnded { turn, outcome });
    }

    /// Closes each call after `after` whose end the agent has not told.
    pub(super) fn interrupt_calls(&mut self, told: Told, after: RowId) {
        let rows = self.view().rows.iter();
        let open = rows.filter(|row| match &row.body {
            RowBody::Call { call } => call.told == told && row.id > after && call.state.is_open(),
            _ => false,
        });
        let open: Vec<RowId> = open.map(|row| row.id).collect();
        for row in open {
            let patch = CallPatch::interrupted();
            self.publish(Change::Row {
                change: RowChange::Call { row, patch },
            });
        }
    }

    fn note_ended_early(&mut self, outcome: &TurnOutcome, is_sent: bool) {
        let how = match outcome {
            TurnOutcome::Completed => return,
            TurnOutcome::Stopped => EndedEarly::Stopped,
            TurnOutcome::OnRefusal => EndedEarly::OnRefusal,
            TurnOutcome::CutShort { .. } | TurnOutcome::Failed { .. } => EndedEarly::Failed,
        };
        self.unmarked = Some(how);
        // The end of any other turn is told by `LastTurn` until something is asked again.
        if how == EndedEarly::OnRefusal {
            self.mark_ended_early();
        }
        // A request the agent never had is in no history of its own.
        let ended = EndedRequest::last_of(&self.view().rows, how).filter(|_| is_sent);
        if let Some((session, ended)) = self.view().session.clone().zip(ended) {
            self.remember(Remembered {
                session,
                what: Memory::EndedEarly(ended),
            });
        }
    }

    pub(super) fn mark_ended_early(&mut self) {
        let how = self.unmarked.take();
        let mark = how.and_then(|how| how.mark(false, since_last_request(&self.view().rows)));
        if let Some(mark) = mark {
            self.add_remark(mark);
        }
    }
}
