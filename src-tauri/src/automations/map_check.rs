//! The nightly map check's command (`docs/specs/2026-12-16-atlas-improves-by-itself.md`): fixed
//! rules over the opened folder's concepts, their files and Git (`vault_validation::check_map`),
//! with no agent and no network. It writes no file; the page keeps the result and the ledger.

// The network and other programs are refused here; Git runs through `crate::git`.
#![deny(clippy::disallowed_methods, clippy::disallowed_types)]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use confined_files::{DiskSource, MAX_EVIDENCE_TEXT_BYTES, ScanRoots, SourceRoot, VaultRoot};
use folder_answers::evidence::EvidenceRows;
use hardened_git::{CommitId, GitReadError, GitRunError, RepoPath, Repository};
use open_folder::{Cancellation, FolderMessage, OpenFolder};
use serde::Serialize;
use source_scan::place_folder;
use vault_document::{DocumentCache, LoadedVault};
use vault_validation::{
    ConnectedCode, EvidenceHistory, KeptHistory, MapCheck, MapCheckFinding, MapCode, check_map,
};

use crate::blocking::run_blocking;
use crate::coded_error::coded;
use crate::git::code_sources::CodeSources;
use crate::git::{hardened_repository, trusted_root, validate_vault_dir};
use crate::harness_improve::contract::CheckInterval;
use crate::harness_improve::runtime::env::Gauge;
use crate::harness_improve::runtime::{installed, schedule};

#[cfg(test)]
mod largest_vault;
#[cfg(test)]
mod tests;

/// The top of a repository.
static TOP: LazyLock<RepoPath> = LazyLock::new(RepoPath::root);

const FOLDER_UNREADABLE: &str = "map-check-folder-unreadable";
const GIT_FAILED: &str = "map-check-git-failed";
/// A run past this ends with nothing kept.
const TIME_LIMIT: Duration = Duration::from_mins(5);
/// Findings one answer carries; `total_findings` counts them all.
const MAX_FINDINGS: usize = 5_000;
/// Concepts one answer names as left out; `not_dated` counts them all.
const MAX_LEFT_OUT: usize = 5_000;
/// Git's refusal shown in a sentence: its first letters.
const DETAIL_MAX_CHARS: usize = 400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Outcome {
    Checked,
    NoGit,
    OverTime,
    Stopped,
}

/// `MapCheckResult` of `src/shared/lib/automations/tauri-map-check.ts`. An outcome other than
/// `Checked` carries no finding and counts nothing.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MapCheckResult {
    outcome: Outcome,
    branch: Option<String>,
    concepts: usize,
    compared: usize,
    not_dated: usize,
    /// The concepts `not_dated` counts, the first [`MAX_LEFT_OUT`] by slug.
    left_out: Vec<String>,
    has_code: bool,
    /// Whether a folder was not read that a person may have meant to be: too deep, past the walk's
    /// number of files, or refused by the system. One the walk skips by rule (build output,
    /// dependencies, hidden) does not count.
    partly_listed: bool,
    findings: Vec<MapCheckFinding>,
    total_findings: usize,
    wall_ms: u64,
    /// The app's own CPU time and that of the Git it started, over the run; what else the app did
    /// meanwhile is in it. 0 where the system does not say (Windows).
    cpu_ms: u64,
}

impl MapCheckResult {
    fn without_findings(outcome: Outcome, branch: Option<String>) -> Self {
        Self {
            outcome,
            branch,
            concepts: 0,
            compared: 0,
            not_dated: 0,
            left_out: Vec::new(),
            has_code: false,
            partly_listed: false,
            findings: Vec::new(),
            total_findings: 0,
            wall_ms: 0,
            cpu_ms: 0,
        }
    }

    fn checked(check: MapCheck, partly_listed: bool, branch: Option<String>) -> Self {
        let total_findings = check.findings.len();
        let mut findings = check.findings;
        findings.truncate(MAX_FINDINGS);
        let not_dated = check.left_out.len();
        let mut left_out = check.left_out;
        left_out.truncate(MAX_LEFT_OUT);
        Self {
            outcome: Outcome::Checked,
            branch,
            concepts: check.concepts,
            compared: check.compared,
            not_dated,
            left_out,
            has_code: check.has_code,
            partly_listed,
            findings,
            total_findings,
            wall_ms: 0,
            cpu_ms: 0,
        }
    }
}

