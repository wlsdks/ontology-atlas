//! A question of the agent whose hook waits, until it is answered.

use std::sync::Arc;

use agent_talk::program::{Answering, Decision, TalkProgram};
use agent_talk::{Order, Wanted};
use serde_json::{Map, Value};

use crate::judging::CallLetGo;

/// A request whose hook waits: with leave for some of them goes all they came with.
pub(super) struct AnswerForm {
    /// Only of a choice or a plan, whose answer may need it.
    pub(super) input: Map<String, Value>,
    pub(super) what: Arc<Wanted>,
    /// What the program offered beside it, by the places the person was shown.
    pub(super) offered: Vec<Value>,
    /// The very call it is of, where that is known and its server is of this run alone.
    pub(super) call: Option<CallLetGo>,
    /// The name of the call it is of, where that is known.
    pub(super) asked: Option<String>,
}

impl AnswerForm {
    pub(super) fn of(input: Map<String, Value>, what: Arc<Wanted>, offered: Vec<Value>) -> Self {
        let needs_input = matches!(*what, Wanted::Choice { .. } | Wanted::Plan { .. });
        let input = if needs_input { input } else { Map::new() };
        Self {
            input,
            what,
            offered,
            call: None,
            asked: None,
        }
    }

    /// The line the hook prints, which the agent reads. None where the leave does not fit, or the program takes
    /// no such leave.
    pub(super) fn line<Noted>(
        &self,
        program: &dyn TalkProgram,
        order: &Order<Noted>,
    ) -> Option<String> {
        let decision = match order {
            Order::Refuse { reason, .. } => Decision::Refuse {
                reason: Some(reason.trim()).filter(|reason| !reason.is_empty()),
            },
            Order::LetGo { leave, .. } if self.what.fits(leave, self.offered.len()) => {
                Decision::LetGo(leave)
            }
            Order::LetGo { .. } => return None,
        };
        let asked = Answering {
            what: &self.what,
            input: &self.input,
            offered: &self.offered,
        };
        program.answer(&asked, decision).map(|line| line + "\n")
    }
}

#[cfg(test)]
mod tests;
