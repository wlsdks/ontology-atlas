use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::Value;

use crate::{ConversationKey, Reach, Turn};

/// The first line of the answer to a call outside a turn, which never reaches `AnswersTurn`.
pub const NO_TURN: &str = "no_turn";
#[cfg(target_os = "macos")]
const NO_TURN_MEANS: &str = "No request of the person is open in this conversation, so nothing was done. \
     Wait for what they write next.";

/// The first line of the answer to a call that needed an allow of its own and had none.
#[cfg(target_os = "macos")]
const NOT_ALLOWED: &str = "not_allowed";
#[cfg(target_os = "macos")]
const NOT_ALLOWED_MEANS: &str = "The person wants to be asked before every write, and this call has no allow of \
     theirs, so nothing was done. Call the tool again yourself: they are asked then.";

/// One tool, as the agent is shown it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolSpec {
    pub name: &'static str,
    pub description: &'static str,
    /// A JSON Schema of the arguments.
    pub input_schema: Value,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolCall {
    pub name: String,
    /// As the agent sent them: nothing of them has been checked.
    pub arguments: Value,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToolAnswer {
    pub text: String,
    pub is_error: bool,
}

#[cfg(target_os = "macos")]
impl ToolAnswer {
    pub(crate) fn outside_a_turn() -> Self {
        Self {
            text: format!("{NO_TURN}\n{NO_TURN_MEANS}"),
            is_error: true,
        }
    }

    pub(crate) fn not_allowed() -> Self {
        Self {
            text: format!("{NOT_ALLOWED}\n{NOT_ALLOWED_MEANS}"),
            is_error: true,
        }
    }
}

/// A call the person, or what they set, allowed, as the agent asked for it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AllowedCall {
    /// The agent's own number of the call, which comes with it to the door.
    pub id: String,
    pub call: ToolCall,
    /// How far this one goes, within what its turn may.
    pub may: Reach,
}

/// Whether the agent has given up on a call. Every clone tells of the same call.
#[derive(Clone, Debug, Default)]
pub struct Cancelled(Arc<AtomicBool>);

impl Cancelled {
    pub fn cancel(&self) {
        self.0.store(true, Ordering::Release);
    }

    pub fn is_cancelled(&self) -> bool {
        self.0.load(Ordering::Acquire)
    }
}

/// What stands behind the door.
pub trait AnswersTurn: Send + Sync {
    fn tools(&self) -> Vec<ToolSpec>;
    /// May wait as long as the tools say, and ends early once it is cancelled.
    fn call(&self, turn: &Turn, call: ToolCall, cancelled: &Cancelled) -> ToolAnswer;
    /// Before the agent has its request, so also of a turn without a call. The agent waits for this, for
    /// `turn_over` and for `run_ended`, so each returns at once.
    fn turn_begins(&self, turn: &Turn);
    /// A call of the turn that was on its way may still arrive after it, and is cancelled by then.
    fn turn_over(&self, turn: &Turn);
    /// The agent of this conversation has ended, after its last turn. Another may go on with it.
    fn run_ended(&self, of: &ConversationKey);
    /// Something else tried this conversation's door.
    fn refused_another(&self, of: Option<&ConversationKey>);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_given_up_is_so_for_whoever_answers_it() {
        let told = Cancelled::default();
        let answers = told.clone();
        assert!(!answers.is_cancelled());
        told.cancel();
        assert!(answers.is_cancelled());
    }
}
