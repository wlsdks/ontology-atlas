//! The onward read of each listed session's own files, with each list read: from its `.jsonl`,
//! its model and its tool uses per 20 s; from its `subagents/` folder, the subagents still
//! running. Only sessions joined to a listed worktree are read, so a session under Atlas's own
//! agent (whose program the process read never credits) has no file opened. A session's id and
//! every path stay in Rust.

mod homes;
mod records;
mod steps;
mod subagents;
mod tail;
#[cfg(test)]
mod tests;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::parse::SessionKey;
use super::plain_text::PlainText;
use super::worktree_of;
use records::{read_record, Record};
use steps::ToolUseSteps;
use subagents::{in_order, listed_ids, MetaSays, Subagent, SubagentRun};
use tail::{read_within, Cursor};

pub(crate) use homes::config_homes;
use steps::ToolUseStep;

/// Subagent ids a session's notifications ended, kept so each is never read again.
const ENDED_CAP: usize = 4096;
/// Entries of one `subagents/` folder looked at.
const SUBAGENT_LISTING_CAP: usize = 4096;
/// Subagents of one session read on, the most recently active first.
const SUBAGENTS_FOLLOWED: usize = 64;
/// The most transcript bytes one session's read takes, its own file first and then its
/// subagents', the most recently active first. Meta files, at most 64 KiB each, are read only
/// when they change.
const SESSION_READ_CAP_BYTES: u64 = 1024 * 1024;
/// How long a session or subagent that left the targets keeps its cursor and counts, so a return
/// reads only the bytes appended since.
const KEPT_AFTER_LEAVING_MS: i64 = 60 * 60 * 1000;

/// Whether a followed session or subagent is kept: always while it is a target, else for
/// `KEPT_AFTER_LEAVING_MS` after the first read that found it gone.
fn still_kept(left_at_ms: &mut Option<i64>, is_target: bool, now_ms: i64) -> bool {
    if is_target {
        *left_at_ms = None;
        return true;
    }
    now_ms - *left_at_ms.get_or_insert(now_ms) < KEPT_AFTER_LEAVING_MS
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum SubagentsStatus {
    Read,
    /// The session's own file was not found, or not in a listed worktree's name.
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct SubagentsRead {
    status: SubagentsStatus,
    running: Vec<SubagentRun>,
    /// Subagents whose files are in a form Atlas does not know.
    unknown: usize,
}

/// What a row shows of its session's files.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionFacts {
    /// The model of the session's latest assistant record, at most 40 characters.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) model: Option<PlainText>,
    /// Tool uses per 20 s in the last hour, oldest first; only steps that had one.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) tool_uses: Vec<ToolUseStep>,
    pub(crate) subagents: SubagentsRead,
}

impl SessionFacts {
    fn unknown() -> Self {
        Self {
            model: None,
            tool_uses: vec![],
            subagents: SubagentsRead {
                status: SubagentsStatus::Unknown,
                running: vec![],
                unknown: 0,
            },
        }
    }
}

/// A listed session joined to a worktree: whose files to read.
pub(crate) struct Target<'a> {
    pub(crate) key: &'a SessionKey,
    /// The session's folder as its list gives it, which names its files' folder.
    pub(crate) cwd: &'a Path,
    pub(crate) worktree_id: &'a str,
}

/// Every followed session, by key. Holds offsets, counts and the facts last read; no text but the
/// cleaned lines a row shows.
#[derive(Default)]
pub(crate) struct Follower {
    sessions: HashMap<SessionKey, Followed>,
}

impl Follower {
    /// Reads on each target's files, and forgets a session an hour after it left the targets.
    /// Whether any target's facts changed. O(targets × (homes + subagents)) file reads.
    pub(crate) fn read(
        &mut self,
        targets: &[Target],
        homes: &[PathBuf],
        worktrees: &[(PathBuf, String)],
        now_ms: i64,
    ) -> bool {
        let keys: HashSet<&SessionKey> = targets.iter().map(|target| target.key).collect();
        self.sessions.retain(|key, followed| {
            still_kept(&mut followed.left_at_ms, keys.contains(key), now_ms)
        });
        let mut changed = false;
        for target in targets {
            let followed = self.sessions.entry(target.key.clone()).or_default();
            changed |= followed.read(target, homes, worktrees, now_ms);
        }
        changed
    }

