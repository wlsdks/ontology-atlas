//! What one worktree is doing: the subjects of its newest commits beyond the base branch (or the
//! base branch's own newest, for the worktree standing on it), how many files it has not
//! committed, and which of them changed last. Read for one worktree at a time,
//! only when the page asks after that worktree's stamp (`stamps`) moved, or on its beat.
//! With them, what Running's push question and worktree list need (`236a2b21`): commits behind
//! the base, commits on no remote, and the files changed beyond the base; these and the subjects
//! are read from Git only when the worktree's commits or the refs they are measured against moved.

pub(super) mod stamps;
#[cfg(test)]
mod tests;
mod uncommitted;

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime};

use atlas_contract::{Budget, Halt, Late};
use serde::Serialize;

use git_calls::base_line::base_reference;
use git_calls::runner::LocalReadFailure;

use crate::file_pulse::now_ms;
use agents_at_work::git_read::{git_read, repeated_local_git_read, unless_late};
use git_calls::in_base::{InMain, work_in_base};
use git_calls::kept_indexes::PageIndexes;
use git_calls::worktree_places::{
    MAIN_CHECKOUT_ID as MAIN_ID, common_dir, is_linked_id, main_folder, points_back,
    read_admin_file,
};
use stamps::{activity_stamp, base_stamp, commit_stamp, common_dir_of, named_base};
use uncommitted::{Change, UncommittedFile};

/// A commit subject is text anyone with push access wrote; the page shows at most this much of it.
pub(crate) const SUBJECT_MAX_CHARS: usize = 200;
/// The most commits a screen lists: three in a row of rooms, up to this many in a room alone on the stage.
const COMMITS_READ: usize = 20;
/// A worktree with more uncommitted entries than this is counted in full, but only these are
/// stat'd for the ones that changed last.
const UNCOMMITTED_STATTED: usize = 5000;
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
/// Worktrees whose commit facts are kept; past this the memory starts again.
const COMMIT_FACTS_KEPT: usize = 256;
/// The most one read gives `git status`, then all its questions about the commits together, which have
/// less when the files took long.
const FILES_SHARE: Duration = Duration::from_secs(10);
const COMMITS_SHARE: Duration = Duration::from_secs(10);
const FIELD: char = '\u{1f}';

/// One read at a time across the app, however many pages ask.
static READING: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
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
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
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
#[cfg_attr(any(test, feature = "typescript"), derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorktreeActivity {
    /// The worktree's stamp as this read began.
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
    /// The base has the branch's work as other commits, as after a squash merge, also where it changed the
    /// same files since. False where none of its newest commits that were looked at has it. None when
    /// unread, or where Git cannot tell.
    pub(crate) in_base: Option<bool>,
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
    /// Asked once `commits` and `behind` are answered, which mostly tell it without Git.
    in_base: Answer<bool>,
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
            matches!(self.in_base, Answer::NotYet),
        ]
        .into_iter()
        .map(u32::from)
        .sum()
    }
}

/// What Git said that stands until a ref moves, each with the stamp of the refs it was read from.
#[derive(Default)]
struct Kept {
    /// By administrative folder.
    facts: HashMap<PathBuf, (u64, CommitFacts)>,
    /// By common folder and base branch: every worktree of a repository has the same answer.
    bases: HashMap<(PathBuf, String), (u64, String)>,
}

static COMMIT_FACTS: Mutex<Option<Kept>> = Mutex::new(None);

/// How many times the commit facts were read from Git, for the tests.
#[cfg(test)]
pub(crate) static COMMIT_READS: std::sync::atomic::AtomicUsize =
    std::sync::atomic::AtomicUsize::new(0);

/// How many times the base was read from Git, for the tests.
#[cfg(test)]
static BASE_READS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// Reads one worktree, named by its administrative id, never by a path the page sends. Returns
/// `None` while another read runs, or when the id names no worktree of this repository. Late only
/// when Git answered nothing in time.
pub(super) fn read_activity(
    root: &Path,
    id: &str,
    base_branch: Option<&str>,
    indexes: &PageIndexes,
    budget: &Budget,
) -> Result<Option<WorktreeActivity>, Late> {
    exclusively(|| read_worktree(root, id, base_branch, indexes, budget)).unwrap_or(Ok(None))
}

/// Runs `read` unless another read runs, and frees the place however `read` ends.
fn exclusively<T>(read: impl FnOnce() -> T) -> Option<T> {
    let _reading = Reading::take()?;
    Some(read())
}

/// The one place for a read; dropping it, on a panic too, frees the place. It stays on the thread
/// that took it.
struct Reading(std::marker::PhantomData<*const ()>);

impl Reading {
    fn take() -> Option<Self> {
        (!READING.swap(true, Ordering::Acquire)).then_some(Self(std::marker::PhantomData))
    }
}

impl Drop for Reading {
    fn drop(&mut self) {
        READING.store(false, Ordering::Release);
    }
}

