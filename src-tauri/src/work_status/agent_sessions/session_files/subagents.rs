//! A session's subagents from Claude Code's own files: each `agent-<id>.meta.json` gives a type,
//! a model, a worktree and whether it finished, each `agent-<id>.jsonl` its tool uses and record
//! times. Neither file is documented, so a meta key outside the measured list, a meta over 64 KiB
//! or a link makes that subagent unknown, never a guess. With the steps read on, a meta's
//! `description` is its task and its file gives its last steps (`a4745bcf`).

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use super::super::parse::is_id;
use super::super::plain_text::PlainText;
use super::Reading;
use super::records::read_record;
use super::steps::{ToolUseStep, ToolUseSteps};
use super::tail::{Appended, Cursor, read_small, read_within};
use super::trail::{AgentSteps, Trail};
use super::worktree_of;

const META_MAX_BYTES: u64 = 64 * 1024;
/// A subagent type is cut to this many characters.
const TYPE_MAX_CHARS: usize = 40;
/// A subagent's task, its `description`, is cut to this many characters.
const TASK_MAX_CHARS: usize = 80;
const META_SUFFIX: &str = ".meta.json";
const FILE_PREFIX: &str = "agent-";

/// The 21 keys a subagent's meta file was seen with on 2026-12-10 (747 files). Only the values of
/// `agentType`, `model`, `worktreePath` and the boolean `finished` are read, and `description`
/// only as `Option<String>` with the steps read on (`IgnoredAny` with it off); every other value
/// is skipped unread, and another key makes the subagent unknown.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Meta<Task> {
    #[serde(rename = "agentType")]
    agent_type: Option<String>,
    model: Option<String>,
    #[serde(rename = "worktreePath")]
    worktree_path: Option<String>,
    /// A foreground subagent gets no task notification; this is how its end is known.
    finished: Option<bool>,
    #[serde(rename = "description", default)]
    description: Task,
    #[serde(rename = "isBuiltIn", default)]
    _is_built_in: IgnoredAny,
    #[serde(rename = "pickedEffortModel", default)]
    _picked_effort_model: IgnoredAny,
    #[serde(rename = "requestNonInteractive", default)]
    _request_non_interactive: IgnoredAny,
    #[serde(rename = "requestShape", default)]
    _request_shape: IgnoredAny,
    #[serde(rename = "spawnDepth", default)]
    _spawn_depth: IgnoredAny,
    #[serde(rename = "spawnedWithWorktree", default)]
    _spawned_with_worktree: IgnoredAny,
    #[serde(rename = "toolUseId", default)]
    _tool_use_id: IgnoredAny,
    #[serde(rename = "worktreeBranch", default)]
    _worktree_branch: IgnoredAny,
    #[serde(rename = "launchedWithDefaults", default)]
    _launched_with_defaults: IgnoredAny,
    #[serde(rename = "modelNotNamed", default)]
    _model_not_named: IgnoredAny,
    #[serde(rename = "parentAgentId", default)]
    _parent_agent_id: IgnoredAny,
    #[serde(rename = "inheritedWorktreePath", default)]
    _inherited_worktree_path: IgnoredAny,
    #[serde(rename = "launchedOnNamedModel", default)]
    _launched_on_named_model: IgnoredAny,
    #[serde(rename = "isFork", default)]
    _is_fork: IgnoredAny,
    #[serde(rename = "revivedAt", default)]
    _revived_at: IgnoredAny,
    #[serde(rename = "worktreeCleanlyRemoved", default)]
    _worktree_cleanly_removed: IgnoredAny,
}

/// What a meta file says, as far as the page shows it.
struct Known {
    kind: PlainText,
    /// With steps: its `description`, at most 80 characters.
    task: Option<PlainText>,
    model: Option<PlainText>,
    worktree_id: Option<String>,
}

/// What a subagent's meta file says of it.
#[derive(Debug, PartialEq, Eq)]
pub(crate) enum MetaSays {
    /// A key outside the measured list, a file over 64 KiB, a link, or no type.
    Unknown,
    Finished,
    Running,
}

