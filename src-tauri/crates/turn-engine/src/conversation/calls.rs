//! The row of a tool call.

use super::told::File;
use super::tool_output::CallOutput;
use super::visible::is_hidden;
use crate::limits::{CALLED_FILE_BYTES, CALLED_FILES};
use agent_protocol::{Json, Location, ToolCall, ToolCallId, ToolKind, ToolStatus};
use atlas_contract::{Count, wire};

/// A tool of a tool server keeps its machine name for a title: every reader of the row goes by it.
const OF_A_SERVER: &str = "mcp__";

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub struct CallRow {
    pub call: Option<ToolCallId>,
    pub title: String,
    pub kind: ToolKind,
    pub state: CallState,
    pub input: Option<Json>,
    /// The files the call says it touches: untrusted text, not files found.
    pub files: Vec<File>,
    pub output: Option<CallOutput>,
    pub told: Told,
}

/// Only a call told live is something to act on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[wire(output)]
pub enum Told {
    Live,
    InHistory,
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[wire(output)]
pub enum CallState {
    Pending,
    InProgress,
    Completed,
    Failed,
    /// Also a call the agent calls failed after the person stopped it: they did not see it fail.
    Cancelled,
    /// Its turn or its program ended first. What it did is unknown.
    Interrupted,
    /// In a word nobody has recorded.
    Other {
        word: String,
    },
}

/// What an update changed of a call; `None` is unchanged.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
#[wire(output)]
pub struct CallPatch {
    pub title: Option<String>,
    pub kind: Option<ToolKind>,
    pub state: Option<CallState>,
    pub input: Option<Json>,
    pub files: Option<Vec<File>>,
    pub output: Option<CallOutput>,
}

impl From<&ToolStatus> for CallState {
    fn from(status: &ToolStatus) -> Self {
        match status {
            ToolStatus::Pending => Self::Pending,
            ToolStatus::InProgress => Self::InProgress,
            ToolStatus::Completed => Self::Completed,
            ToolStatus::Failed => Self::Failed,
            ToolStatus::Cancelled => Self::Cancelled,
            ToolStatus::Unknown(word) => Self::Other { word: word.clone() },
        }
    }
}

impl CallState {
    /// Whether the agent has told how it ended.
    pub const fn is_over(&self) -> bool {
        matches!(self, Self::Completed | Self::Failed | Self::Cancelled)
    }

    pub(super) const fn is_open(&self) -> bool {
        !self.is_over() && !matches!(self, Self::Interrupted)
    }
}

impl CallRow {
    /// A call that arrives finished carries its answer here, and not in a later update.
    pub(super) fn read(told: Told, call: &ToolCall, name: Option<&str>) -> Self {
        Self {
            call: call.tool_call_id.clone(),
            title: title(call, name).unwrap_or_default().to_string(),
            kind: call.kind.clone().unwrap_or(ToolKind::Other),
            state: call.status.as_ref().map_or(CallState::Pending, Into::into),
            input: call.raw_input.clone(),
            files: call.locations.as_deref().map_or_default(files),
            output: call.raw_output.as_ref().and_then(CallOutput::keep),
            told,
        }
    }

    pub(super) fn take(&mut self, patch: &CallPatch) {
        let CallPatch {
            title,
            kind,
            state,
            input,
            files,
            output,
        } = patch.clone();
        replace(&mut self.title, title);
        replace(&mut self.kind, kind);
        replace(&mut self.state, state);
        replace(&mut self.files, files);
        self.input = input.or_else(|| self.input.take());
        self.output = output.or_else(|| self.output.take());
    }
}

impl CallPatch {
    /// What `call` says that `row` does not show yet: programs send a whole call again for each
    /// member that changed.
    pub(super) fn between(row: &CallRow, call: &ToolCall, name: Option<&str>) -> Self {
        let title = title(call, name).filter(|title| !title.is_empty() && *title != row.title);
        let input = call.raw_input.as_ref();
        let input = input.filter(|input| row.input.as_ref() != Some(*input));
        let output = call.raw_output.as_ref().and_then(CallOutput::keep);
        Self {
            title: title.map(ToString::to_string),
            kind: call.kind.clone().filter(|kind| *kind != row.kind),
            state: (call.status.as_ref().map(CallState::from)).filter(|state| *state != row.state),
            input: input.cloned(),
            files: (call.locations.as_deref().map(files)).filter(|files| *files != row.files),
            output: output.filter(|output| row.output.as_ref() != Some(output)),
        }
    }

    pub(super) fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    pub(super) fn interrupted() -> Box<Self> {
        Box::new(Self {
            state: Some(CallState::Interrupted),
            ..Self::default()
        })
    }
}

fn replace<T>(member: &mut T, changed: Option<T>) {
    if let Some(changed) = changed {
        *member = changed;
    }
}

fn title<'a>(call: &'a ToolCall, name: Option<&'a str>) -> Option<&'a str> {
    let name = name.or(call.name.as_deref()).map(str::trim);
    let of_a_server = name.filter(|name| name.starts_with(OF_A_SERVER));
    of_a_server.or(call.title.as_deref())
}

/// The files in the order sent, without a path that reads as another or is longer than a file's.
fn files(locations: &[Location]) -> Vec<File> {
    let is_plain = |path: &str| {
        !path.trim().is_empty() && path.len() <= CALLED_FILE_BYTES && !path.contains(is_hidden)
    };
    let plain = locations.iter().filter(|file| is_plain(&file.path));
    let files = plain.take(CALLED_FILES).map(|file| File {
        path: file.path.clone(),
        line: file.line.map(Count::of),
    });
    files.collect()
}
