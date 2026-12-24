//! What one worktree is doing: the subjects of its newest commits beyond the base branch (or the
//! base branch's own newest, for the worktree standing on it), how many files it has not
//! committed, and which of them changed last. Read for one worktree at a time,
//! only when the page asks after that worktree's `HEAD`, `index` or reflog moved or on its beat.
//! With them, what Running's push question and worktree list need (`236a2b21`): commits behind
//! the base, commits on no remote, and the files changed beyond the base; these and the subjects
//! are read from Git only when the worktree's commits or the refs they are measured against moved.

#[cfg(test)]
mod tests;
pub(super) mod uncommitted;

use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use atlas_contract::{Budget, Halt, Late};
use serde::Serialize;

use crate::git::{LocalReadFailure, base_reference};

use super::file_pulse::now_ms;
use super::fingerprint::common_dir;
use super::git_read::{git_read, read_admin_file, unless_late};
use super::worktrees::{is_plain_ref_name, points_back};
use uncommitted::{Change, Uncommitted, UncommittedFile};

/// A commit subject is text anyone with push access wrote; the page shows at most this much of it.
pub(crate) const SUBJECT_MAX_CHARS: usize = 200;
/// The most commits a screen lists: three in a row of rooms, up to this many in a room alone on the stage.
const COMMITS_READ: usize = 20;
/// A worktree with more uncommitted entries than this is counted in full, but only these are
/// stat'd for the ones that changed last, and the field draws none of them.
const UNCOMMITTED_HELD: usize = 5000;
/// What the Git screen lists (`git/repository_files/listing.rs`), so that Monitor's count is its badge's.
/// The badge alone also finds an edit Git was told not to look for, and takes two spellings of one name
/// for one file: both cost reads of the whole index.
const STATUS: [&str; 6] = [
    "status",
    "--porcelain=v2",
    "-z",
    "--find-renames",
    "--ignore-submodules=none",
    "--untracked-files=all",
];
/// The most uncommitted paths the page lists by name. The count still covers them all.
const FILES_LISTED: usize = 500;
/// The most files changed beyond the base listed by name; the count covers them all.
const COMMITTED_LISTED: usize = 60;
/// Remotes whose tracking ref of the worktree's branch is stat'd for the commit stamp.
const REMOTES_STATTED: usize = 16;
/// Worktrees whose commit facts are kept; past this the memory starts again.
const COMMIT_FACTS_KEPT: usize = 256;
/// The most one read gives `git status`, then all its questions about the commits together, which have
/// less when the files took long.
const FILES_SHARE: Duration = Duration::from_secs(10);
const COMMITS_SHARE: Duration = Duration::from_secs(10);
pub(super) const MAIN_ID: &str = "main";
/// The files that move when a worktree commits, switches branch or stages a change.
const STAMP_FILES: &[&str] = &["HEAD", "index", "logs/HEAD"];
const FIELD: char = '\u{1f}';

/// One read at a time across the app, however many pages ask.
static READING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CommitLine {
    pub(crate) hash: String,
    /// Untrusted text, shown as plain text only: control and direction-override characters removed,
    /// at most 200 characters.
    pub(crate) subject: String,
    /// Seconds since the epoch.
    pub(crate) at: Option<i64>,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChangedFile {
    /// Relative to the worktree, in Git's `/` spelling.
    pub(crate) path: String,
    /// When the file was last written, in seconds since the epoch.
    pub(crate) changed_at: Option<i64>,
    /// In no commit yet.
    pub(crate) is_new: bool,
}

/// Leaves out the name, so no log line, error or panic message can carry it.
impl std::fmt::Debug for ChangedFile {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("ChangedFile")
            .field("changed_at", &self.changed_at)
            .field("is_new", &self.is_new)
            .finish_non_exhaustive()
    }
}