/// One subagent followed across reads.
#[derive(Default)]
pub(crate) struct Subagent {
    /// When the meta file read was last changed; a change reads it again.
    meta_stamp: Option<SystemTime>,
    /// `None`: unknown.
    known: Option<Known>,
    /// Its meta says it finished.
    finished: bool,
    /// When the meta file was made: the subagent's start when its first records went unread.
    created_ms: Option<i64>,
    transcript: Cursor,
    first_record_ms: Option<i64>,
    last_record_ms: Option<i64>,
    /// `newest_sign_ms` as of the last read.
    last_seen_ms: Option<i64>,
    tool_uses: ToolUseSteps,
    /// With steps: its last steps.
    trail: Trail,
    /// The first read that found it no longer among those followed.
    pub(crate) left_at_ms: Option<i64>,
}

#[expect(
    clippy::option_option,
    reason = "the outer None is not asked or not read, the inner None is asked and empty"
)]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SubagentRun {
    #[serde(rename = "type")]
    kind: PlainText,
    model: Option<PlainText>,
    /// A listed worktree's id; `None`: no worktree of its own.
    worktree_id: Option<String>,
    /// Milliseconds since the epoch: its first record, else when its meta file was made.
    started_at_ms: Option<i64>,
    /// Milliseconds since the epoch: its last record, else when its file was last written.
    last_record_at_ms: Option<i64>,
    tool_uses: Vec<ToolUseStep>,
    /// Its start order among all of the session's subagents, from 1: "sub N".
    number: u32,
    /// Its `description`; absent while the steps read is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    task: Option<Option<PlainText>>,
    /// Absent while the steps read is off; `question` always `None`.
    #[serde(skip_serializing_if = "Option::is_none")]
    steps: Option<AgentSteps>,
}

/// The ids of `agent-<id>.meta.json` files in `folder`, at most `cap`; empty when it is missing.
impl SubagentRun {
    /// The run as a stepless ask gets it: no task, no steps.
    pub(crate) fn without_steps(&self) -> Self {
        Self {
            task: None,
            steps: None,
            ..self.clone()
        }
    }
}

pub(crate) fn listed_ids(folder: &Path, cap: usize) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(folder) else {
        return vec![];
    };
    entries
        .take(cap)
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let id = name.strip_prefix(FILE_PREFIX)?.strip_suffix(META_SUFFIX)?;
            is_id(id).then(|| id.to_string())
        })
        .collect()
}

pub(crate) fn meta_path(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{FILE_PREFIX}{id}{META_SUFFIX}"))
}

pub(crate) fn transcript_path(folder: &Path, id: &str) -> PathBuf {
    folder.join(format!("{FILE_PREFIX}{id}.jsonl"))
}

/// When a file was last written, in milliseconds, without following a link.
pub(crate) fn modified_ms(path: &Path) -> Option<i64> {
    let modified = std::fs::symlink_metadata(path).ok()?.modified().ok()?;
    Some(epoch_ms(modified))
}

/// When a file was made, in milliseconds, without following a link.
pub(crate) fn created_ms(path: &Path) -> Option<i64> {
    let created = std::fs::symlink_metadata(path).ok()?.created().ok()?;
    Some(epoch_ms(created))
}

fn epoch_ms(time: SystemTime) -> i64 {
    time.duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |since| since.as_millis() as i64)
}

impl Subagent {
    /// The newest sign of work known without reading its records: the later of its last record
    /// read and its file's last write, else its meta's last write.
    pub(crate) fn newest_sign_ms(&self, folder: &Path, id: &str) -> Option<i64> {
        let written = modified_ms(&transcript_path(folder, id))
            .or_else(|| modified_ms(&meta_path(folder, id)));
        self.last_record_ms.max(written)
    }

    /// Reads the meta file again when it changed, and the records appended to its own file
    /// within `budget` unless the meta is unknown or says it finished.
    pub(crate) fn read(
        &mut self,
        folder: &Path,
        id: &str,
        worktrees: &[(PathBuf, String)],
        reading: &Reading,
        budget: &mut u64,
    ) -> MetaSays {
        let says = self.read_meta(folder, id, worktrees, reading.steps);
        if says != MetaSays::Running {
            return says;
        }
        if let Some(appended) =
            read_within(&transcript_path(folder, id), &mut self.transcript, budget)
        {
            self.take(&appended, reading);
        }
        self.last_seen_ms = self.newest_sign_ms(folder, id);
        MetaSays::Running
    }

