//! The onward read of each listed session's own files, with each list read: from its `.jsonl`,
//! its model and its tool uses per 20 s; from its `subagents/` folder, the subagents still
//! running. Only sessions joined to a listed worktree are read, so a session under Atlas's own
//! agent (whose program the process read never credits) has no file opened. A session's id and
//! every path stay in Rust.

mod file_read;
mod homes;
mod records;
mod steps;
mod subagents;
mod tail;
#[cfg(test)]
mod tests;
mod trail;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::parse::SessionKey;
use super::plain_text::PlainText;
use super::worktree_of;
use crate::work_status::step_trail::{HandKey, KnownHand};
use file_read::FileRead;
use records::Record;
use subagents::{MetaSays, Subagent, SubagentRun, in_order, listed_ids, transcript_path};
use trail::AgentSteps;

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
/// The most one read of a session and its subagents takes while it goes back for steps, what it
/// read onward included.
const BACK_READ_CAP_BYTES: u64 = 2 * 1024 * 1024;
/// The most all those reads of one session take before its last 15 minutes are covered, which
/// starts the count again; what is not covered by then stays unread.
const FIRST_READS_CAP_BYTES: u64 = 8 * 1024 * 1024;
/// The most steps held of every session and subagent together, the oldest out first.
const ALL_STEPS_KEPT: usize = 5000;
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
    /// The session's last steps; absent while the steps read is off.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) steps: Option<AgentSteps>,
}

impl SessionFacts {
    /// The facts as a stepless ask gets them: no steps, no subagent task or steps. What is held
    /// stays as it is.
    pub(crate) fn without_steps(&self) -> Self {
        Self {
            model: self.model.clone(),
            tool_uses: self.tool_uses.clone(),
            subagents: SubagentsRead {
                status: self.subagents.status,
                running: self
                    .subagents
                    .running
                    .iter()
                    .map(SubagentRun::without_steps)
                    .collect(),
                unknown: self.subagents.unknown,
            },
            steps: None,
        }
    }