/// The stop flag of each run by its id, put there by whichever comes first, the run or its stop:
/// the page may send both before the run begins.
static STOPS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> = LazyLock::new(Mutex::default);

fn stops() -> MutexGuard<'static, HashMap<String, Arc<AtomicBool>>> {
    STOPS.lock().unwrap_or_else(PoisonError::into_inner)
}

/// A run's place in [`STOPS`], given up when it is dropped.
struct Run {
    id: String,
    stop: Arc<AtomicBool>,
}

impl Run {
    fn begin(id: String) -> Self {
        let mut stops = stops();
        // A stop that came after its run ended left a flag no run holds.
        stops.retain(|known, stop| *known == id || Arc::strong_count(stop) > 1);
        let stop = Arc::clone(stops.entry(id.clone()).or_default());
        Self { id, stop }
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        stops().remove(&self.id);
    }
}

/// Checks the granted folder at `root_path`; `run_id` is the name [`stop_map_check`] ends it by.
///
/// Quitting stops the run ([`stop_all_on_exit`]) and then waits for it as for a command that writes
/// (`crate::blocking`), so its Git is ended rather than left to finish its walk.
#[tauri::command]
pub(crate) async fn run_map_check(
    root_path: String,
    run_id: String,
) -> Result<MapCheckResult, String> {
    let run = Run::begin(run_id);
    let vault_dir =
        validate_vault_dir(&root_path).map_err(|code| coded(FOLDER_UNREADABLE, code))?;
    run_blocking(move || check_folder(&vault_dir, Arc::clone(&run.stop), TIME_LIMIT)).await
}

/// Ends the run `run_id`, its Git included, now or as soon as it begins.
#[tauri::command]
pub(crate) fn stop_map_check(run_id: String) {
    stops()
        .entry(run_id)
        .or_default()
        .store(true, Ordering::Relaxed);
}

/// The app is quitting: every run is told to stop. Each ends its Git within milliseconds.
pub(crate) fn stop_all_on_exit() {
    stop_every(&stops());
}

fn stop_every(stops: &HashMap<String, Arc<AtomicBool>>) {
    for stop in stops.values() {
        stop.store(true, Ordering::Relaxed);
    }
}

/// Whether a scheduled check may start now: Harness Improve's two minutes after opening, normal
/// memory pressure and both load averages under half the cores. An `overdue` check, due for 24
/// hours, no longer waits for the load.
#[tauri::command(async)]
pub(crate) fn map_check_may_start(overdue: bool) -> bool {
    crate::blocking::in_place(|| {
        installed().is_some_and(|runtime| {
            let env = &runtime.env;
            // Only macOS has a gauge. Waiting for a reading that never comes would make every check
            // elsewhere a day late, so there the two minutes alone decide.
            let gauge = env.supported.then_some(&*env.gauge);
            may_start(env.clock.now_ms(), env.opened_at_ms, gauge, overdue)
        })
    })
}

fn may_start(now_ms: u64, opened_at_ms: u64, gauge: Option<&dyn Gauge>, overdue: bool) -> bool {
    schedule::time_holds(now_ms, opened_at_ms, None, CheckInterval::H24)
        && gauge.is_none_or(|gauge| schedule::busy_holds(gauge, overdue))
}

fn check_folder(
    vault_dir: &Path,
    stop: Arc<AtomicBool>,
    limit: Duration,
) -> Result<MapCheckResult, String> {
    let (started, cpu_before) = (Instant::now(), cpu_time());
    let asked_to_stop = Arc::clone(&stop);
    let ended = move || stop.load(Ordering::Relaxed) || started.elapsed() >= limit;
    let mut result = judge(vault_dir, ended, &asked_to_stop)?;
    result.wall_ms = milliseconds(started.elapsed());
    result.cpu_ms = milliseconds(cpu_time().saturating_sub(cpu_before));
    Ok(result)
}

fn milliseconds(time: Duration) -> u64 {
    u64::try_from(time.as_millis()).unwrap_or(u64::MAX)
}