    /// What its meta file says, read again only when it changed.
    pub(crate) fn read_meta(
        &mut self,
        folder: &Path,
        id: &str,
        worktrees: &[(PathBuf, String)],
        steps: bool,
    ) -> MetaSays {
        let meta = meta_path(folder, id);
        let stamp = std::fs::symlink_metadata(&meta)
            .ok()
            .and_then(|found| found.modified().ok());
        if stamp.is_none() || stamp != self.meta_stamp {
            self.meta_stamp = stamp;
            self.created_ms = std::fs::symlink_metadata(&meta)
                .ok()
                .and_then(|found| found.created().ok())
                .map(epoch_ms);
            let bytes = read_small(&meta, META_MAX_BYTES);
            let (finished, known) = match bytes {
                None => (false, None),
                Some(bytes) if steps => meta_says::<Option<String>>(&bytes, worktrees, |task| {
                    task.as_deref().and_then(|task| {
                        crate::work_status::command_line::masked_line(task, TASK_MAX_CHARS)
                    })
                }),
                Some(bytes) => meta_says::<IgnoredAny>(&bytes, worktrees, |_| None),
            };
            self.finished = finished;
            self.known = known;
        }
        if self.known.is_none() {
            return MetaSays::Unknown;
        }
        if self.finished {
            return MetaSays::Finished;
        }
        MetaSays::Running
    }

    fn take(&mut self, appended: &Appended, reading: &Reading) {
        let now_ms = reading.now_ms;
        for line in appended.lines.split(|byte| *byte == b'\n') {
            let Some(record) = read_record(line, reading.steps) else {
                continue;
            };
            self.trail.take(&record);
            let Some(at_ms) = record.at_ms else {
                continue;
            };
            if appended.from_start && self.first_record_ms.is_none() {
                self.first_record_ms = Some(at_ms);
            }
            self.last_record_ms = Some(self.last_record_ms.map_or(at_ms, |last| last.max(at_ms)));
            for _ in 0..record.tool_uses {
                self.tool_uses.add(at_ms, now_ms);
            }
        }
    }

    /// What the page shows of a known subagent.
    pub(crate) fn run(&self, number: u32, reading: &Reading) -> Option<SubagentRun> {
        let now_ms = reading.now_ms;
        let known = self.known.as_ref()?;
        Some(SubagentRun {
            number,
            task: reading.steps.then(|| known.task.clone()),
            steps: reading.steps.then(|| self.trail.steps(false)),
            kind: known.kind.clone(),
            model: known.model.clone(),
            worktree_id: known.worktree_id.clone(),
            started_at_ms: self.first_record_ms.or(self.created_ms),
            last_record_at_ms: self.last_seen_ms,
            tool_uses: self.tool_uses.read(now_ms),
        })
    }
}

/// Whether a meta file says its subagent finished, and what it says of it when known.
fn meta_says<Task: for<'de> Deserialize<'de> + Default>(
    bytes: &[u8],
    worktrees: &[(PathBuf, String)],
    task: impl Fn(Task) -> Option<PlainText>,
) -> (bool, Option<Known>) {
    let Ok(meta) = serde_json::from_slice::<Meta<Task>>(bytes) else {
        return (false, None);
    };
    (meta.finished == Some(true), known(meta, worktrees, task))
}

fn known<Task>(
    meta: Meta<Task>,
    worktrees: &[(PathBuf, String)],
    task: impl Fn(Task) -> Option<PlainText>,
) -> Option<Known> {
    Some(Known {
        task: task(meta.description),
        kind: PlainText::line(&meta.agent_type?, TYPE_MAX_CHARS)?,
        model: meta.model.as_deref().and_then(PlainText::model),
        worktree_id: meta
            .worktree_path
            .as_deref()
            .and_then(|path| worktree_of(Path::new(path), worktrees)),
    })
}

/// Newest start first, then the one quiet longest, so the order holds from read to read.
pub(crate) fn in_order(mut runs: Vec<SubagentRun>) -> Vec<SubagentRun> {
    runs.sort_by(|a, b| {
        b.started_at_ms
            .cmp(&a.started_at_ms)
            .then_with(|| a.last_record_at_ms.cmp(&b.last_record_at_ms))
    });
    runs
}
