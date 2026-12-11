//! The check's thread, its store under the app's data folder, and the answers to the page.
//!
//! One thread at macOS background quality of service looks every 60 s and starts a check of a
//! repository when the spec's conditions all hold; Check now asks the same thread. The page's
//! state is built from the store alone. A changed state emits `harness-improve-changed` with the
//! repository key: a re-read signal, never a notification.

pub(crate) mod actions;
pub(crate) mod check;
pub(crate) mod commands;
pub(crate) mod env;
pub(crate) mod schedule;
pub(crate) mod store;
pub(crate) mod view;

use check::{run_check, CheckEnd};
use env::Env;
use schedule::{Trigger, LOOK_MS};
use store::Store;

use super::contract::{ImproveState, Status};
use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::sync::{Arc, Condvar, LazyLock, Mutex};
use std::time::Duration;

/// Improve's state for `repo_root` from the store under `app_data`; never reads a config home.
pub fn state(app_data: &Path, repo_root: &Path) -> ImproveState {
    view::build(&Store::new(app_data), repo_root, cfg!(target_os = "macos"))
}

/// Where a check of a repository stands while it runs, or that one waits on a busy Mac.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Progress {
    pub(crate) kind: Status,
    pub(crate) done: u32,
    pub(crate) total: u32,
}

static PROGRESS: LazyLock<Mutex<HashMap<String, Progress>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn progress_map() -> std::sync::MutexGuard<'static, HashMap<String, Progress>> {
    PROGRESS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

pub(crate) fn progress(key: &str) -> Option<Progress> {
    progress_map().get(key).copied()
}

pub(crate) fn set_progress(key: &str, kind: Status, done: u32, total: u32) {
    progress_map().insert(key.to_string(), Progress { kind, done, total });
}

pub(crate) fn clear_progress(key: &str) {
    progress_map().remove(key);
}

/// The runtime one app holds: its world, its store and the Check now requests its thread takes.
pub(crate) struct Runtime {
    pub(crate) env: Arc<Env>,
    pub(crate) store: Store,
    requests: Mutex<VecDeque<String>>,
    wake: Condvar,
}

impl Runtime {
    pub(crate) fn new(env: Env) -> Self {
        let store = Store::new(&env.data);
        Self {
            env: Arc::new(env),
            store,
            requests: Mutex::new(VecDeque::new()),
            wake: Condvar::new(),
        }
    }

    fn queue(&self) -> std::sync::MutexGuard<'_, VecDeque<String>> {
        self.requests
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Asks the thread for a check of `key` now.
    pub(crate) fn request(&self, key: &str) {
        let mut queue = self.queue();
        if !queue.iter().any(|queued| queued == key) {
            queue.push_back(key.to_string());
        }
        self.wake.notify_all();
    }

    /// Takes a pending request for `key`, if any.
    pub(crate) fn take_request(&self, key: &str) -> bool {
        let mut queue = self.queue();
        let before = queue.len();
        queue.retain(|queued| queued != key);
        queue.len() != before
    }

    /// The next request, waiting up to `timeout` for one.
    fn next_request(&self, timeout: Duration) -> Option<String> {
        let queue = self.queue();
        let (mut queue, _) = self
            .wake
            .wait_timeout_while(queue, timeout, |queue| queue.is_empty())
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        queue.pop_front()
    }

    /// The 60 s look: starts a check of each noticed, granted repository whose conditions all
    /// hold, one after another. Answers what each started check did.
    pub(crate) fn look(&self) -> Vec<(String, CheckEnd)> {
        let env = &self.env;
        let now = env.clock.now_ms();
        let settings = self.store.settings();
        if !env.supported || !settings.enabled {
            return Vec::new();
        }
        let mut ended = Vec::new();
        for (key, mut repo) in self.store.repos() {
            if repo.notice_shown_at_ms.is_none() {
                continue;
            }
            if !(env.granted)(Path::new(&repo.root))
                || !schedule::time_holds(
                    now,
                    env.opened_at_ms,
                    repo.check_started_at_ms,
                    settings.interval,
                )
            {
                continue;
            }
            if !check::something_new(env, &repo, now) {
                if progress(&key).is_some_and(|running| running.kind == Status::Due) {
                    clear_progress(&key);
                    (env.changed)(&key);
                }
                continue;
            }
            let due_at = match repo.due_at_ms {
                Some(due_at) => due_at,
                None => {
                    repo.due_at_ms = Some(now);
                    if self.store.save_state(&key, &repo).is_err() {
                        continue;
                    }
                    now
                }
            };
            let overdue = schedule::overdue(now, due_at);
            if !schedule::busy_holds(&*env.gauge, overdue) {
                if progress(&key).is_none() {
                    set_progress(&key, Status::Due, 0, 0);
                    (env.changed)(&key);
                }
                continue;
            }
            clear_progress(&key);
            let end = run_check(self, &key, Trigger::Background { overdue });
            ended.push((key, end));
        }
        ended
    }

    /// Runs every queued Check now on the calling thread, as the thread would.
    #[cfg(test)]
    pub(crate) fn run_pending(&self) -> Vec<(String, CheckEnd)> {
        let mut ended = Vec::new();
        while let Some(key) = self.queue().pop_front() {
            let end = actions::run_requested(self, &key);
            ended.push((key, end));
        }
        ended
    }

    /// Runs requests and looks until the app ends. Never returns.
    fn run_forever(&self) {
        loop {
            match self.next_request(Duration::from_millis(LOOK_MS)) {
                Some(key) => {
                    actions::run_requested(self, &key);
                }
                None => {
                    self.look();
                }
            }
        }
    }
}

static RUNTIME: std::sync::OnceLock<Arc<Runtime>> = std::sync::OnceLock::new();

/// The app's runtime, once `start` ran.
pub(crate) fn installed() -> Option<Arc<Runtime>> {
    RUNTIME.get().cloned()
}

/// Puts the calling thread in macOS's background class; answers whether it is there.
pub(crate) fn enter_background() -> bool {
    #[cfg(target_os = "macos")]
    {
        crate::system_calls::macos::lower_current_thread_to_background() == 0
            && crate::system_calls::macos::current_thread_is_background()
    }
    #[cfg(not(target_os = "macos"))]
    {
        false
    }
}

/// Installs the runtime and, on macOS, starts its one background thread. Reads nothing under a
/// config home: the thread checks only repositories whose notice rendered.
pub(crate) fn start(env: Env) -> Arc<Runtime> {
    let runtime = Arc::new(Runtime::new(env));
    if RUNTIME.set(Arc::clone(&runtime)).is_err() {
        return installed().unwrap_or(runtime);
    }
    if runtime.env.supported {
        let thread_runtime = Arc::clone(&runtime);
        let spawned = std::thread::Builder::new()
            .name("harness-improve".into())
            .spawn(move || {
                if !enter_background() {
                    (thread_runtime.env.log)("harness improve: background class refused");
                    return;
                }
                thread_runtime.run_forever();
            });
        if spawned.is_err() {
            (runtime.env.log)("harness improve: thread not started");
        }
    }
    runtime
}

/// A folder left the app's list: deletes the history of every repository at it, inside it or
/// holding it. Reads and writes nothing but the store.
pub(crate) fn forget(folder: &Path) {
    let Some(runtime) = installed() else {
        return;
    };
    for key in runtime.store.forget(folder) {
        clear_progress(&key);
        (runtime.env.changed)(&key);
    }
}
