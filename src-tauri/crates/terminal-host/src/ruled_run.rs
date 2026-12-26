//! A run of Claude Code whose rules, tools and servers Atlas names, as a panel opens one. Whoever opens it
//! says what it may do; no line of a shell, no flag and no text of a settings file comes from there but the
//! rules themselves, which are made in Rust as well.

use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use agent_talk::SessionName;
use serde_json::{Map, Value};
use uuid::Uuid;

const LONGEST_MODEL_NAME: usize = 128;

/// Makes the rules of a run, each time for the folder that is the run's own. That one is named as it was made
/// and as it stands once links are followed. `None` where a rule cannot be written.
pub type RulesFor = Arc<dyn Fn(&[PathBuf]) -> Option<Map<String, Value>> + Send + Sync>;

/// Whether a command is a plain lookup, asked with the folder the agent runs it in. A yes answers for the
/// person, so what is not known for certain is a no.
pub type LetsGo = Arc<dyn Fn(&str, &Path) -> bool + Send + Sync>;

#[derive(Clone)]
pub struct RuledRun {
    pub start: RuledStart,
    /// What Claude Code is given to answer. It is not empty.
    pub message: String,
    /// Beside what Claude Code tells its model of itself.
    pub instructions: Option<String>,
    /// What stands in its settings file, which goes over the person's own.
    pub rules: RulesFor,
    /// The only ones it has: those of the person's and of the folder's own files are left out.
    pub servers: Servers,
    pub tools: Tools,
    pub settings: OwnSettings,
    pub mode: Mode,
    /// `None` for the one the person's settings name.
    pub model: Option<ModelName>,
    /// The name Atlas's own server has among `servers`.
    pub atlas_server: Option<String>,
    /// `None` leaves every question to the person.
    pub lets_go: Option<LetsGo>,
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
pub enum Tools {
    TheUsual,
    None,
}

/// Whether the settings of the person and of the folder are read beside the rules.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OwnSettings {
    AreRead,
    AreLeftOut,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Asks,
    Plans,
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