    fn unknown() -> Self {
        Self {
            model: None,
            tool_uses: vec![],
            subagents: SubagentsRead {
                status: SubagentsStatus::Unknown,
                running: vec![],
                unknown: 0,
            },
            steps: None,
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
    /// The person switched the steps read off: no tool name, input or result is read.
    steps_off: bool,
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
        let steps = !self.steps_off;
        for target in targets {
            let followed = self.sessions.entry(target.key.clone()).or_default();
            changed |= followed.read(target, homes, worktrees, &Reading { now_ms, steps });
        }
        for file in self.sessions.values_mut().flat_map(Followed::file_reads) {
            file.settle(now_ms);
        }
        self.cap_steps();
        changed
    }

    /// Keeps `ALL_STEPS_KEPT` steps in all, letting go of the oldest wherever they are; the few
    /// each row shows stay. O(steps).
    fn cap_steps(&mut self) {
        let files = || self.sessions.values().flat_map(Followed::file_reads_held);
        let held: usize = files().map(|file| file.trail.len()).sum();
        let Some(newest_over) = held.checked_sub(ALL_STEPS_KEPT + 1) else {
            return;
        };
        let mut starts: Vec<i64> = files()
            .flat_map(|file| file.trail.starts_before_recent())
            .collect();
        starts.sort_unstable();
        let Some(through) = starts.get(newest_over).or_else(|| starts.last()).copied() else {
            return;
        };
        for file in self.sessions.values_mut().flat_map(Followed::file_reads) {
            file.trail.cut_through(through);
        }
    }

    /// Whether the steps read is on. A change forgets every session followed, so the next read
    /// starts from each file's last 256 KiB: with the read on it finds the steps there, and with
    /// it off nothing read with steps stays in memory. Whether the choice changed.
    pub(crate) fn set_steps(&mut self, on: bool) -> bool {
        if self.steps_off != on {
            return false;
        }
        self.steps_off = !on;
        self.sessions.clear();
        true
    }

    pub(crate) fn facts(&self, key: &SessionKey) -> Option<&SessionFacts> {
        self.sessions.get(key)?.facts.as_ref()
    }

    /// The steps of a session's lead and of its running subagents, for the step trail; none before
    /// its file was found.
    pub(crate) fn known_hands(&self, key: &SessionKey, pid: u32) -> Vec<KnownHand> {
        let Some(followed) = self.sessions.get(key) else {
            return vec![];
        };
        let Some(lead) = followed.accepted() else {
            return vec![];
        };
        let mut hands = vec![lead.file.known_hand(HandKey {
            pid,
            subagent: None,
        })];
        hands.extend(followed.running.iter().filter_map(|id| {
            let subagent = Some(followed.numbers.of(id));
            let file = &followed.subagents.get(id)?.file;
            Some(file.known_hand(HandKey { pid, subagent }))
        }));
        hands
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
    /// Ids of the subagents the last read found running.
    running: Vec<String>,
    /// Each subagent's number, in start order from 1, kept while the session is followed.
    numbers: Numbers,
    facts: Option<SessionFacts>,
    /// Bytes taken by the reads that went back for steps since all of it was last covered.
    first_reads_bytes: u64,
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
    /// Notifications before what it knows went unread.
    file: FileRead,
    verdict: Verdict,
    model: Option<PlainText>,
    ended: HashSet<String>,
    /// Subagent ids a notification ended with a status Atlas does not know.
    odd: HashSet<String>,
}

impl Followed {
    /// Reads on the session's files within `SESSION_READ_CAP_BYTES`, then back for steps not yet
    /// covered; whether its facts changed.
    fn read(
        &mut self,
        target: &Target,
        homes: &[PathBuf],
        worktrees: &[(PathBuf, String)],
        reading: &Reading,
    ) -> bool {
        let mut budget = SESSION_READ_CAP_BYTES;
        let has_accepted = self.accepted().is_some();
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
            file.read(target.worktree_id, worktrees, reading, &mut budget);
            if file.verdict == Verdict::Accepted {
                break;
            }
        }
        let accepted = self
            .files
            .iter_mut()
            .find(|file| file.verdict == Verdict::Accepted);
        let facts = match accepted {
            None => {
                self.subagents.clear();
                self.running.clear();
                SessionFacts::unknown()
            }
            Some(file) => {
                let folder = file.folder.join(target.key.file_stem()).join("subagents");
                let mut found = follow_subagents(
                    &mut self.subagents,
                    &mut self.numbers,
                    file,
                    &folder,
                    worktrees,
                    reading,
                    &mut budget,
                );
                let mut hands = vec![Hand::Lead(&mut *file)];
                hands.extend(
                    self.subagents
                        .iter_mut()
                        .filter(|(id, _)| found.running.contains(id))
                        .map(|(id, subagent)| {
                            Hand::Subagent(transcript_path(&folder, id), subagent)
                        }),
                );
                let onward_bytes = SESSION_READ_CAP_BYTES - budget;
                read_back(
                    &mut hands,
                    onward_bytes,
                    &mut self.first_reads_bytes,
                    reading,
                );
                found.drop_ended(file);
                let facts = SessionFacts {
                    model: file.model.clone(),
                    tool_uses: file.file.tool_uses.read(reading.now_ms),
                    subagents: found.read(&self.subagents, &self.numbers, reading),
                    steps: reading.steps.then(|| file.file.trail.steps(true)),
                };
                self.running = found.running;
                facts
            }
        };
        let changed = self.facts.as_ref() != Some(&facts);
        self.facts = Some(facts);
        changed
    }

    fn accepted(&self) -> Option<&SessionFile> {
        self.files
            .iter()
            .find(|file| file.verdict == Verdict::Accepted)
    }

    fn file_reads(&mut self) -> impl Iterator<Item = &mut FileRead> {
        let subagents = self
            .subagents
            .values_mut()
            .map(|subagent| &mut subagent.file);
        self.files
            .iter_mut()
            .map(|file| &mut file.file)
            .chain(subagents)
    }

    fn file_reads_held(&self) -> impl Iterator<Item = &FileRead> {
        let subagents = self.subagents.values().map(|subagent| &subagent.file);
        self.files.iter().map(|file| &file.file).chain(subagents)
    }
}

/// Whose steps are read back: a session's own or a running subagent's, with its file's path.
enum Hand<'a> {
    Lead(&'a mut SessionFile),
    Subagent(PathBuf, &'a mut Subagent),
}

impl Hand<'_> {
    fn file(&mut self) -> &mut FileRead {
        match self {
            Hand::Lead(session) => &mut session.file,
            Hand::Subagent(_, subagent) => &mut subagent.file,
        }
    }

    /// One read back; whether `budget` allowed it.
    fn back(&mut self, budget: &mut u64, reading: &Reading) -> bool {
        match self {
            Hand::Lead(session) => {
                let records = session.file.back(&session.transcript, budget, reading);
                records.map(|records| session.take_earlier(records))
            }
            Hand::Subagent(path, subagent) => {
                let records = subagent.file.back(path, budget, reading);
                records.map(|records| subagent.take_times(&records))
            }
        }
        .is_some()
    }
}

/// Reads back what the hands' onward reads passed over, the hand known for the shortest time
/// first, until each covers its last 15 minutes. One pass takes `BACK_READ_CAP_BYTES` with the
/// `onward_bytes` it already read, and all of them until every hand is covered
/// `FIRST_READS_CAP_BYTES`.
fn read_back(hands: &mut [Hand], onward_bytes: u64, taken: &mut u64, reading: &Reading) {
    if hands.iter_mut().any(|hand| hand.file().turn().is_some()) {
        go_back(hands, onward_bytes, taken, reading);
    }
    if hands
        .iter_mut()
        .all(|hand| hand.file().is_covered(reading.now_ms))
    {
        *taken = 0;
    }
}

fn go_back(hands: &mut [Hand], onward_bytes: u64, taken: &mut u64, reading: &Reading) {
    *taken += onward_bytes;
    let allowed = FIRST_READS_CAP_BYTES
        .saturating_sub(*taken)
        .min(BACK_READ_CAP_BYTES - onward_bytes);
    let mut budget = allowed;
    while let Some((_, hand)) = hands
        .iter_mut()
        .filter_map(|hand| Some((hand.file().turn()?, hand)))
        .max_by(|(a, _), (b, _)| a.cmp(b))
    {
        if !hand.back(&mut budget, reading) {
            break;
        }
    }
    *taken += allowed - budget;
    if *taken + tail::READ_CAP_BYTES > FIRST_READS_CAP_BYTES {
        for hand in hands {
            hand.file().stop_going_back();
        }
    }
}

impl SessionFile {
    fn new(folder: PathBuf, key: &SessionKey) -> Self {
        Self {
            transcript: folder.join(format!("{}.jsonl", key.file_stem())),
            folder,
            file: FileRead::default(),
            verdict: Verdict::Pending,
            model: None,
            ended: HashSet::new(),
            odd: HashSet::new(),
        }
    }