    pub(crate) fn facts(&self, key: &SessionKey) -> Option<&SessionFacts> {
        self.sessions.get(key)?.facts.as_ref()
    }

    pub(crate) fn clear(&mut self) {
        self.sessions.clear();
    }
}

#[derive(Default)]
struct Followed {
    /// One per config home whose `projects/` holds a folder of the session's name.
    files: Vec<SessionFile>,
    subagents: HashMap<String, Subagent>,
    facts: Option<SessionFacts>,
    /// The first read that found it no longer a target.
    left_at_ms: Option<i64>,
}

#[derive(PartialEq, Eq)]
enum Verdict {
    /// No record with a `cwd` read yet.
    Pending,
    /// Its `cwd` lies in the session's worktree.
    Accepted,
    /// Another folder of the same name: never read again.
    Rejected,
}

struct SessionFile {
    folder: PathBuf,
    transcript: PathBuf,
    cursor: Cursor,
    verdict: Verdict,
    model: Option<PlainText>,
    tool_uses: ToolUseSteps,
    ended: HashSet<String>,
    /// Subagent ids a notification ended with a status Atlas does not know.
    odd: HashSet<String>,
    /// Notifications before this time went unread; `None`: the file was read from its start.
    unread_before_ms: Option<i64>,
}

impl Followed {
    /// Reads on the session's files within `SESSION_READ_CAP_BYTES`; whether its facts changed.
    fn read(
        &mut self,
        target: &Target,
        homes: &[PathBuf],
        worktrees: &[(PathBuf, String)],
        now_ms: i64,
    ) -> bool {
        let mut budget = SESSION_READ_CAP_BYTES;
        let has_accepted = self
            .files
            .iter()
            .any(|file| file.verdict == Verdict::Accepted);
        if !has_accepted {
            let cwd = target.cwd.to_string_lossy();
            for folder in homes::project_folders(homes, &cwd) {
                if !self.files.iter().any(|file| file.folder == folder) {
                    self.files.push(SessionFile::new(folder, target.key));
                }
            }
        }
        // Once one file is the session's, the others are never read again.
        let due = if has_accepted {
            Verdict::Accepted
        } else {
            Verdict::Pending
        };
        for file in self.files.iter_mut().filter(|file| file.verdict == due) {
            file.read(target.worktree_id, worktrees, now_ms, &mut budget);
            if file.verdict == Verdict::Accepted {
                break;
            }
        }
        let accepted = self
            .files
            .iter()
            .find(|file| file.verdict == Verdict::Accepted);
        let facts = match accepted {
            None => {
                self.subagents.clear();
                SessionFacts::unknown()
            }
            Some(file) => SessionFacts {
                model: file.model.clone(),
                tool_uses: file.tool_uses.read(now_ms),
                subagents: read_subagents(
                    &mut self.subagents,
                    file,
                    &file.folder.join(target.key.file_stem()).join("subagents"),
                    worktrees,
                    now_ms,
                    &mut budget,
                ),
            },
        };
        let changed = self.facts.as_ref() != Some(&facts);
        self.facts = Some(facts);
        changed
    }
}

impl SessionFile {
    fn new(folder: PathBuf, key: &SessionKey) -> Self {
        Self {
            transcript: folder.join(format!("{}.jsonl", key.file_stem())),
            folder,
            cursor: Cursor::default(),
            verdict: Verdict::Pending,
            model: None,
            tool_uses: ToolUseSteps::default(),
            ended: HashSet::new(),
            odd: HashSet::new(),
            unread_before_ms: None,
        }
    }

