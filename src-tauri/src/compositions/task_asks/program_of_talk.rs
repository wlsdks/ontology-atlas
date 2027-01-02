//! The program that a conversation of a panel runs on, which stays the same as long as it is gone on with.

use agent_programs::Tool;
use agent_talk::program::TalkProgram;
use serde::{Deserialize, Serialize};

use crate::ReadsCalls;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum ProgramOfTalk {
    /// Every line from before a talk could run on another one is of this.
    #[default]
    ClaudeCode,
    Codex,
}

impl ProgramOfTalk {
    /// By the word that starts it. `None` for one whose files and calls nothing here can read.
    pub(crate) fn called(command: &str) -> Option<Self> {
        Some(match Tool::called(command)? {
            Tool::Claude => Self::ClaudeCode,
            Tool::Codex => Self::Codex,
        })
    }

    const fn tool(self) -> Tool {
        match self {
            Self::ClaudeCode => Tool::Claude,
            Self::Codex => Tool::Codex,
        }
    }

    pub(crate) const fn talks(self) -> &'static dyn TalkProgram {
        self.tool().talks()
    }

    pub(crate) const fn calls(self) -> &'static dyn ReadsCalls {
        self.tool().calls()
    }
}
