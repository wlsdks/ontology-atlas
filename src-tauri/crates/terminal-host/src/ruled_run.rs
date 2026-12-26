//! A run of Claude Code whose rules, tools and servers Atlas names, as a panel opens one. Whoever opens it
//! says what it may do; no line of a shell, no flag and no text of a settings file comes from there but the
//! rules themselves, which are made in Rust as well.

use std::fmt;
use std::path::PathBuf;
use std::sync::Arc;

use agent_talk::{SessionName, TurnLimit};
use serde_json::{Map, Value};
use uuid::Uuid;

use crate::judging::JudgesCalls;

const LONGEST_MODEL_NAME: usize = 128;

/// Makes the rules of a run, each time for the folder that is the run's own. That one is named as it was made
/// and as it stands once links are followed. `None` where a rule cannot be written.
pub type RulesFor = Arc<dyn Fn(&[PathBuf]) -> Option<Map<String, Value>> + Send + Sync>;

#[derive(Clone)]
pub struct RuledRun {
    pub start: RuledStart,
    /// What Claude Code is given to answer. It is not empty.
    pub message: String,
    /// Beside what Claude Code tells its model of itself.
    pub instructions: Option<String>,
    /// What stands in its settings file, which goes over the person's own.
    pub rules: RulesFor,
    /// Beside those of the person's and of the folder's own files.
    pub servers: Servers,
    pub settings: Settings,
    pub tools: Tools,
    pub attaches: Attaches,
    pub mode: Mode,
    /// `None` for the one the person's settings name.
    pub model: Option<ModelName>,
    /// The name Atlas's own server has among `servers`.
    pub atlas_server: Option<String>,
    /// What the message is held to beside `rules`, and the id by which it is told of where it is held.
    pub limit: TurnLimit,
    pub message_id: Uuid,
    /// What all of the conversation is held to beside `rules`.
    pub limit_of_talk: TurnLimit,
    /// Is asked before each call. `None` leaves every call to `rules` and to Claude Code.
    pub judge: Option<Arc<dyn JudgesCalls>>,
}

impl RuledRun {
    /// Whether the message is handed over only once the hooks are heard, which alone hold a limit: a run whose
    /// hooks are switched off would start on it with nothing to hold it.
    #[cfg(unix)]
    pub(crate) fn waits_to_be_heard(&self) -> bool {
        self.limit.max(self.limit_of_talk) > TurnLimit::Follows
    }
}

#[derive(Clone)]
pub enum RuledStart {
    /// A conversation that begins under this id.
    Anew(Uuid),
    GoesOn(SessionName),
}

/// The servers of a run as Claude Code reads them, by their names. A token may stand in it, so it can be
/// printed by nothing.
#[derive(Clone, Default)]
pub struct Servers(pub Map<String, Value>);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Settings {
    /// Under the rules of the run stand the person's own and those of the folder.
    ThePersons,
    /// No other file is read: neither can let something go that the rules hold.
    TheRulesAlone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tools {
    TheUsual,
    None,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Attaches {
    /// Each file that an `@path` in the message names, before any call is judged.
    WhatIsNamed,
    Nothing,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// The one the person's settings name, or the conversation was in.
    ThePersons,
    Asks,
    AcceptsEdits,
    Plans,
    Auto,
}

/// The name of a model, of letters that no shell reads otherwise.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelName(String);

impl ModelName {
    pub fn read(name: &str) -> Option<Self> {
        let is_plain = |letter: u8| letter.is_ascii_alphanumeric() || b"-_.:/@[]".contains(&letter);
        let begins_well = name.bytes().next()?.is_ascii_alphanumeric();
        (begins_well && name.len() <= LONGEST_MODEL_NAME && name.bytes().all(is_plain))
            .then(|| Self(name.to_owned()))
    }

    #[cfg(unix)]
    pub(crate) fn as_str(&self) -> &str {
        &self.0
    }
}

/// Never the message, the instructions or a server.
impl fmt::Debug for RuledRun {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self.start {
            RuledStart::Anew(_) => "Ruled(Anew)",
            RuledStart::GoesOn(_) => "Ruled(GoesOn)",
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_model_is_named_by_nothing_a_shell_would_read_otherwise() {
        for name in [
            "opus",
            "claude-opus-5-6",
            "opus[1m]",
            "us.anthropic.claude-1:0",
        ] {
            assert!(ModelName::read(name).is_some(), "{name}");
        }
        for name in ["", "-p", "a b", "a'b", "a\"b", "$(id)", "a;b", "a\nb", "한"] {
            assert!(ModelName::read(name).is_none(), "{name}");
        }
    }
}