#[derive(Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorktreeActivity {
    /// The stamp of `HEAD`, `index` and the reflog this read followed.
    pub(crate) stamp: String,
    /// Newest first, at most twenty; none when the base branch is unknown or the log could not be read.
    pub(crate) commits: Option<Vec<CommitLine>>,
    /// Whether the worktree stands on the base branch, so `commits` are that branch's own newest
    /// rather than the commits beyond it.
    pub(crate) on_base: bool,
    /// The changed files, each new one by itself, as the badge on Git's tile counts them.
    pub(crate) uncommitted: Option<u32>,
    /// The uncommitted path, relative to the worktree in Git's `/` spelling, that changed last.
    pub(crate) latest_file: Option<String>,
    /// The uncommitted files, last changed first, at most 500.
    pub(crate) files: Vec<ChangedFile>,
    /// The tracked files that are gone, at most 500; `files` never names them.
    pub(crate) removed_files: Vec<String>,
    /// When Git was asked for them.
    pub(crate) read_at_ms: i64,
    /// Commits on the base branch not in `HEAD`; none when the base is unknown or unread.
    pub(crate) behind: Option<u32>,
    /// Commits of `HEAD` on no remote-tracking branch; none when unread.
    pub(crate) unpushed: Option<u32>,
    /// Paths changed by `base...HEAD`, in Git's `/` spelling, by path, at most 60.
    pub(crate) committed_files: Vec<String>,
    /// How many paths `base...HEAD` changed, so a list cut at 60 still says how many.
    pub(crate) committed_count: Option<u32>,
    /// `false` when Git was late for a part, which stands here as none and is read at the next ask.
    /// What Git refused is none as well, and no ask changes that.
    pub(crate) whole: bool,
}

/// Leaves out the names and subjects, so no log line, error or panic message can carry them.
impl std::fmt::Debug for WorktreeActivity {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("WorktreeActivity")
            .field("stamp", &self.stamp)
            .field("uncommitted", &self.uncommitted)
            .field("read_at_ms", &self.read_at_ms)
            .finish_non_exhaustive()
    }
}

/// What Git said to one question about a worktree's commits.
#[derive(Clone, Default)]
enum Answer<T> {
    /// Not asked, or late: asked at the next read.
    #[default]
    NotYet,
    Known(T),
    Refused,
}

impl<T> Answer<T> {
    fn known(self) -> Option<T> {
        match self {
            Self::Known(answer) => Some(answer),
            Self::NotYet | Self::Refused => None,
        }
    }

    fn fill(
        &mut self,
        turn: &mut impl FnMut() -> Budget,
        read: impl FnOnce(&Budget) -> Result<T, Halt<LocalReadFailure>>,
    ) {
        if matches!(self, Self::NotYet) {
            *self = match read(&turn()) {
                Ok(answer) => Self::Known(answer),
                Err(Halt::Refused(_)) => Self::Refused,
                Err(Halt::Late) => Self::NotYet,
            };
        }
    }
}

/// What the commits say beyond the base and the remotes, kept per worktree with the stamp they
/// were read at.
#[derive(Clone, Default)]
struct CommitFacts {
    unpushed: Answer<u32>,
    commits: Answer<Vec<CommitLine>>,
    behind: Answer<u32>,
    /// Every path changed beyond the base, sorted.
    committed: Answer<Vec<String>>,
}

impl CommitFacts {
    fn has_answer(&self) -> bool {
        matches!(self.unpushed, Answer::Known(_))
            || matches!(self.commits, Answer::Known(_))
            || matches!(self.behind, Answer::Known(_))
            || matches!(self.committed, Answer::Known(_))
    }

    fn unanswered(&self) -> u32 {
        [
            matches!(self.unpushed, Answer::NotYet),
            matches!(self.commits, Answer::NotYet),
            matches!(self.behind, Answer::NotYet),
            matches!(self.committed, Answer::NotYet),
        ]
        .into_iter()
        .map(u32::from)
        .sum()
    }
}

/// By administrative folder: the commit stamp and the facts read at it.
static COMMIT_FACTS: Mutex<Option<HashMap<PathBuf, (u64, CommitFacts)>>> = Mutex::new(None);

