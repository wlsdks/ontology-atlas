//! Puts a pinned npx adapter into npx's cache without starting an agent. The download runs on a
//! thread the app owns, so closing the chat panel does not cancel it, and one runtime has at
//! most one fetch: a later request waits on the one in flight instead of starting a second npx.
//! It is the session launch's own npx download moved ahead of the session, so only runtimes a
//! session may start can fetch, and the npx process dies with the app as a session does.

use std::collections::HashMap;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use crate::acp::detection::search_path::is_node_modules_bin;
use crate::acp::install::child_run::{Watch, run_to_end};
use crate::acp::install::failure::{InstallError, Reason};
use crate::acp::launch::AcpLaunch;
use crate::acp::launch::npx_cache::{self, NpxCachePreflight, NpxEntryHealth, place};
use crate::acp::session::agent_process::terminate_tree;
use crate::child_process::process_key::ProcessKey;

/// What a request found; the screen needs only whether to go on to the session start.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum AdapterReadiness {
    /// Nothing for the app to fetch (a runtime the session start refuses, not an npx launch, or
    /// a cache it cannot see): the session start behaves as it did before this fetch existed.
    NotApplicable,
    Ready,
    Fetched,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CacheCheck {
    NotApplicable,
    Ready,
    Fetch,
}

impl CacheCheck {
    /// A failed heal goes to the session start, which already reports its reason.
    pub(crate) fn from_preflight(preflight: &NpxCachePreflight) -> Self {
        match preflight {
            NpxCachePreflight::CacheReady => Self::Ready,
            NpxCachePreflight::FirstDownload | NpxCachePreflight::HealedBrokenEntry { .. } => {
                Self::Fetch
            }
            NpxCachePreflight::NotNpx
            | NpxCachePreflight::CacheUnknown
            | NpxCachePreflight::HealFailed { .. } => Self::NotApplicable,
        }
    }
}

type FetchOutcome = Result<(), InstallError>;

/// How often a request that joined another's fetch looks at its own Stop.
const STOP_POLL: Duration = Duration::from_millis(200);

#[derive(Default)]
struct FetchJob {
    outcome: Mutex<Option<FetchOutcome>>,
    finished: Condvar,
    /// The npx process group's leader, so the app's exit can end it.
    process: Mutex<Option<ProcessKey>>,
    /// Requests blocked on this fetch; tests observe a join through it.
    waiters: std::sync::atomic::AtomicUsize,
}

impl FetchJob {
    fn publish(&self, outcome: FetchOutcome) {
        *self.outcome.lock().unwrap_or_else(PoisonError::into_inner) = Some(outcome);
        self.finished.notify_all();
    }

    /// With `stop`, returns once it is pressed and leaves the fetch to whoever started it.
    fn wait(&self, stop: Option<&AtomicBool>) -> FetchOutcome {
        let mut slot = self.outcome.lock().unwrap_or_else(PoisonError::into_inner);
        loop {
            if let Some(outcome) = slot.as_ref() {
                return outcome.clone();
            }
            slot = if let Some(stop) = stop {
                if stop.load(Ordering::SeqCst) {
                    return Err(Reason::Stopped.into());
                }
                self.finished
                    .wait_timeout(slot, STOP_POLL)
                    .unwrap_or_else(PoisonError::into_inner)
                    .0
            } else {
                self.finished
                    .wait(slot)
                    .unwrap_or_else(PoisonError::into_inner)
            };
        }
    }
}

/// Tauri state: the fetches in flight, per runtime id.
#[derive(Default, Clone)]
pub(crate) struct AdapterFetches {
    state: Arc<Mutex<State>>,
    /// Rings when a state a caller may wait on has changed.
    changed: Arc<Condvar>,
    closing: Arc<AtomicBool>,
}

#[derive(Default)]
struct State {
    in_flight: HashMap<String, Arc<FetchJob>>,
    /// Requests that look for the programs to fetch with, one entry each.
    preparing: Vec<String>,
    removing: Option<String>,
}

/// While it lives, no removal of this agent takes the programs its request has found.
#[must_use]
pub(crate) struct Preparing<'a> {
    fetches: &'a AdapterFetches,
    runtime_id: &'a str,
}

impl Drop for Preparing<'_> {
    fn drop(&mut self) {
        let mut state = self.fetches.hold();
        if let Some(at) = state.preparing.iter().position(|id| id == self.runtime_id) {
            state.preparing.swap_remove(at);
        }
        self.fetches.changed.notify_all();
    }
}

/// While it lives, no request for this agent looks for programs.
#[must_use]
pub(crate) struct NoFetch<'a>(&'a AdapterFetches);

impl Drop for NoFetch<'_> {
    fn drop(&mut self) {
        self.0.hold().removing = None;
        self.0.changed.notify_all();
    }
}

