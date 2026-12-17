//! The nightly map check's command (`docs/specs/2026-12-16-atlas-improves-by-itself.md`): fixed
//! rules over the opened folder's concepts, their files and Git (`vault_validation::check_map`),
//! with no agent and no network. It writes no file; the page keeps the result and the ledger.

// The network and other programs are refused here; Git runs through `crate::git`.
#![deny(clippy::disallowed_methods)]

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use confined_files::{DiskSource, MAX_EVIDENCE_TEXT_BYTES, ScanRoots, VaultRoot};
use hardened_git::{GitReadError, GitRunError, RepoPath, Repository};
use serde::Serialize;
use source_scan::place_folder;
use vault_document::{DocumentCache, LoadedVault};
use vault_validation::{EvidenceHistory, KeptHistory, MapCheck, MapCheckFinding, check_map};

use crate::coded_error::coded;
use crate::git::{find_repo_root, hardened_repository, validate_vault_dir};
use crate::harness_improve::contract::CheckInterval;
use crate::harness_improve::runtime::env::Gauge;
use crate::harness_improve::runtime::{installed, schedule};

#[cfg(test)]
mod largest_vault;
#[cfg(test)]
mod tests;

const FOLDER_UNREADABLE: &str = "map-check-folder-unreadable";
const GIT_FAILED: &str = "map-check-git-failed";
/// A run past this ends with nothing kept.
const TIME_LIMIT: Duration = Duration::from_secs(5 * 60);
/// Findings one answer carries; `total_findings` counts them all.
const MAX_FINDINGS: usize = 5_000;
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
    has_code: bool,
    /// Whether the folder holds notes this check was not given: past the walk's depth or number of
    /// files, or in a build output folder.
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
        Self {
            outcome: Outcome::Checked,
            branch,
            concepts: check.concepts,
            compared: check.compared,
            not_dated: check.not_dated,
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
/// The work has a thread of its own and is not awaited at quit, as a command that writes is
/// (`crate::blocking`): it leaves nothing half done, and its Git ends with the pipe it writes to.
#[tauri::command]
pub(crate) async fn run_map_check(
    root_path: String,
    run_id: String,
) -> Result<MapCheckResult, String> {
    let run = Run::begin(run_id);
    let vault_dir =
        validate_vault_dir(&root_path).map_err(|code| coded(FOLDER_UNREADABLE, code))?;
    tauri::async_runtime::spawn_blocking(move || {
        check_folder(&vault_dir, Arc::clone(&run.stop), TIME_LIMIT)
    })
    .await
    .map_err(|_| coded(GIT_FAILED, "the check ended early"))?
}

/// Ends the run `run_id`, its Git included, now or as soon as it begins.
#[tauri::command]
pub(crate) fn stop_map_check(run_id: String) {
    stops()
        .entry(run_id)
        .or_default()
        .store(true, Ordering::Relaxed);
}

/// Whether a scheduled check may start now: Harness Improve's two minutes after opening, normal
/// memory pressure and both load averages under half the cores. An `overdue` check, due for 24
/// hours, no longer waits for the load.
#[tauri::command(async)]
pub(crate) fn map_check_may_start(overdue: bool) -> bool {
    installed().is_some_and(|runtime| {
        let env = &runtime.env;
        // Only macOS has a gauge. Waiting for a reading that never comes would make every check
        // elsewhere a day late, so there the two minutes alone decide.
        let gauge = env.supported.then_some(&*env.gauge);
        may_start(env.clock.now_ms(), env.opened_at_ms, gauge, overdue)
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
    ended: impl Fn() -> bool + Send + Sync + 'static,
    asked_to_stop: &AtomicBool,
) -> Result<MapCheckResult, String> {
    let Some(repo_root) = find_repo_root(vault_dir).map_err(|error| git_failed(&error))? else {
        return Ok(MapCheckResult::without_findings(Outcome::NoGit, None));
    };
    let branch = crate::git::recheck::checked_out_branch(&repo_root);
    let repository = hardened_repository(&repo_root).stopping_when(ended);
    match check_repository(vault_dir, &repo_root, &repository)? {
        Ok((check, partly_listed)) => Ok(MapCheckResult::checked(check, partly_listed, branch)),
        Err(GitReadError::Run(GitRunError::Stopped)) => {
            let outcome = if asked_to_stop.load(Ordering::Relaxed) {
                Outcome::Stopped
            } else {
                Outcome::OverTime
            };
            Ok(MapCheckResult::without_findings(outcome, branch))
        }
        Err(error) => Err(git_failed(&error.to_string())),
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

/// The check and whether part of the folder was not listed, or why Git ended it; the outer error is a folder that could not be read. That one
/// carries no detail, because the reader's own names the file.
fn check_repository(
    vault_dir: &Path,
    repo_root: &Path,
    repository: &Repository,
) -> Result<Result<(MapCheck, bool), GitReadError>, String> {
    let unreadable = || coded(FOLDER_UNREADABLE, "");
    let placed = place_folder(repo_root, vault_dir)
        .map_err(|_| git_failed("the folder's name cannot be put to Git"))?;
    let vault = VaultRoot::open(vault_dir).map_err(|_| unreadable())?;
    let loaded = LoadedVault::load(&vault, &DocumentCache::new()).map_err(|_| unreadable())?;
    let source_root = ScanRoots::new(repo_root.to_path_buf(), repo_root.to_path_buf())
        .ok()
        .and_then(|roots| roots.allow(repo_root, "repository").ok())
        .ok_or_else(unreadable)?;
    let history = EvidenceHistory {
        repository,
        vault_scope: &placed.path,
        repo_scope: &RepoPath::root(),
        repo_files: &DiskSource::new(&source_root, MAX_EVIDENCE_TEXT_BYTES),
        repo_root: &source_root,
        kept: &KeptHistory::default(),
    };
    let partly_listed = !loaded.walk_notice().is_empty();
    Ok(head_of(repository, &placed.path)
        .and_then(|head| check_map(loaded.documents(), &history, head.as_ref()))
        .map(|check| (check, partly_listed)))
}

/// The commit the whole check reads from, `None` before the first one. `rev-parse` refuses alike
/// for no commit yet and for a `HEAD` it cannot read; `status` tells them apart.
fn head_of(
    repository: &Repository,
    scope: &RepoPath,
) -> Result<Option<hardened_git::CommitId>, GitReadError> {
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
