use agent_talk::program::{AgentProgram, TalkProgram};
use serde::Deserialize;

use crate::{ClaudeCode, Codex};

/// The program the page asks about, by the name it has there.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tool {
    Claude,
    Codex,
}

impl Tool {
    pub fn program(self) -> &'static dyn AgentProgram {
        match self {
            Self::Claude => &ClaudeCode,
            Self::Codex => &Codex,
        }
    }

    pub fn talks(self) -> &'static dyn TalkProgram {
        match self {
            Self::Claude => &ClaudeCode,
            Self::Codex => &Codex,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The names `src/shared/lib/agent-accounts/agent-accounts-link.ts` writes.
    #[test]
    fn the_page_names_a_program_as_it_does_now() {
        let read = |name: &str| serde_json::from_str::<Tool>(name).unwrap();
        assert_eq!(read("\"codex\""), Tool::Codex);
        assert_eq!(read("\"claude\""), Tool::Claude);
    }
}