impl AdapterFetches {
    fn hold(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn is_fetching(&self, runtime_id: &str) -> bool {
        self.hold().in_flight.contains_key(runtime_id)
    }

    /// Waits until a removal of this agent is over. `None` when the app is closing.
    pub(crate) fn prepare<'a>(&'a self, runtime_id: &'a str) -> Option<Preparing<'a>> {
        let mut state = self
            .changed
            .wait_while(self.hold(), |state| {
                state.removing.as_deref() == Some(runtime_id)
                    && !self.closing.load(Ordering::SeqCst)
            })
            .unwrap_or_else(PoisonError::into_inner);
        if self.closing.load(Ordering::SeqCst) {
            return None;
        }
        state.preparing.push(runtime_id.to_string());
        Some(Preparing {
            fetches: self,
            runtime_id,
        })
    }

    /// `None` while a fetch of this agent runs. A request that only looks for programs is waited
    /// for, a few seconds at most: it ends, or it fetches.
    pub(crate) fn hold_for_removal(&self, runtime_id: &str) -> Option<NoFetch<'_>> {
        let mut state = self
            .changed
            .wait_while(self.hold(), |state| {
                !state.in_flight.contains_key(runtime_id)
                    && state.preparing.iter().any(|id| id == runtime_id)
            })
            .unwrap_or_else(PoisonError::into_inner);
        if state.in_flight.contains_key(runtime_id) {
            return None;
        }
        state.removing = Some(runtime_id.to_string());
        Some(NoFetch(self))
    }

    /// Called by the running fetch once npx is spawned. A child spawned after `terminate_all`
    /// collected the processes would miss it, so this ends the tree itself once the app is closing.
    pub(crate) fn record_process(&self, runtime_id: &str, key: ProcessKey) {
        if let Some(job) = self.hold().in_flight.get(runtime_id) {
            *job.process.lock().unwrap_or_else(PoisonError::into_inner) = Some(key);
        }
        if self.closing.load(Ordering::SeqCst) {
            let _ = terminate_tree(key);
        }
    }

    /// The app is exiting: no new fetch starts, and each running npx tree ends. Left running it
    /// would download with the app closed, and the next launch's heal would delete under it.
    pub(crate) fn terminate_all(&self) {
        self.closing.store(true, Ordering::SeqCst);
        let keys: Vec<ProcessKey> = self
            .hold()
            .in_flight
            .values()
            .filter_map(|job| *job.process.lock().unwrap_or_else(PoisonError::into_inner))
            .collect();
        self.changed.notify_all();
        for key in keys {
            let _ = terminate_tree(key);
        }
    }

    /// Joins the fetch in flight, or runs `check` and, if the cache needs it, starts `run` on its
    /// own thread; either way it blocks until that fetch ends. `check` runs under the lock, so
    /// its heal never deletes an entry a fetch is writing. A runtime the session start refuses
    /// (`chat_eligible`) reaches neither `check` nor `run`: this is the native guard, since the
    /// page's own filter cannot be trusted.
    pub(crate) fn ensure<C, R>(
        &self,
        runtime_id: &str,
        check: C,
        run: R,
    ) -> Result<AdapterReadiness, InstallError>
    where
        C: FnOnce() -> CacheCheck,
        R: FnOnce() -> FetchOutcome + Send + 'static,
    {
        self.ensure_until(None, runtime_id, check, run)
    }

    /// [`Self::ensure`] for a press with its own Stop. A fetch this call started ends through its
    /// own process; one it joined goes on for the request that started it.
    pub(crate) fn ensure_until<C, R>(
        &self,
        stop: Option<&AtomicBool>,
        runtime_id: &str,
        check: C,
        run: R,
    ) -> Result<AdapterReadiness, InstallError>
    where
        C: FnOnce() -> CacheCheck,
        R: FnOnce() -> FetchOutcome + Send + 'static,
    {
        if !crate::acp::registry::chat_eligible(runtime_id) {
            return Ok(AdapterReadiness::NotApplicable);
        }
        let (job, stop) = {
            let mut state = self.hold();
            if let Some(job) = state.in_flight.get(runtime_id) {
                (Arc::clone(job), stop)
            } else {
                match check() {
                    CacheCheck::NotApplicable => return Ok(AdapterReadiness::NotApplicable),
                    CacheCheck::Ready => return Ok(AdapterReadiness::Ready),
                    CacheCheck::Fetch => {}
                }
                if self.closing.load(Ordering::SeqCst) {
                    return Err(Reason::Stopped.into());
                }
                let job = Arc::new(FetchJob::default());
                self.spawn_owner(runtime_id.to_string(), Arc::clone(&job), run)?;
                state
                    .in_flight
                    .insert(runtime_id.to_string(), Arc::clone(&job));
                self.changed.notify_all();
                (job, None)
            }
        };
        job.waiters.fetch_add(1, Ordering::SeqCst);
        job.wait(stop).map(|()| AdapterReadiness::Fetched)
    }