/// How many times the commit facts were read from Git, for the tests.
#[cfg(test)]
pub(crate) static COMMIT_READS: std::sync::atomic::AtomicUsize =
    std::sync::atomic::AtomicUsize::new(0);

/// Stats only: one stamp per worktree, keyed by its administrative id (`main` for the main
/// checkout), so the page knows which worktree's activity to read again.
pub(super) fn activity_stamps(root: &Path) -> Option<BTreeMap<String, String>> {
    uncommitted::keep();
    let common = common_dir(root)?;
    let mut stamps = BTreeMap::new();
    if main_folder(&common).is_some() {
        stamps.insert(MAIN_ID.to_string(), stamp_of(&common));
    }
    let entries = std::fs::read_dir(common.join("worktrees")).ok();
    for entry in entries.into_iter().flatten().flatten() {
        let id = entry.file_name().to_string_lossy().into_owned();
        if is_admin_id(&id) {
            stamps.insert(id, stamp_of(&entry.path()));
        }
    }
    Some(stamps)
}

/// Reads one worktree, named by its administrative id, never by a path the page sends. Returns
/// `None` while another read runs, or when the id names no worktree of this repository. Late only
/// when Git answered nothing in time.
pub(super) fn read_activity(
    root: &Path,
    id: &str,
    base_branch: Option<&str>,
    budget: &Budget,
) -> Result<Option<WorktreeActivity>, Late> {
    uncommitted::keep();
    exclusively(|| read_worktree(root, id, base_branch, budget)).unwrap_or(Ok(None))
}

/// Runs `read` unless another read runs, and frees the place however `read` ends.
fn exclusively<T>(read: impl FnOnce() -> T) -> Option<T> {
    let _reading = Reading::take()?;
    Some(read())
}

/// The one place for a read; dropping it, on a panic too, frees the place. It stays on the thread
/// that took it. While it is taken the uncommitted lists stay, however long Git runs.
struct Reading(std::marker::PhantomData<*const ()>);

impl Reading {
    fn take() -> Option<Self> {
        (!READING.swap(true, Ordering::Acquire)).then_some(Self(std::marker::PhantomData))
    }
}

impl Drop for Reading {
    fn drop(&mut self) {
        READING.store(false, Ordering::Release);
        uncommitted::keep();
    }
}

/// The files come first and have most of the time; the questions about the commits have what is left,
/// also when the files were late. Late as a whole only when Git answered nothing.
fn read_worktree(
    root: &Path,
    id: &str,
    base_branch: Option<&str>,
    budget: &Budget,
) -> Result<Option<WorktreeActivity>, Late> {
    let base_branch =
        base_branch.filter(|branch| is_plain_ref_name(branch) && !branch.starts_with('-'));
    let Some((admin, folder)) = resolve(root, id) else {
        return Ok(None);
    };
    let stamp = stamp_of(&admin);
    let files = uncommitted(root, id, &folder, &budget.share(FILES_SHARE));
    let on_base = base_branch.is_some_and(|branch| stands_on(&admin, branch));
    let facts = commit_facts(
        &admin,
        &folder,
        base_branch,
        on_base,
        &budget.share(COMMITS_SHARE),
    );
    if files.is_err() && !facts.has_answer() {
        return Err(Late);
    }
    let whole = files.is_ok() && facts.unanswered() == 0;
    let committed = facts.committed.known();
    Ok(Some(WorktreeActivity {
        stamp,
        on_base,
        committed_count: committed
            .as_ref()
            .map(|paths| u32::try_from(paths.len()).unwrap_or(u32::MAX)),
        committed_files: committed
            .map_or_default(|paths| paths.into_iter().take(COMMITTED_LISTED).collect()),
        commits: facts.commits.known(),
        behind: facts.behind.known(),
        unpushed: facts.unpushed.known(),
        whole,
        ..files.unwrap_or_else(|Late| nothing_known())
    }))
}

/// Whether the worktree's `HEAD` is attached to this branch.
fn stands_on(admin: &Path, branch: &str) -> bool {
    read_admin_file(&admin.join("HEAD"))
        .is_some_and(|head| head.trim().strip_prefix("ref: refs/heads/") == Some(branch))
}

