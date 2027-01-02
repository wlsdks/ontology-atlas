//! The last 15 minutes of steps of every session and subagent, answered as what changed since the
//! page's last ask. Each steps ask publishes what the session files said so far, so an answer
//! waits on no read and opens no file.

#[cfg(target_os = "macos")]
mod held;

use std::path::Path;
#[cfg(target_os = "macos")]
use std::sync::{Mutex, MutexGuard, PoisonError};

use serde::Serialize;

use crate::command_line::StepKind;
use agents_at_work::plain_text::PlainText;
#[cfg(all(test, target_os = "macos"))]
pub(crate) use held::Held;
#[cfg(target_os = "macos")]
pub(crate) use held::{KnownHand, KnownStep};

/// How far back steps are kept; a session's last eight and any still running stay past it.
#[cfg(target_os = "macos")]
pub(crate) const WINDOW_MS: i64 = 15 * 60 * 1000;

/// One hand: a session's lead (no `subagent`) or a subagent by its number.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct HandKey {
    pub(crate) pid: u32,
    pub(crate) subagent: Option<u32>,
}

/// `StepLine` without `full`: a trail never carries a whole command.
#[derive(Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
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

/// How a command sent to the background ended, by its agent's word.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(
    not(target_os = "macos"),
    expect(dead_code, reason = "only macOS reads how a command ended")
)]
pub(crate) enum BehindEnd {
    Completed,
    Failed,
    Stopped,
}

/// A command sent to the background. The step that sent it ends at once; the command does not.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct Behind {
    /// `null` while no end was heard.
    pub(crate) ended_at_ms: Option<i64>,
    /// `null` too for an end told in a word Atlas does not know.
    pub(crate) end: Option<BehindEnd>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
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
    pub(crate) behind: Option<Behind>,
    /// It runs a check, and it ends well only if each of its checks did.
    pub(crate) end_is_proof: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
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
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct StepTrailRead {
    pub(crate) serial: u64,
    /// `since` was not usable: replace everything held.
    pub(crate) whole: bool,
    /// Only hands with something new.
    pub(crate) hands: Vec<StepTrailHand>,
    /// Hands the page drops: replaced, or ended and past 15 minutes. One also in `hands` comes anew.
    pub(crate) gone: Vec<HandKey>,
}

#[cfg(target_os = "macos")]
static HELD: Mutex<held::Held> = Mutex::new(held::Held::new());

#[cfg(target_os = "macos")]
fn held() -> MutexGuard<'static, held::Held> {
    HELD.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What changed since the answer of serial `since`; `None` while steps are off or not asked for,
/// before their first read, and on every system but macOS. Reads memory only.
pub(super) fn read(root: &Path, since: Option<u64>) -> Option<StepTrailRead> {
    #[cfg(target_os = "macos")]
    {
        held().read(root, since)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (root, since);
        None
    }
}

/// Holds what a read of the session files at `root` knows of every hand it lists.
#[cfg(target_os = "macos")]
pub(super) fn publish(root: &Path, hands: Vec<KnownHand>, now_ms: i64) {
    held().publish(root, hands, now_ms);
}

/// Lets go of every step.
#[cfg(target_os = "macos")]
pub(super) fn clear() {
    held().clear();
}