    /// The job is registered only once its thread exists, so a refused thread leaves no ownerless
    /// job for later requests to wait on forever. The caller holds the map lock until it has
    /// registered the job, and the thread needs that lock to remove it, so the order holds.
    fn spawn_owner<R>(&self, runtime_id: String, job: Arc<FetchJob>, run: R) -> FetchOutcome
    where
        R: FnOnce() -> FetchOutcome + Send + 'static,
    {
        let state = Arc::clone(&self.state);
        std::thread::Builder::new()
            .name("acp-adapter-fetch".into())
            .spawn(move || {
                // A panic must still wake the waiters, or every later start for this runtime hangs.
                let outcome = std::panic::catch_unwind(std::panic::AssertUnwindSafe(run))
                    .unwrap_or_else(|_| Err(InstallError::failed("the download panicked")));
                // Removed before publishing, so a request after the wake reads the cache, not this job.
                state
                    .lock()
                    .unwrap_or_else(PoisonError::into_inner)
                    .in_flight
                    .remove(&runtime_id);
                job.publish(outcome);
            })
            .map(|_| ())
            .map_err(|err| InstallError::failed(format!("no thread for the download: {err}")))
    }
}

/// `npx -y [flags] --package=<spec> -- node --version`. npx keys its cache by the spec alone,
/// so this fills the entry `npx -y <spec>` launches from while running only `node --version`.
pub(crate) fn fetch_args(launch: &AcpLaunch) -> Option<Vec<String>> {
    let package = npx_cache::npx_launch_package(launch)?;
    let at = launch.args.iter().position(|arg| arg == package)?;
    let mut args = launch.args.get(..at)?.to_vec();
    args.push(format!("--package={package}"));
    args.extend(["--", "node", "--version"].map(String::from));
    Some(args)
}

/// The fetch needs no package's own bins, and a vault's or repository's `node_modules/.bin` on
/// an inherited PATH could shadow `node` (the session strips such entries too).
pub(crate) fn path_without_package_bins(path_env: &str) -> String {
    let kept = std::env::split_paths(path_env)
        .filter(|dir| !dir.as_os_str().is_empty() && !is_node_modules_bin(dir));
    std::env::join_paths(kept).map_or_default(|joined| joined.to_string_lossy().to_string())
}

/// The session's own download used the same bound before this fetch existed.
const FETCH_DEADLINE: Duration = Duration::from_mins(20);
const PROGRESS_INTERVAL: Duration = Duration::from_secs(1);

pub(crate) struct FetchPlan {
    pub runtime_id: String,
    pub launch: AcpLaunch,
    /// Where the bytes received so far are measured, unless npm names another cache.
    pub entry: PathBuf,
    pub home: Option<PathBuf>,
    /// App data, never the vault, as for the session.
    pub working_dir: PathBuf,
}

/// The one fetch command: the setup sheet shows its program and arguments, and `run_fetch` runs it.
pub(crate) fn fetch_command(plan: &FetchPlan) -> Result<Command, InstallError> {
    let args = fetch_args(&plan.launch)
        .ok_or_else(|| InstallError::failed("the connector does not start through npx"))?;
    let mut command = Command::new(&plan.launch.program);
    crate::child_process::no_console::hide_console(&mut command);
    command
        .args(&args)
        .current_dir(&plan.working_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    set_environment(plan, &mut command);
    Ok(command)
}

fn set_environment(plan: &FetchPlan, command: &mut Command) {
    crate::acp::launch::runtime_environment::apply_runtime_environment(
        command,
        &plan.runtime_id,
        &path_without_package_bins(&plan.launch.path_env),
    );
}

/// Runs the fetch where its whole tree can be ended, hands its process to `on_spawn`, and reports
/// the bytes in the cache entry about once a second. A fetch that ends otherwise leaves no entry
/// it made. Success is npm's word, not the entry's shape: a cache whose place nobody could tell
/// must not block the session, which runs npx itself. The place of an entry that is whole is kept,
/// so the next look finds the connector there.
pub(crate) fn run_fetch(
    plan: &FetchPlan,
    on_spawn: &dyn Fn(ProcessKey),
    report: &dyn Fn(u64),
) -> FetchOutcome {
    let package = npx_cache::npx_launch_package(&plan.launch).unwrap_or_default();
    let root = place::ask_npm(
        &plan.launch,
        |command| set_environment(plan, command),
        &plan.working_dir,
    );
    let entry = root.as_deref().map_or_else(
        || plan.entry.clone(),
        |root| npx_cache::npx_cache_entry_dir(root, package),
    );
    let entry_existed = entry.exists();
    let outcome = run_to_end(
        fetch_command(plan)?,
        &Watch {
            limit: FETCH_DEADLINE,
            every: PROGRESS_INTERVAL,
            stop: None,
            on_start: on_spawn,
            on_line: &|_| {},
            on_look: &|| report(npx_cache::dir_size_bytes(&entry)),
        },
    )
    .map_err(InstallError::npm);
    if outcome.is_err() && !entry_existed {
        let _ = std::fs::remove_dir_all(&entry);
    }
    if outcome.is_ok() {
        if npx_cache::npx_entry_health(&entry, package) != NpxEntryHealth::Usable {
            log::warn!("the connector was fetched and is not where npm's cache should be");
        } else if let (Some(root), Some(home)) = (&root, &plan.home) {
            place::remember(&plan.working_dir, home, root);
        }
    }
    outcome
}

#[cfg(test)]
mod tests;