/// The worktree's administrative folder and its working folder. A linked worktree counts only
/// when its record and its `.git` file point at each other.
fn resolve(root: &Path, id: &str) -> Option<(PathBuf, PathBuf)> {
    let common = common_dir(root)?;
    if id == MAIN_ID {
        let folder = main_folder(&common)?;
        return Some((common, folder));
    }
    if !is_admin_id(id) {
        return None;
    }
    let admin = common.join("worktrees").join(id);
    if !std::fs::symlink_metadata(&admin).ok()?.is_dir() {
        return None;
    }
    let gitdir = read_admin_file(&admin.join("gitdir"))?;
    let folder = Path::new(gitdir.trim()).parent()?.to_path_buf();
    let is_folder = std::fs::symlink_metadata(&folder).ok()?.is_dir();
    (is_folder && points_back(&folder, &common, id)).then_some((admin, folder))
}

/// The main checkout is the folder holding the common `.git` directory; a bare repository has none.
pub(super) fn main_folder(common: &Path) -> Option<PathBuf> {
    if common.file_name()? != ".git" {
        return None;
    }
    common.parent().map(Path::to_path_buf)
}

/// Git names a worktree's record after its folder: one plain path component.
fn is_admin_id(id: &str) -> bool {
    !id.is_empty() && id != "." && id != ".." && !id.contains(['/', '\\'])
}

