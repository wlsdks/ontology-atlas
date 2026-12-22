//! The last 15 minutes of steps of every session and subagent, answered as what changed since the
//! page's last ask.

use std::path::Path;

use serde::Serialize;

use super::agent_sessions::plain_text::PlainText;
use super::command_line::StepKind;
use super::tracked_files::Act;

/// One hand: a session's lead (`subagent: None`) or a subagent by its number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HandKey {
    pub(crate) pid: u32,
    pub(crate) subagent: Option<u32>,
}

/// A tracked file a step certainly opened.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepFile {
    pub(crate) worktree_id: String,
    /// Relative to that worktree, in Git's `/` spelling.
    pub(crate) path: String,
    pub(crate) act: Act,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for StepFile {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("StepFile")
            .field("act", &self.act)
            .finish_non_exhaustive()
    }
}

/// `StepLine` without `full`: a trail never carries a whole command.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrailLine {
    pub(crate) words: Vec<String>,
    pub(crate) description: Option<PlainText>,
    pub(crate) script_lines: Option<u32>,
    pub(crate) kind: Option<StepKind>,
}

/// Says how much of the line there is, never what it holds.
impl std::fmt::Debug for TrailLine {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("TrailLine")
            .field("words", &self.words.len())
            .field("kind", &self.kind)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct TrailStep {
    /// Record order in its hand, stable; an earlier stretch read later takes lower, also negative,
    /// numbers.
    pub(crate) seq: i64,
    pub(crate) tool: PlainText,
    pub(crate) line: TrailLine,
    pub(crate) started_at_ms: i64,
    pub(crate) ended_at_ms: Option<i64>,
    pub(crate) failed: bool,
    /// At most 20; empty when it named none, or none for certain, or it failed.
    pub(crate) files: Vec<StepFile>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepTrailHand {
    #[serde(flatten)]
    pub(crate) hand: HandKey,
    /// The hand's steps are complete from here. Moves back while the first reads go on, forward
    /// after a cut.
    pub(crate) known_since_ms: i64,
    /// Lowest `seq` still kept: the page drops every lower one.
    pub(crate) first_seq: i64,
    /// Oldest first. Those started or changed after `since`; all of them when the answer is whole.
    pub(crate) steps: Vec<TrailStep>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepTrailRead {
    pub(crate) serial: u64,
    /// `since` was not usable: replace everything held.
    pub(crate) whole: bool,
    /// Only hands with something new.
    pub(crate) hands: Vec<StepTrailHand>,
    /// Hands that left since `since`.
    pub(crate) gone: Vec<HandKey>,
}

/// A tracked file one hand opened, for the field's lights.
#[expect(dead_code, reason = "the field's lights are still a stub")]
#[derive(Clone, PartialEq, Eq)]
pub(super) struct OpenedFile {
    pub(super) worktree_id: String,
    pub(super) path: String,
    pub(super) pid: u32,
    pub(super) subagent: Option<u32>,
    pub(super) act: Act,
    pub(super) at_ms: i64,
}

/// Leaves out the names, so no log line, error or panic message can carry them.
impl std::fmt::Debug for OpenedFile {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("OpenedFile")
            .field("pid", &self.pid)
            .field("act", &self.act)
            .finish_non_exhaustive()
    }
}

/// Newest first, the last 15 minutes; empty while steps are off. Reads memory only.
#[expect(dead_code, reason = "the field's lights are still a stub")]
pub(super) fn opened_files(_root: &Path) -> Vec<OpenedFile> {
    vec![]
}

/// What changed since the answer of serial `since`; `None` while steps are off or not asked for.
/// Reads memory only.
pub(super) fn read(_root: &Path, _since: Option<u64>) -> Option<StepTrailRead> {
    None
}
