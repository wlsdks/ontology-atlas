//! What a run is started for, and what it is handed.

use std::path::Path;

use serde_json::{Map, Value};

use crate::TurnLimit;

const LONGEST_MODEL_NAME: usize = 128;

/// In the line of a ruled run, the folder with what it is handed.
pub const RULED_FOLDER: &str = "atlas_run";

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
    /// Nothing is named: a new conversation takes the one of the person's settings, and one that goes on the
    /// one it was in.
    ThePersons,
    Asks,
    AcceptsEdits,
    Plans,
    Auto,
    DeniesWhatWouldAsk,
    BypassesPermissions,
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

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// What of a ruled run stands in its call.
pub struct RuledWords<'a> {
    /// What [`TalkProgram::begins`](super::TalkProgram::begins) or `goes_on` said.
    pub starts: &'a str,
    pub mode: Mode,
    pub model: Option<&'a ModelName>,
    pub settings: Settings,
    pub tools: Tools,
    /// What it is held to beside its rules.
    pub limit: TurnLimit,
    pub attaches: Attaches,
    /// The name of Atlas's own server in the run.
    pub atlas_server: Option<&'a str>,
    pub files: FilesOfRun,
}

/// The names of the files in [`RULED_FOLDER`].
#[derive(Debug, Clone, Copy)]
pub struct FilesOfRun {
    pub settings: &'static str,
    pub servers: &'static str,
    /// `None` where the run brings none.
    pub instructions: Option<&'static str>,
}

/// What a hook is there for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HookWay {
    /// Its report is told on, and the program goes on.
    Says,
    /// It prints the person's answer, however late that comes.
    Asks,
    /// It holds a call until it was judged, for a few seconds at most.
    Judges,
}

/// What holds a program to a limit of the person's.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HoldsBy {
    /// The hooks of a run, from any moment on.
    ItsHooks,
    /// The words it is called with: a sandbox of its own, which stays as it is until it is called anew.
    ItsCall,
}

/// Whether each call waits until Atlas judged it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IsJudged {
    Yes,
    No,
}

/// The shell that reports, and what it is given: `-fc`, the script, a name for it, and then the three after
/// it. One that judges may be given one more: the words of a report that say its agent asks nobody by itself. The report comes on its input.
pub struct HookLine {
    pub shell: &'static str,
    pub script: &'static str,
    /// The folder of the run.
    pub folder: String,
    pub way: &'static str,
    /// What it prints to hold a call back where Atlas does not answer.
    pub refusal: String,
}

pub struct ToHandOver<'a> {
    /// What the run is held to, as the program's own settings say it.
    pub rules: Map<String, Value>,
    /// By [`TalkProgram::hooks`](super::TalkProgram::hooks).
    pub hooks: Option<&'a Map<String, Value>>,
    pub status_line: Option<StatusLineOf<'a>>,
    /// `None` where the run brings none of its own.
    pub servers: Option<&'a Map<String, Value>>,
}

/// A program that draws a line of the person's under its own has it write how much of the plan is used into
/// `figures`, as one line of words: `figures` and then used and reset time of five hours and of a week, `-` for
/// one that is not told; `none` where an answer came without them; `waiting` before the first answer.
pub struct StatusLineOf<'a> {
    pub figures: &'a Path,
    /// The folder of the account it opens on. `None` for the one below `home`.
    pub account: Option<&'a Path>,
    pub home: &'a Path,
    /// The command of the person's own line.
    pub own: Option<&'a str>,
}

pub struct Handed {
    /// The file its call names, in the form the program reads.
    pub settings: Vec<u8>,
    /// What [`FilesOfRun::servers`] beside it holds.
    pub servers: Option<Vec<u8>>,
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