fn stamp_of(admin: &Path) -> String {
    let mut hasher = DefaultHasher::new();
    for name in STAMP_FILES {
        let meta = std::fs::symlink_metadata(admin.join(name)).ok();
        meta.as_ref()
            .and_then(|meta| meta.modified().ok())
            .map(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
            .hash(&mut hasher);
        meta.map(|meta| meta.len()).hash(&mut hasher);
    }
    format!("{:016x}", hasher.finish())
}

/// The commit facts at the worktree's commit stamp, from memory while it holds. Git is asked only
/// what it has not answered at this stamp, each question with an even part of the time left, so a
/// slow one gets more at each read.
fn commit_facts(
    admin: &Path,
    folder: &Path,
    base_branch: Option<&str>,
    on_base: bool,
    budget: &Budget,
) -> CommitFacts {
    let stamp = commit_stamp(admin, base_branch);
    let mut facts = held_facts(admin, stamp);
    let mut waiting = facts.unanswered();
    if waiting == 0 {
        return facts;
    }
    #[cfg(test)]
    COMMIT_READS.fetch_add(1, Ordering::SeqCst);
    let mut turn = || {
        let left = budget.left().unwrap_or(Duration::ZERO);
        let even = left / waiting.max(1);
        waiting = waiting.saturating_sub(1);
        budget.up_to(even)
    };
    facts
        .unpushed
        .fill(&mut turn, |budget| unpushed_of(folder, budget));
    let base = unless_late(folder, budget, |read| {
        base_branch.and_then(|branch| base_reference(&read, branch))
    });
    if let Ok(base) = base {
        let base = base.as_deref().ok_or(LocalReadFailure::Refused);
        facts.commits.fill(&mut turn, |budget| {
            let range = if on_base {
                "HEAD".to_string()
            } else {
                format!("{}..HEAD", base.map_err(Halt::Refused)?)
            };
            newest_commits(folder, &range, budget)
        });
        facts.behind.fill(&mut turn, |budget| {
            behind_of(folder, base.map_err(Halt::Refused)?, budget)
        });
        facts.committed.fill(&mut turn, |budget| {
            committed_beyond(folder, base.map_err(Halt::Refused)?, budget)
        });
    }
    keep_facts(admin, stamp, facts.clone());
    facts
}

fn held_facts(admin: &Path, stamp: u64) -> CommitFacts {
    let held = COMMIT_FACTS.lock().ok();
    held.as_ref()
        .and_then(|held| held.as_ref()?.get(admin))
        .filter(|(kept, _)| *kept == stamp)
        .map_or_default(|(_, facts)| facts.clone())
}

fn keep_facts(admin: &Path, stamp: u64, facts: CommitFacts) {
    let Ok(mut guard) = COMMIT_FACTS.lock() else {
        return;
    };
    let held = guard.get_or_insert_with(HashMap::new);
    if held.len() >= COMMIT_FACTS_KEPT {
        held.clear();
    }
    held.insert(admin.to_path_buf(), (stamp, facts));
}

/// What moves when the worktree commits or switches branch, the base moves, a fetch lands or
/// the branch is pushed: `HEAD` and its reflog, the base's local and `origin` refs, the packed
/// refs, `FETCH_HEAD`, and each remote's tracking ref of the branch checked out. Stats only.
fn commit_stamp(admin: &Path, base_branch: Option<&str>) -> u64 {
    let common = common_dir_of(admin);
    let mut hasher = DefaultHasher::new();
    base_branch.hash(&mut hasher);
    for path in [
        admin.join("HEAD"),
        admin.join("logs/HEAD"),
        common.join("packed-refs"),
        common.join("FETCH_HEAD"),
    ] {
        stat_into(&mut hasher, &path);
    }
    if let Some(branch) = base_branch {
        stat_into(
            &mut hasher,
            &join_git_path(&common.join("refs/heads"), branch),
        );
        stat_into(
            &mut hasher,
            &join_git_path(&common.join("refs/remotes/origin"), branch),
        );
    }
    let checked_out = read_admin_file(&admin.join("HEAD")).and_then(|head| {
        head.trim()
            .strip_prefix("ref: refs/heads/")
            .map(str::to_string)
    });
    if let Some(branch) = checked_out {
        branch.hash(&mut hasher);
        let remotes = std::fs::read_dir(common.join("refs/remotes")).ok();
        let mut names: Vec<_> = remotes
            .into_iter()
            .flatten()
            .flatten()
            .take(REMOTES_STATTED)
            .map(|entry| entry.path())
            .collect();
        names.sort();
        for remote in names {
            stat_into(&mut hasher, &join_git_path(&remote, &branch));
        }
    }
    hasher.finish()
}

/// A file's modified time and length, or their absence, into the stamp.
fn stat_into(hasher: &mut DefaultHasher, path: &Path) {
    let meta = std::fs::symlink_metadata(path).ok();
    meta.as_ref()
        .and_then(|meta| meta.modified().ok())
        .and_then(|time| time.duration_since(SystemTime::UNIX_EPOCH).ok())
        .hash(hasher);
    meta.map(|meta| meta.len()).hash(hasher);
}

/// A linked worktree's record lies in `<common>/worktrees/<id>`; the main checkout's is the
/// common folder itself.
fn common_dir_of(admin: &Path) -> PathBuf {
    let parent = admin.parent();
    if parent
        .and_then(Path::file_name)
        .is_some_and(|name| name == "worktrees")
        && admin.join("gitdir").exists()
        && let Some(common) = parent.and_then(Path::parent)
    {
        return common.to_path_buf();
    }
    admin.to_path_buf()
}

/// Commits the base has that `HEAD` lacks: `git rev-list --left-right --count base...HEAD`.
fn behind_of(folder: &Path, base: &str, budget: &Budget) -> Result<u32, Halt<LocalReadFailure>> {
    let range = format!("{base}...HEAD");
    let counts = git_read(
        folder,
        &["rev-list", "--left-right", "--count", &range, "--"],
        budget,
    )?;
    count_in(&counts)
}

/// Commits of `HEAD` on no remote-tracking branch.
fn unpushed_of(folder: &Path, budget: &Budget) -> Result<u32, Halt<LocalReadFailure>> {
    let args = ["rev-list", "--count", "HEAD", "--not", "--remotes"];
    count_in(&git_read(folder, &args, budget)?)
}

/// The number Git printed first.
fn count_in(printed: &str) -> Result<u32, Halt<LocalReadFailure>> {
    let count = printed.split_whitespace().next();
    count
        .and_then(|count| count.parse().ok())
        .ok_or(Halt::Refused(LocalReadFailure::Refused))
}

/// Every path `base...HEAD` changed, sorted by path: one `git diff --name-only`.
fn committed_beyond(
    folder: &Path,
    base: &str,
    budget: &Budget,
) -> Result<Vec<String>, Halt<LocalReadFailure>> {
    let range = format!("{base}...HEAD");
    let names = git_read(
        folder,
        &[
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--no-ext-diff",
            "--ignore-submodules=all",
            &range,
            "--",
        ],
        budget,
    )?;
    let mut paths: Vec<String> = names
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_string)
        .collect();
    paths.sort();
    Ok(paths)
}