/// The files come first and have most of the time; the questions about the commits have what is left,
/// also when the files were late. Late as a whole only when Git answered nothing.
fn read_worktree(
    root: &Path,
    id: &str,
    base_branch: Option<&str>,
    indexes: &PageIndexes,
    budget: &Budget,
) -> Result<Option<WorktreeActivity>, Late> {
    let base_branch = named_base(base_branch);
    let Some((admin, folder)) = resolve(root, id) else {
        return Ok(None);
    };
    let stamp = activity_stamp(&admin, base_branch);
    let files = uncommitted(&folder, indexes, &budget.share(FILES_SHARE));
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
        in_base: facts.in_base.known(),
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
    if !is_linked_id(id) {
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
    if let Ok(base) = base_of(admin, folder, base_branch, budget) {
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
        let has_own = matches!(&facts.commits, Answer::Known(commits) if !commits.is_empty());
        let base_moved = matches!(facts.behind, Answer::Known(1..));
        if !matches!(facts.commits, Answer::NotYet) && !matches!(facts.behind, Answer::NotYet) {
            let (common, committed) = (common_dir_of(admin), &facts.committed);
            facts.in_base.fill(&mut turn, |budget| {
                let base = base.map_err(Halt::Refused)?;
                let is_asked = !on_base && has_own && base_moved;
                Ok(is_asked && is_in_base(folder, &common, base, committed, budget)?)
            });
        }
    }
    keep_facts(admin, stamp, facts.clone());
    facts
}

fn held_facts(admin: &Path, stamp: u64) -> CommitFacts {
    let held = COMMIT_FACTS.lock().ok();
    held.as_ref()
        .and_then(|held| held.as_ref()?.facts.get(admin))
        .filter(|(kept, _)| *kept == stamp)
        .map_or_default(|(_, facts)| facts.clone())
}

fn keep_facts(admin: &Path, stamp: u64, facts: CommitFacts) {
    let Ok(mut guard) = COMMIT_FACTS.lock() else {
        return;
    };
    let held = &mut guard.get_or_insert_with(Kept::default).facts;
    if held.len() >= COMMIT_FACTS_KEPT {
        held.clear();
    }
    held.insert(admin.to_path_buf(), (stamp, facts));
}

/// The reference the base is measured at, asked of Git once for all the worktrees until one of the
/// refs it was read from moves, whoever moves it.
fn base_of(
    admin: &Path,
    folder: &Path,
    base_branch: Option<&str>,
    budget: &Budget,
) -> Result<Option<String>, Late> {
    let Some(branch) = base_branch else {
        return Ok(None);
    };
    let common = common_dir_of(admin);
    let stamp = base_stamp(&common, branch);
    let place = (common, branch.to_string());
    if let Ok(held) = COMMIT_FACTS.lock()
        && let Some((kept, reference)) = held.as_ref().and_then(|held| held.bases.get(&place))
        && *kept == stamp
    {
        return Ok(Some(reference.clone()));
    }
    #[cfg(test)]
    BASE_READS.fetch_add(1, Ordering::SeqCst);
    let base = unless_late(folder, budget, |read| base_reference(&read, branch))?;
    if let Some(reference) = &base
        && let Ok(mut guard) = COMMIT_FACTS.lock()
    {
        let bases = &mut guard.get_or_insert_with(Kept::default).bases;
        if bases.len() >= COMMIT_FACTS_KEPT {
            bases.clear();
        }
        bases.insert(place, (stamp, reference.clone()));
    }
    Ok(base)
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
    let mut paths = changed_in(folder, &range, budget)?;
    paths.sort();
    Ok(paths)
}

/// Whether the base has the work of `HEAD`, whose commits it has not. `committed` are the files those changed.
/// Refused where Git cannot tell.
fn is_in_base(
    folder: &Path,
    common: &Path,
    base: &str,
    committed: &Answer<Vec<String>>,
    budget: &Budget,
) -> Result<bool, Halt<LocalReadFailure>> {
    // That list leaves out a submodule, which `HEAD` may have moved.
    let has_submodules = folder.join(".gitmodules").exists();
    let changed = match committed {
        Answer::Known(paths) if !paths.is_empty() && !has_submodules => Some(paths.as_slice()),
        _ => None,
    };
    match work_in_base(folder, common, base, "HEAD", changed, budget)? {
        InMain::Merged(_) | InMain::AsOtherCommits(_) | InMain::NothingOfItsOwn => Ok(true),
        InMain::NotSeen => Ok(false),
        InMain::NotKnown => Err(Halt::Refused(LocalReadFailure::Refused)),
    }
}

fn changed_in(
    folder: &Path,
    range: &str,
    budget: &Budget,
) -> Result<Vec<String>, Halt<LocalReadFailure>> {
    let names = git_read(
        folder,
        &[
            "diff",
            "--name-only",
            "-z",
            "--no-renames",
            "--no-ext-diff",
            "--ignore-submodules=all",
            range,
            "--",
        ],
        budget,
    )?;
    Ok(names
        .split('\0')
        .filter(|path| !path.is_empty())
        .map(str::to_string)
        .collect())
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

fn uncommitted(
    folder: &Path,
    indexes: &PageIndexes,
    budget: &Budget,
) -> Result<WorktreeActivity, Late> {
    let read_at_ms = now_ms();
    let status = match repeated_local_git_read(folder, &STATUS, indexes, budget) {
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
    Ok(WorktreeActivity {
        uncommitted: paths.map(|paths| u32::try_from(paths.len()).unwrap_or(u32::MAX)),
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
        in_base: None,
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

/// The first `UNCOMMITTED_STATTED` paths, last changed first; those without a time, such as a removed
/// file, last. One stat per path, then a sort.
fn last_changed_first(folder: &Path, paths: &[(Change, String)]) -> Vec<UncommittedFile> {
    let mut timed: Vec<_> = paths
        .iter()
        .take(UNCOMMITTED_STATTED)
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
