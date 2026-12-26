//! Why a conversation did not open or a turn did not end well. The words are the page's.

use crate::protocol::client::CallFailure;
use agent_protocol::{ModeId, RpcError};
use atlas_contract::wire;

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum Trouble {
    /// The program's own error, whole: what kind it is can be read only from its words.
    Refused {
        error: RpcError,
    },
    TimedOut,
    NotWritten,
    /// It opened a conversation without a name.
    Unnamed,
    ProgramEnded,
    /// Every write is to ask, and what a file lets the program do without asking could not be read.
    AllowsUnknown,
    /// The program is not known to be in the mode it needs, so nothing was sent.
    ModeNotTaken {
        /// `None` for a program of which no mode is known to ask.
        mode: Option<ModeId>,
        advice: ModeAdvice,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum ModeAdvice {
    TryAgain,
    /// A new chat would fail the same way: only the setting that every write asks is left.
    ChangeTheSetting,
}

impl From<CallFailure> for Trouble {
    fn from(failure: CallFailure) -> Self {
        match failure {
            CallFailure::Refused(error) => Self::Refused { error },
            CallFailure::TimedOut => Self::TimedOut,
            CallFailure::NotWritten => Self::NotWritten,
            CallFailure::Unnamed => Self::Unnamed,
            CallFailure::Closed => Self::ProgramEnded,
        }
    }
}

/// The shortest failure sentence measured has 22 letters; a reply of one word could be in any error.
const SHORTEST_ECHO_LETTERS: usize = 16;

impl Trouble {
    /// Whether the agent's words only say this trouble again.
    pub(super) fn is_echoed_by(&self, said: &str) -> bool {
        let Self::Refused { error } = self else {
            return false;
        };
        let one_spaced = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
        let said = one_spaced(said);
        said.chars().count() >= SHORTEST_ECHO_LETTERS
            && one_spaced(error.json().text()).contains(&said)
    }
}