fn newest_commits(
    folder: &Path,
    range: &str,
    budget: &Budget,
) -> Result<Vec<CommitLine>, Halt<LocalReadFailure>> {
    let count = format!("-{COMMITS_READ}");
    let text = git_read(
        folder,
        &[
            "log",
            &count,
            "--no-show-signature",
            "--no-color",
            "-z",
            "--format=%h%x1f%ct%x1f%s",
            range,
            "--",
        ],
        budget,
    )?;
    Ok(parse_log(&text))
}

/// Parses `git log -z --format=%h%x1f%ct%x1f%s`: NUL-ended records whose subject comes last, so a
/// subject holding the field separator stays whole.
pub(crate) fn parse_log(text: &str) -> Vec<CommitLine> {
    let mut commits = parse_all_log(text);
    commits.truncate(COMMITS_READ);
    commits
}

/// As `parse_log`, keeping every record.
pub(crate) fn parse_all_log(text: &str) -> Vec<CommitLine> {
    text.split('\0')
        .filter_map(|record| {
            let mut fields = record.trim_start_matches('\n').splitn(3, FIELD);
            let hash = fields.next()?;
            let at = fields.next()?;
            let subject = fields.next()?;
            let is_hash =
                (4..=64).contains(&hash.len()) && hash.chars().all(|c| c.is_ascii_hexdigit());
            is_hash.then(|| CommitLine {
                hash: hash.to_string(),
                subject: clean_subject(subject),
                at: at.parse().ok(),
            })
        })
        .collect()
}

/// A subject as plain text: control characters become spaces, characters that reorder or hide
/// text are dropped, runs of space collapse, and at most `SUBJECT_MAX_CHARS` remain.
pub(crate) fn clean_subject(raw: &str) -> String {
    let spaced: String = raw
        .chars()
        .filter(|c| !is_hidden_format(*c))
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let words: Vec<&str> = spaced.split_whitespace().collect();
    words.join(" ").chars().take(SUBJECT_MAX_CHARS).collect()
}

/// Bidirectional overrides and isolates, and zero-width marks: they can make a subject read as
/// something it is not.
fn is_hidden_format(c: char) -> bool {
    matches!(c, '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}')
}

/// Late leaves the files held as they were: Git did not say they changed.
fn uncommitted(
    root: &Path,
    id: &str,
    folder: &Path,
    budget: &Budget,
) -> Result<WorktreeActivity, Late> {
    let read_at_ms = now_ms();
    let status = match git_read(folder, &STATUS, budget) {
        Ok(status) => Some(status),
        Err(Halt::Refused(_)) => None,
        Err(Halt::Late) => return Err(Late),
    };
    let paths = status.as_deref().map(parse_status);
    let changed = paths
        .as_deref()
        .map(|paths| last_changed_first(folder, paths));
    let files: Vec<_> = changed
        .iter()
        .flatten()
        .filter(|file| file.changed_at_ms.is_some())
        .take(FILES_LISTED)
        .map(|file| ChangedFile {
            path: file.path.clone(),
            changed_at: file.changed_at_ms.map(|at| at.div_euclid(1000)),
            is_new: matches!(file.change, Change::Untracked | Change::Added),
        })
        .collect();
    let removed_files = changed
        .iter()
        .flatten()
        .filter(|file| file.change == Change::Removed)
        .take(FILES_LISTED)
        .map(|file| file.path.clone())
        .collect();
    let counted = paths.as_ref().map(Vec::len);
    uncommitted::hold(
        root,
        id,
        changed
            .zip(counted)
            .map(|(files, counted)| Uncommitted::of(files, counted)),
    );
    Ok(WorktreeActivity {
        uncommitted: counted.map(|count| u32::try_from(count).unwrap_or(u32::MAX)),
        latest_file: files.first().map(|file| file.path.clone()),
        files,
        removed_files,
        read_at_ms,
        ..nothing_known()
    })
}

