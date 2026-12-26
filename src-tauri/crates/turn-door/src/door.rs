use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use machine_calls::process_key::ProcessKey;

use crate::{AnswersTurn, Turn};

/// Opens a door for each agent process.
#[derive(Clone, Debug, Default)]
pub struct Door;

impl Door {
    /// One connection at a time: a second one is refused and told of. No door opens yet.
    pub fn open(&self, _tools: Arc<dyn AnswersTurn>) -> io::Result<OpenDoor> {
        Err(io::Error::from(io::ErrorKind::Unsupported))
    }
}

/// Closed on drop, which ends its turn.
#[derive(Debug)]
pub struct OpenDoor {
    socket: PathBuf,
}

impl OpenDoor {
    pub fn socket(&self) -> &Path {
        &self.socket
    }

    /// Until told, a connection waits 5 s, then is refused.
    pub fn belongs_to(&self, _root: ProcessKey) {}

    /// Before the request is written to the agent. The turn before it is over.
    pub fn turn_begins(&self, _turn: Turn) {}

    /// The agent has answered the request.
    pub fn turn_over(&self) {}
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Cancelled, ConversationKey, ToolAnswer, ToolCall, ToolSpec};

    struct Nothing;

    impl AnswersTurn for Nothing {
        fn tools(&self) -> Vec<ToolSpec> {
            Vec::new()
        }

        fn call(&self, _: &Turn, _: ToolCall, _: &Cancelled) -> ToolAnswer {
            ToolAnswer {
                text: String::new(),
                is_error: true,
            }
        }

        fn turn_begins(&self, _: &Turn) {}

        fn turn_over(&self, _: &Turn) {}

        fn refused_another(&self, _: Option<&ConversationKey>) {}
    }

    #[test]
    fn no_door_opens_before_one_is_built() {
        let refused = Door.open(Arc::new(Nothing)).expect_err("none opens");
        assert_eq!(refused.kind(), io::ErrorKind::Unsupported);
    }
}
