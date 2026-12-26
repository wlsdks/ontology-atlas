//! The program that a conversation of a panel runs on, which stays the same as long as it is gone on with.

use agent_talk::program::TalkProgram;
use serde::{Deserialize, Serialize};

use crate::{CallsOfClaudeCode, CallsOfCodex, ReadsCalls};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ProgramOfTalk {
    /// Every line from before a talk could run on another one is of this.
    #[default]
    ClaudeCode,
    Codex,
}

impl ProgramOfTalk {
    pub(crate) const fn talks(self) -> &'static dyn TalkProgram {
        match self {
            Self::ClaudeCode => &agent_programs::ClaudeCode,
            Self::Codex => &agent_programs::Codex,
        }
    }

    pub(crate) const fn calls(self) -> &'static dyn ReadsCalls {
        match self {
            Self::ClaudeCode => &CallsOfClaudeCode,
            Self::Codex => &CallsOfCodex,
        }
    }
}
