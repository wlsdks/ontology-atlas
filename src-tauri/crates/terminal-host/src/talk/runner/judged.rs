//! What was found of a call before it went, and whether its turn can be undone.

use agent_talk::{
    FirstQuestion, ItemKey, Said, SaidAt, StepState, TurnUndo, WhyHeldBack, WriteNote,
};

use super::{Runner, Stands};

impl Runner {
    /// No report follows on a call that was held back.
    pub(in crate::talk) fn judged(
        &mut self,
        at: SaidAt,
        call: &ItemKey,
        held_back: Option<WhyHeldBack>,
        notes: Vec<WriteNote>,
    ) {
        if !notes.is_empty() {
            let step = call.clone();
            self.say(at, Said::Noted { step, notes });
        }
        if let Some(why) = held_back {
            let step = call.clone();
            self.say(at, Said::HeldBack { step, why });
            self.step_over(at, call, StepState::Refused);
        }
    }

    /// Of the turn that ran at `at`.
    pub(in crate::talk) fn undo(&mut self, at: SaidAt, undo: TurnUndo) {
        if let Some(turn) = self.turn_at(at).map(|turn| turn.key.clone()) {
            self.say(at, Said::Undo { turn, undo });
        }
    }

    /// What its screen shows before any hook tells a thing.
    pub(in crate::talk) fn asks_first(&mut self, at: SaidAt, asks: Option<FirstQuestion>) {
        if self.stands == Stands::NotHeard {
            self.say(at, Said::AsksFirst(asks));
        }
    }

    pub(in crate::talk) fn at_its_line(&mut self, at: SaidAt) {
        if self.stands == Stands::NotHeard {
            self.say(at, Said::AtItsLine);
        }
    }

    /// The agent runs, and no hook of it ever told a thing.
    pub(in crate::talk) fn tells_nothing(&mut self, at: SaidAt) {
        if self.stands == Stands::NotHeard {
            self.say(at, Said::TellsNothing);
        }
    }
}