    /// Reads the records appended since the last read. While the file's `cwd` is unknown its
    /// records are only searched for one; another worktree's file is rejected and never read again.
    fn read(
        &mut self,
        worktree_id: &str,
        worktrees: &[(PathBuf, String)],
        reading: &Reading,
        budget: &mut u64,
    ) {
        let Some(records) = self.file.onward(&self.transcript, budget, reading) else {
            return;
        };
        if self.verdict == Verdict::Pending {
            let Some(cwd) = records.iter().find_map(|record| record.cwd.as_deref()) else {
                if !records.is_empty() {
                    self.file.known_only_from(reading.now_ms);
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
            self.take(record, reading.now_ms);
        }
        self.file.settle(reading.now_ms);
    }

    fn take(&mut self, record: Record, now_ms: i64) {
        if let Some(model) = shown_model(&record) {
            self.model = model;
        }
        self.file.take(&record, now_ms);
        self.take_end(record);
    }

    /// What records older than those taken add: a model when none was read since, and ends.
    fn take_earlier(&mut self, records: Vec<Record>) {
        if self.model.is_none() {
            self.model = records.iter().rev().find_map(shown_model).flatten();
        }
        for record in records {
            self.take_end(record);
        }
    }

    fn take_end(&mut self, record: Record) {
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

/// The model a record names, or `None` when it names none; one too long to show is `Some(None)`.
#[expect(
    clippy::option_option,
    reason = "a name that cannot be shown replaces the last one, no name leaves it"
)]
fn shown_model(record: &Record) -> Option<Option<PlainText>> {
    let model = record.model.as_deref()?;
    (model != SYNTHETIC_MODEL).then(|| PlainText::model(model))
}

/// Reads on the running subagents in `folder`: those with a meta file that does not say `finished`, no end
/// notification, and a sign of work no older than the first notification read. One quiet since
/// before that, whose meta does not say `finished`, counts as unknown, never as gone. A missing
/// folder means none ran. O(listed + followed × followed).
fn follow_subagents(
    followed: &mut HashMap<String, Subagent>,
    numbers: &mut Numbers,
    file: &SessionFile,
    folder: &Path,
    worktrees: &[(PathBuf, String)],
    reading: &Reading,
    budget: &mut u64,
) -> FoundSubagents {
    let now_ms = reading.now_ms;
    let mut found = FoundSubagents {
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
            return found;
        }
        (Ok(session), Ok(meta)) if !session.is_dir() || !meta.is_dir() => {
            followed.clear();
            found.status = SubagentsStatus::Unknown;
            return found;
        }
        _ => {}
    }
    let recent_enough = |seen: Option<i64>| match file.file.known_from_ms() {
        None => true,
        Some(before) => seen.is_some_and(|seen| seen >= before),
    };
    let mut candidates: Vec<(String, Option<i64>)> = vec![];
    let listed = listed_ids(folder, SUBAGENT_LISTING_CAP);
    numbers.number(folder, &listed);
    for id in listed {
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
    for (id, seen) in candidates {
        let subagent = followed.entry(id.clone()).or_default();
        // Quiet since before the first notification read: its end may lie in the unread part.
        if !recent_enough(seen) {
            if subagent.read_meta(folder, &id, worktrees, reading.steps) != MetaSays::Finished {
                found.unknown += 1;
            }
            continue;
        }
        match subagent.read(folder, &id, worktrees, reading, budget) {
            MetaSays::Finished => {}
            MetaSays::Running => {
                found.running.push(id);
            }
            MetaSays::Unknown => found.unknown += 1,
        }
    }
    found
}

/// The subagents one read found, before what was read back is weighed.
struct FoundSubagents {
    status: SubagentsStatus,
    /// Ids of those whose files say they run, the most recently active first.
    running: Vec<String>,
    unknown: usize,
}

impl FoundSubagents {
    /// One whose end was found reading back is gone, and one ended by a notification with a
    /// status Atlas does not know is unknown.
    fn drop_ended(&mut self, file: &SessionFile) {
        self.running.retain(|id| !file.ended.contains(id));
        let running = self.running.len();
        self.running.retain(|id| !file.odd.contains(id));
        self.unknown += running - self.running.len();
    }

    /// What the row says of them.
    fn read(
        &self,
        followed: &HashMap<String, Subagent>,
        numbers: &Numbers,
        reading: &Reading,
    ) -> SubagentsRead {
        let runs = self.running.iter().filter_map(|id| {
            let subagent = followed.get(id)?;
            subagent.run(numbers.of(id), reading)
        });
        SubagentsRead {
            status: self.status,
            running: in_order(runs.collect()),
            unknown: self.unknown,
        }
    }
}

/// One read's clock and whether its steps are read.
pub(crate) struct Reading {
    pub(crate) now_ms: i64,
    pub(crate) steps: bool,
}

/// Each subagent's number among all of a session's subagents, in start order from 1: when its
/// meta file was made, then its id. A number once given never changes; one listed later takes the
/// next number. At most `SUBAGENT_LISTING_CAP` ids are listed per read.
#[derive(Default)]
pub(crate) struct Numbers {
    by_id: HashMap<String, u32>,
}

impl Numbers {
    /// Numbers the ids in `listed` that have none yet, one stat of each new meta file.
    /// O(new × log new).
    fn number(&mut self, folder: &Path, listed: &[String]) {
        let mut new: Vec<(Option<i64>, &String)> = listed
            .iter()
            .filter(|id| !self.by_id.contains_key(*id))
            .map(|id| (subagents::created_ms(&subagents::meta_path(folder, id)), id))
            .collect();
        new.sort_by(|a, b| {
            a.0.unwrap_or(i64::MAX)
                .cmp(&b.0.unwrap_or(i64::MAX))
                .then_with(|| a.1.cmp(b.1))
        });
        for (_, id) in new {
            let next = u32::try_from(self.by_id.len() + 1).unwrap_or(u32::MAX);
            self.by_id.insert(id.clone(), next);
        }
    }

    fn of(&self, id: &str) -> u32 {
        self.by_id.get(id).copied().unwrap_or(0)
    }
}