    /// Reads the records appended since the last read. While the file's `cwd` is unknown its
    /// records are only searched for one; another worktree's file is rejected and never read again.
    fn read(
        &mut self,
        worktree_id: &str,
        worktrees: &[(PathBuf, String)],
        now_ms: i64,
        budget: &mut u64,
    ) {
        let Some(appended) = read_within(&self.transcript, &mut self.cursor, budget) else {
            return;
        };
        let records: Vec<Record> = appended
            .lines
            .split(|byte| *byte == b'\n')
            .filter_map(read_record)
            .collect();
        if appended.skipped {
            let first_time = records.iter().find_map(|record| record.at_ms);
            self.unread_before_ms = Some(first_time.unwrap_or(now_ms));
        }
        if self.verdict == Verdict::Pending {
            let Some(cwd) = records.iter().find_map(|record| record.cwd.as_deref()) else {
                if !appended.lines.is_empty() {
                    self.unread_before_ms = Some(now_ms);
                }
                return;
            };
            if worktree_of(Path::new(cwd), worktrees).as_deref() == Some(worktree_id) {
                self.verdict = Verdict::Accepted;
            } else {
                self.verdict = Verdict::Rejected;
                return;
            }
        }
        for record in records {
            self.take(record, now_ms);
        }
    }

    fn take(&mut self, record: Record, now_ms: i64) {
        if let Some(model) = record.model.as_deref() {
            if model != SYNTHETIC_MODEL {
                self.model = PlainText::model(model);
            }
        }
        if let Some(at_ms) = record.at_ms {
            for _ in 0..record.tool_uses {
                self.tool_uses.add(at_ms, now_ms);
            }
        }
        if let Some(end) = record.task_end {
            let into = if end.known_status {
                &mut self.ended
            } else {
                &mut self.odd
            };
            if into.len() < ENDED_CAP {
                into.insert(end.id);
            }
        }
    }
}

/// Claude Code names a reply it wrote itself, such as an error, `<synthetic>`: no model's.
const SYNTHETIC_MODEL: &str = "<synthetic>";

/// The running subagents in `folder`: those with a meta file that does not say `finished`, no end
/// notification, and a sign of work no older than the first notification read. One quiet since
/// before that, whose meta does not say `finished`, counts as unknown, never as gone. A missing
/// folder means none ran. O(listed + followed × followed).
fn read_subagents(
    followed: &mut HashMap<String, Subagent>,
    file: &SessionFile,
    folder: &Path,
    worktrees: &[(PathBuf, String)],
    now_ms: i64,
    budget: &mut u64,
) -> SubagentsRead {
    let mut read = SubagentsRead {
        status: SubagentsStatus::Read,
        running: vec![],
        unknown: 0,
    };
    let session_folder = folder.parent().unwrap_or(folder);
    match (
        std::fs::symlink_metadata(session_folder),
        std::fs::symlink_metadata(folder),
    ) {
        (Err(_), _) | (_, Err(_)) => {
            followed.clear();
            return read;
        }
        (Ok(session), Ok(meta)) if !session.is_dir() || !meta.is_dir() => {
            followed.clear();
            read.status = SubagentsStatus::Unknown;
            return read;
        }
        _ => {}
    }
    let recent_enough = |seen: Option<i64>| match file.unread_before_ms {
        None => true,
        Some(before) => seen.is_some_and(|seen| seen >= before),
    };
    let mut candidates: Vec<(String, Option<i64>)> = vec![];
    for id in listed_ids(folder, SUBAGENT_LISTING_CAP) {
        if file.ended.contains(&id) {
            continue;
        }
        let seen = match followed.get(&id) {
            Some(subagent) => subagent.newest_sign_ms(folder, &id),
            None => Subagent::default().newest_sign_ms(folder, &id),
        };
        candidates.push((id, seen));
    }
    candidates.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    candidates.truncate(SUBAGENTS_FOLLOWED);
    followed.retain(|id, subagent| {
        let is_candidate = candidates.iter().any(|(candidate, _)| candidate == id);
        still_kept(&mut subagent.left_at_ms, is_candidate, now_ms)
    });
    let mut runs = vec![];
    for (id, seen) in candidates {
        let subagent = followed.entry(id.clone()).or_default();
        // Quiet since before the first notification read: its end may lie in the unread part.
        if !recent_enough(seen) {
            if subagent.read_meta(folder, &id, worktrees) != MetaSays::Finished {
                read.unknown += 1;
            }
            continue;
        }
        match subagent.read(folder, &id, worktrees, now_ms, budget) {
            MetaSays::Finished => {}
            // A notification with a status Atlas does not know leaves it unknown.
            MetaSays::Running if !file.odd.contains(&id) => runs.extend(subagent.run(now_ms)),
            MetaSays::Running | MetaSays::Unknown => read.unknown += 1,
        }
    }
    read.running = in_order(runs);
    read
}
