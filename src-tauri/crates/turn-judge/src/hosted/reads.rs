//! The reads that go without a card whatever the setting: a look inside the open folder, or into the
//! code folder connected to it.

use serde_json::Value;

use super::{HostedCall, RUN, Review};
use crate::facts::Placed;
use crate::file_filter::is_ordinary_filter;
use crate::opened_folders::{climbs, hides_a_character, is_relative, trimmed};
use crate::tool_table::{Arguments, ToolRule, rule_of};
use crate::verdict::ReadIn;

pub(super) const READ: &str = "read";
pub(super) const SEARCH: &str = "search";
/// A search of file text, whose `pattern` is an expression and names no file.
const TEXT_SEARCH: &str = "Grep";
/// What a shell tool takes. Any other argument could change what runs.
const SHELL_ARGUMENTS: [&str; 5] = [
    "command",
    "description",
    "cwd",
    "timeout",
    "run_in_background",
];

/// The command a shell request runs and where, when its arguments are the plain ones a rule can
/// judge: never a run in the background, nor an argument this does not know.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PlainCommand<'a> {
    pub command: &'a str,
    /// Where the agent's program says it runs. An earlier `cd` may have moved it.
    pub cwd: Option<&'a str>,
}

impl<'a> PlainCommand<'a> {
    pub fn of(kind: Option<&str>, arguments: &'a Arguments) -> Option<Self> {
        let is_known = |name: &String| SHELL_ARGUMENTS.contains(&name.as_str());
        let command = arguments.get("command")?.as_str()?;
        let is_plain = kind == Some(RUN)
            && !command.is_empty()
            && arguments.keys().all(is_known)
            && arguments.get("description").is_none_or(Value::is_string)
            && arguments.get("timeout").is_none_or(Value::is_number)
            && arguments
                .get("run_in_background")
                .is_none_or(|told| *told == Value::Bool(false));
        let cwd = match arguments.get("cwd") {
            None => None,
            Some(told) => Some(told.as_str()?),
        };
        is_plain.then_some(Self { command, cwd })
    }
}

impl HostedCall<'_> {
    pub(crate) fn reads_in(&self, placed: Placed) -> Option<ReadIn> {
        if self.review != Review::Permission {
            return None;
        }
        if self.writes_its_own_notes() {
            return Some(ReadIn::OpenFolder);
        }
        match placed {
            Placed::CodeFolder => self.looks_into_code().then_some(ReadIn::CodeFolder),
            _ => self
                .looks_into_the_open_folder(placed)
                .then_some(ReadIn::OpenFolder),
        }
    }

    /// They hold back nothing a person decides, so they go as a read does, wherever the work is. A turn
    /// that only reads writes none.
    pub(crate) fn writes_its_own_notes(&self) -> bool {
        let tool = self
            .atlas_tool()
            .filter(|_| !self.may_be_a_commands_words());
        tool.is_some_and(|tool| matches!(rule_of(tool), Some(ToolRule::OwnNotes)))
    }

    fn looks_into_the_open_folder(&self, placed: Placed) -> bool {
        let is_inside = matches!(placed, Placed::InVault | Placed::HiddenInVault);
        match self.atlas_tool() {
            Some(tool) => {
                !self.may_be_a_commands_words()
                    && matches!(rule_of(tool), Some(ToolRule::Reads))
                    && self
                        .path
                        .is_none_or(|path| is_inside || is_below_the_vault(path))
            }
            None => {
                matches!(self.kind, Some(READ | SEARCH))
                    && (is_inside || placed == Placed::FixWorktree)
                    && self.arguments_stay_on_the_path()
            }
        }
    }

    /// A search can take its folder from another argument than the judged path: a file search may use
    /// an absolute `pattern` as its root.
    fn arguments_stay_on_the_path(&self) -> bool {
        self.arguments.values().all(|told| {
            every_word(told, &|word| {
                Some(word) == self.path || (is_relative(word) && !climbs(word))
            })
        })
    }

    fn looks_into_code(&self) -> bool {
        if self.kind == Some(RUN) {
            return PlainCommand::of(self.kind, self.arguments).is_some();
        }
        let Some(path) = self.path.filter(|path| is_unpadded(path)) else {
            return false;
        };
        if self.tool.is_some_and(|tool| tool.starts_with("mcp__")) {
            return self
                .atlas_tool()
                .is_some_and(|tool| matches!(rule_of(tool), Some(ToolRule::Reads)));
        }
        match self.kind {
            Some(READ) => self.names_one_file(path),
            Some(SEARCH) => self.searches_below(path),
            _ => false,
        }
    }

    /// Every word in the arguments is the judged path, so the tool cannot open another file.
    fn names_one_file(&self, path: &str) -> bool {
        self.arguments.values().any(Value::is_string)
            && self
                .arguments
                .values()
                .all(|told| told.is_number() || told.as_str() == Some(path))
    }

    /// Every file filter stays below the judged folder and names no file the one-file rule asks about.
    fn searches_below(&self, path: &str) -> bool {
        self.arguments.iter().all(|(name, told)| match told {
            Value::Number(_) | Value::Bool(_) => true,
            Value::String(told) if told == path => true,
            Value::String(told) if hides_or_controls(told) => false,
            Value::String(_) if self.tool == Some(TEXT_SEARCH) && name == "pattern" => true,
            Value::String(told) => is_ordinary_filter(told),
            _ => false,
        })
    }
}

/// Whether every word in `told`, however deep in lists and objects, passes.
fn every_word(told: &Value, passes: &impl Fn(&str) -> bool) -> bool {
    match told {
        Value::String(word) => passes(word),
        Value::Array(rows) => rows.iter().all(|row| every_word(row, passes)),
        Value::Object(members) => members.values().all(|member| every_word(member, passes)),
        Value::Null | Value::Bool(_) | Value::Number(_) => true,
    }
}

/// Atlas's own server names a file from the vault down, so a relative path is inside by construction.
fn is_below_the_vault(path: &str) -> bool {
    is_unpadded(path) && is_relative(path) && !climbs(path)
}

fn is_unpadded(path: &str) -> bool {
    !path.is_empty() && path == trimmed(path) && !hides_or_controls(path)
}

fn hides_or_controls(text: &str) -> bool {
    text.contains(char::is_control) || hides_a_character(text)
}