fn nothing_known() -> WorktreeActivity {
    WorktreeActivity {
        stamp: String::new(),
        commits: None,
        on_base: false,
        uncommitted: None,
        latest_file: None,
        files: vec![],
        removed_files: vec![],
        read_at_ms: now_ms(),
        behind: None,
        unpushed: None,
        committed_files: vec![],
        committed_count: None,
        whole: false,
    }
}

/// The paths `git status --porcelain=v2 -z` lists as changed, unmerged or untracked, each once, and how
/// each changed. Git gives the path of a file that `git rm --cached` took out twice, removed and
/// untracked: it is still there, so it is not a removed one.
pub(crate) fn parse_status(text: &str) -> Vec<(Change, String)> {
    let mut paths = Vec::new();
    let mut fields = text.split('\0');
    while let Some(field) = fields.next() {
        // Fields before the path: `1` has eight, `2` nine (then its source path), `u` ten.
        let before = match field.as_bytes().first() {
            Some(b'1') => 8,
            Some(b'2') => 9,
            Some(b'u') => 10,
            Some(b'?') => 1,
            _ => continue,
        };
        if let Some(path) = field
            .splitn(before + 1, ' ')
            .nth(before)
            .filter(|path| !path.is_empty())
        {
            paths.push((change_of(field), path.to_string()));
        }
        if field.starts_with('2') {
            fields.next();
        }
    }
    let untracked: HashSet<String> = paths
        .iter()
        .filter(|(change, _)| *change == Change::Untracked)
        .map(|(_, path)| path.clone())
        .collect();
    paths.retain(|(change, path)| *change != Change::Removed || !untracked.contains(path));
    paths
}

/// By the entry's two letters, the index's and the worktree's.
fn change_of(entry: &str) -> Change {
    let letters = entry.split(' ').nth(1).unwrap_or_default();
    match entry.as_bytes().first() {
        Some(b'?') => Change::Untracked,
        Some(b'u') if letters != "DD" => Change::Edited,
        _ if letters.contains('D') => Change::Removed,
        _ if letters.contains(['A', 'R', 'C']) => Change::Added,
        _ => Change::Edited,
    }
}

/// The first `UNCOMMITTED_HELD` paths, last changed first; those without a time, such as a removed
/// file, last. One stat per path, then a sort.
fn last_changed_first(folder: &Path, paths: &[(Change, String)]) -> Vec<UncommittedFile> {
    let mut timed: Vec<_> = paths
        .iter()
        .take(UNCOMMITTED_HELD)
        .map(|(change, path)| UncommittedFile {
            path: path.clone(),
            change: *change,
            changed_at_ms: (*change != Change::Removed)
                .then(|| modified_ms(&join_git_path(folder, path)))
                .flatten(),
        })
        .collect();
    timed.sort_by_key(|file| std::cmp::Reverse(file.changed_at_ms));
    timed
}

fn modified_ms(path: &Path) -> Option<i64> {
    let modified = std::fs::symlink_metadata(path).ok()?.modified().ok()?;
    let since = modified.duration_since(SystemTime::UNIX_EPOCH).ok()?;
    i64::try_from(since.as_millis()).ok()
}

/// Joins Git's `/`-separated relative path one component at a time, so it reads the same on
/// Windows, and never climbs out of the folder.
pub(crate) fn join_git_path(folder: &Path, relative: &str) -> PathBuf {
    relative
        .split('/')
        .filter(|part| !part.is_empty() && *part != "." && *part != "..")
        .fold(folder.to_path_buf(), |joined, part| joined.join(part))
}