fn judge(
    vault_dir: &Path,
    ended: impl Fn() -> bool + Clone + Send + Sync + 'static,
    asked_to_stop: &AtomicBool,
) -> Result<MapCheckResult, String> {
    let mut branch = None;
    match check_repository(vault_dir, ended, &mut branch) {
        Ok(Some((check, partly_listed))) => {
            Ok(MapCheckResult::checked(check, partly_listed, branch))
        }
        Ok(None) => Ok(MapCheckResult::without_findings(Outcome::NoGit, None)),
        Err(Unfinished::Git(GitReadError::Run(GitRunError::Stopped))) => {
            let outcome = if asked_to_stop.load(Ordering::Relaxed) {
                Outcome::Stopped
            } else {
                Outcome::OverTime
            };
            Ok(MapCheckResult::without_findings(outcome, branch))
        }
        Err(Unfinished::Git(error)) => Err(git_failed(&error.to_string())),
        Err(Unfinished::Refused(why)) => Err(git_failed(why)),
        // No detail: the reader's own names the file.
        Err(Unfinished::FolderUnreadable) => Err(coded(FOLDER_UNREADABLE, "")),
    }
}

/// Why a check has no answer.
enum Unfinished {
    Git(GitReadError),
    Refused(&'static str),
    FolderUnreadable,
}

impl From<GitReadError> for Unfinished {
    fn from(error: GitReadError) -> Self {
        Self::Git(error)
    }
}

/// What Git said, as one short line of plain letters: it is a repository's text, not Atlas's.
fn git_failed(detail: &str) -> String {
    let plain: String = detail
        .chars()
        .map(|letter| if letter.is_control() { ' ' } else { letter })
        .take(DETAIL_MAX_CHARS)
        .collect();
    coded(GIT_FAILED, plain)
}

/// The top of the repository `vault_dir` is in, `None` outside any. Git also answers with a refusal
/// for a repository it does not trust, as on a drive another account wrote, so `None` is said only
/// where no `.git` lies at the folder or above it.
fn repository_root(
    vault_dir: &Path,
    ended: impl Fn() -> bool + Send + Sync + 'static,
) -> Result<Option<PathBuf>, Unfinished> {
    let has_git_above = || {
        let mut folders = vault_dir.ancestors();
        folders.any(|folder| std::fs::symlink_metadata(folder.join(".git")).is_ok())
    };
    let located = hardened_repository(vault_dir)
        .stopping_when(ended)
        .located_top_level();
    match located {
        Ok(top) => match trusted_root(vault_dir, top) {
            Some(root) => Ok(Some(root)),
            None if has_git_above() => Err(Unfinished::Refused(
                "the repository around this folder is not one Atlas reads",
            )),
            None => Ok(None),
        },
        Err(GitReadError::Failed { .. }) if !has_git_above() => Ok(None),
        Err(error) => Err(error.into()),
    }
}

/// The check and whether a folder was missed; `None` outside a repository. `branch`
/// takes the checked-out branch as soon as it is known, for a run that then ends early.
fn check_repository(
    vault_dir: &Path,
    ended: impl Fn() -> bool + Clone + Send + Sync + 'static,
    branch: &mut Option<String>,
) -> Result<Option<(MapCheck, bool)>, Unfinished> {
    let Some(repo_root) = repository_root(vault_dir, ended.clone())? else {
        return Ok(None);
    };
    let repository = hardened_repository(&repo_root).stopping_when(ended.clone());
    *branch = repository.checked_out_branch()?;
    let placed = place_folder(&repo_root, vault_dir)
        .map_err(|_| Unfinished::Refused("the folder's name cannot be put to Git"))?;
    // A folder that cannot be listed would read as one without notes.
    std::fs::read_dir(vault_dir).map_err(|_| Unfinished::FolderUnreadable)?;
    let vault = VaultRoot::open(vault_dir).map_err(|_| Unfinished::FolderUnreadable)?;
    let (loaded, unreadable) = LoadedVault::load_readable(&vault, &DocumentCache::new())
        .map_err(|_| Unfinished::FolderUnreadable)?;
    let source_root = ScanRoots::new(repo_root.clone(), repo_root.clone())
        .ok()
        .and_then(|roots| roots.allow(&repo_root, "repository").ok())
        .ok_or(Unfinished::FolderUnreadable)?;
    let history = EvidenceHistory {
        repository: &repository,
        vault_scope: &placed.path,
        repo_scope: &RepoPath::root(),
        repo_files: &DiskSource::new(&source_root, MAX_EVIDENCE_TEXT_BYTES),
        repo_root: &source_root,
        kept: &KeptHistory::default(),
    };
    let head = head_of(&repository, &placed.path)?;
    let code = CodeSources::of(vault_dir, &repo_root);
    let folders: Vec<Option<CodeFolder>> = code
        .sources
        .iter()
        .skip(1)
        .map(|source| {
            let folder = source
                .reached
                .then(|| CodeFolder::open(Path::new(&source.root), ended.clone()));
            folder.transpose().map(Option::flatten)
        })
        .collect::<Result<_, GitReadError>>()?;
    let kept = KeptHistory::default();
    let placed = MapCode {
        place_of: if folders.is_empty() {
            HashMap::new()
        } else {
            let mut folder = OpenFolder::new(vault, 1);
            folder.open(&Cancellation::default(), &mut |_: FolderMessage| {});
            EvidenceRows::of(&folder).sources_by_path(&code.choice)
        },
        connected: folders
            .iter()
            .map(|folder| folder.as_ref().map(|folder| folder.code(&kept)))
            .collect(),
    };
    let documents = loaded.documents();
    let check = check_map(documents, &unreadable, &history, head.as_ref(), &placed)?;
    Ok(Some((check, loaded.walk_notice().missed_a_folder())))
}

/// A connected code folder as the check reads it.
struct CodeFolder {
    repository: Repository,
    files: DiskSource,
    root: SourceRoot,
    head: CommitId,
}

impl CodeFolder {
    /// `None` for a folder that cannot be read or has no commit.
    fn open(
        root: &Path,
        ended: impl Fn() -> bool + Send + Sync + 'static,
    ) -> Result<Option<Self>, GitReadError> {
        let repository = hardened_repository(root).stopping_when(ended);
        let Some(head) = repository.head()? else {
            return Ok(None);
        };
        let allowed = ScanRoots::new(root.to_path_buf(), root.to_path_buf()).ok();
        let allowed = allowed.and_then(|roots| roots.allow(root, "code folder").ok());
        Ok(allowed.map(|root| Self {
            repository,
            files: DiskSource::new(&root, MAX_EVIDENCE_TEXT_BYTES),
            root,
            head,
        }))
    }

