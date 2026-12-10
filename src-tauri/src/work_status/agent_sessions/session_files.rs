//! The onward read of each listed session's own files, with each list read: from its `.jsonl`,
//! its model, its tool uses per 20 s and, while the person leaves it on, the newest tool and what
//! it works on; from its `subagents/` folder, the subagents still running. Only sessions joined to
//! a listed worktree are read, so a session under Atlas's own agent (whose program the process read
//! never credits) has no file opened. A session's id and every path stay in Rust.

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
use records::{read_record, Record, WithDetail, WithoutDetail};
use steps::ToolUseSteps;
use subagents::{in_order, listed_ids, MetaSays, Subagent, SubagentRun};
use tail::{read_appended, Cursor};

pub(crate) use homes::config_homes;
pub(crate) use steps::ToolUseStep;

/// Subagent ids a session's notifications ended, kept so each is never read again.
const ENDED_CAP: usize = 4096;
/// Entries of one `subagents/` folder looked at.
const SUBAGENT_LISTING_CAP: usize = 4096;
/// Subagents of one session read on, the most recently active first.
const SUBAGENTS_FOLLOWED: usize = 64;
const TOOL_MAX_CHARS: usize = 60;
/// The live line, tool and detail together.
const LIVE_LINE_MAX_CHARS: usize = 160;
/// Between the tool and its detail when the page draws them on one line.
const LIVE_LINE_GAP_CHARS: usize = 2;

/// The newest tool a session ran and the one thing it works on.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub(crate) struct LiveLine {
    tool: PlainText,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<PlainText>,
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
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SessionFacts {
    pub(crate) model: Option<PlainText>,
    pub(crate) tool_uses: Vec<ToolUseStep>,
    pub(crate) live: Option<LiveLine>,
    pub(crate) subagents: SubagentsRead,
}

impl SessionFacts {
    fn unknown() -> Self {
        Self {
            model: None,
            tool_uses: vec![],
            live: None,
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
    /// Reads on each target's files and forgets every session not among them. `keep_live`: the
    /// newest tool's detail is read and kept. O(targets × (homes + subagents)) file reads.
    pub(crate) fn read(
        &mut self,
        targets: &[Target],
        homes: &[PathBuf],
        worktrees: &[(PathBuf, String)],
        keep_live: bool,
        now_ms: i64,
    ) {
        let keys: HashSet<&SessionKey> = targets.iter().map(|target| target.key).collect();
        self.sessions.retain(|key, _| keys.contains(key));
        for target in targets {
            let followed = self.sessions.entry(target.key.clone()).or_default();
            followed.read(target, homes, worktrees, keep_live, now_ms);
        }
    }

    pub(crate) fn facts(&self, key: &SessionKey) -> Option<&SessionFacts> {
        self.sessions.get(key)?.facts.as_ref()
    }

    /// Drops every live line held; none is read again until `read` is asked to keep them.
    pub(crate) fn forget_live(&mut self) {
        for followed in self.sessions.values_mut() {
            for file in &mut followed.files {
                file.live = None;
            }
            if let Some(facts) = &mut followed.facts {
                facts.live = None;
            }
        }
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
    live: Option<LiveLine>,
    ended: HashSet<String>,
    /// Subagent ids a notification ended with a status Atlas does not know.
    odd: HashSet<String>,
    /// Notifications before this time went unread; `None`: the file was read from its start.
    unread_before_ms: Option<i64>,
}

impl Followed {
    fn read(
        &mut self,
        target: &Target,
        homes: &[PathBuf],
        worktrees: &[(PathBuf, String)],
        keep_live: bool,
        now_ms: i64,
    ) {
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
            file.read(target.worktree_id, worktrees, keep_live, now_ms);
            if file.verdict == Verdict::Accepted {
                break;
            }
        }
        let accepted = self
            .files
            .iter()
            .find(|file| file.verdict == Verdict::Accepted);
        let Some(file) = accepted else {
            self.subagents.clear();
            self.facts = Some(SessionFacts::unknown());
            return;
        };
        let subagents = read_subagents(
            &mut self.subagents,
            file,
            &file.folder.join(target.key.file_stem()).join("subagents"),
            worktrees,
            now_ms,
        );
        self.facts = Some(SessionFacts {
            model: file.model.clone(),
            tool_uses: file.tool_uses.read(now_ms),
            live: file.live.clone().filter(|_| keep_live),
            subagents,
        });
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
            live: None,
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
        keep_live: bool,
        now_ms: i64,
    ) {
        let Some(appended) = read_appended(&self.transcript, &mut self.cursor) else {
            return;
        };
        // A file not yet known to be the session's is read without any tool's detail.
        let records_of = |with_detail: bool| -> Vec<Record> {
            appended
                .lines
                .split(|byte| *byte == b'\n')
                .filter_map(|line| {
                    if with_detail {
                        read_record::<WithDetail>(line)
                    } else {
                        read_record::<WithoutDetail>(line)
                    }
                })
                .collect()
        };
        let pending = self.verdict == Verdict::Pending;
        let mut records = records_of(keep_live && !pending);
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
                if keep_live {
                    records = records_of(true);
                }
            } else {
                self.verdict = Verdict::Rejected;
                return;
            }
        }
        for record in records {
            self.take(record, keep_live, now_ms);
        }
        if !keep_live {
            self.live = None;
        }
    }

    fn take(&mut self, record: Record, keep_live: bool, now_ms: i64) {
        if let Some(model) = record.model.as_deref() {
            if model != SYNTHETIC_MODEL {
                self.model = PlainText::model(model);
            }
        }
        for tool_use in record.tool_uses {
            if let Some(at_ms) = record.at_ms {
                self.tool_uses.add(at_ms, now_ms);
            }
            if keep_live {
                self.live = live_line(&tool_use.tool, tool_use.detail.as_deref());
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

fn live_line(tool: &str, detail: Option<&str>) -> Option<LiveLine> {
    let tool = PlainText::line(tool, TOOL_MAX_CHARS)?;
    let room = LIVE_LINE_MAX_CHARS.saturating_sub(tool.chars() + LIVE_LINE_GAP_CHARS);
    let detail = detail.and_then(|detail| PlainText::line(detail, room));
    Some(LiveLine { tool, detail })
}

/// The running subagents in `folder`: those with a meta file that does not say `finished`, no end
/// notification, and a sign of work no older than the first notification read. A missing folder
/// means none ran.
fn read_subagents(
    followed: &mut HashMap<String, Subagent>,
    file: &SessionFile,
    folder: &Path,
    worktrees: &[(PathBuf, String)],
    now_ms: i64,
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
        if recent_enough(seen) {
            candidates.push((id, seen));
        }
    }
    candidates.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
    candidates.truncate(SUBAGENTS_FOLLOWED);
    followed.retain(|id, _| candidates.iter().any(|(candidate, _)| candidate == id));
    let mut runs = vec![];
    for (id, _) in candidates {
        let subagent = followed.entry(id.clone()).or_default();
        match subagent.read(folder, &id, worktrees, now_ms) {
            MetaSays::Finished => {}
            // A notification with a status Atlas does not know leaves it unknown.
            MetaSays::Running if !file.odd.contains(&id) => runs.extend(subagent.run(now_ms)),
            MetaSays::Running | MetaSays::Unknown => read.unknown += 1,
        }
    }
    read.running = in_order(runs);
    read
}