    fn code<'a>(&'a self, kept: &'a KeptHistory) -> ConnectedCode<'a> {
        ConnectedCode {
            history: EvidenceHistory {
                repository: &self.repository,
                // No document is read here.
                vault_scope: &TOP,
                repo_scope: &TOP,
                repo_files: &self.files,
                repo_root: &self.root,
                kept,
            },
            from: self.head.clone(),
        }
    }
}

/// The commit the whole check reads from, `None` before the first one. `rev-parse` refuses alike
/// for no commit yet and for a `HEAD` it cannot read; `status` tells them apart.
fn head_of(repository: &Repository, scope: &RepoPath) -> Result<Option<CommitId>, GitReadError> {
    if let Some(head) = repository.head()? {
        return Ok(Some(head));
    }
    let tree = repository.working_tree(std::slice::from_ref(scope))?;
    Ok(tree.head.commit().cloned())
}

/// User and system time of this process and of the children it has waited for.
#[cfg(target_os = "macos")]
fn cpu_time() -> Duration {
    use crate::system_calls::macos::{host::timebase, processes::resource_usage_v2};
    let Some(usage) = libc::pid_t::try_from(std::process::id())
        .ok()
        .and_then(resource_usage_v2)
    else {
        return Duration::ZERO;
    };
    let units = [
        usage.ri_user_time,
        usage.ri_system_time,
        usage.ri_child_user_time,
        usage.ri_child_system_time,
    ]
    .into_iter()
    .fold(0u128, |sum, part| sum + u128::from(part));
    let (numer, denom) = timebase();
    let nanoseconds = units * u128::from(numer) / u128::from(denom.max(1));
    Duration::from_nanos(u64::try_from(nanoseconds).unwrap_or(u64::MAX))
}

#[cfg(not(target_os = "macos"))]
fn cpu_time() -> Duration {
    Duration::ZERO
}
