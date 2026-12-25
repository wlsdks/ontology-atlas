//! Where a question's work goes once it took what it needs of the held folder: the app's split
//! (`src-tauri/crates/vault-screens/src/open_vault/pool.rs`), so a screen under test waits for what the app's would. The
//! thread that reads the lines is the folder's turn.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Mutex, PoisonError, mpsc};

use serde::Serialize;

use super::written;

/// The pool the app works a question out on.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Pool {
    Layout,
    Search,
    Read,
    /// The app starts a thread of its own for each (`run_blocking`).
    Blocking,
}

/// The app's counts, `SEARCH_THREADS` and `READ_THREADS`.
const SEARCH_THREADS: usize = 2;
const READ_THREADS: usize = 3;
/// More than one screen asks of Git at once.
const BLOCKING_THREADS: usize = 4;

/// A worker panicked; the app's command would fail, and the fake must fail its test.
const PANICKED: &str = "serve-panicked";

pub(super) type Written = serde_json::Result<Vec<u8>>;
type Work = Box<dyn FnOnce() -> Written + Send>;

/// An answer, or the work that is left of it and where it belongs.
pub(super) enum Reply {
    Now(Written),
    After(Pool, Work),
}

impl Reply {
    /// What `taken` still has to work out, or why nothing was taken.
    pub(super) fn after<T, R, E>(
        pool: Pool,
        taken: Result<T, &'static str>,
        work: impl FnOnce(T) -> Result<R, E> + Send + 'static,
    ) -> Self
    where
        T: Send + 'static,
        R: Serialize,
        E: ToString,
    {
        match taken {
            Ok(taken) => Self::After(pool, Box::new(move || written(work(taken)))),
            Err(code) => Self::Now(written::<(), _>(Err(code))),
        }
    }

    pub(super) fn written(self) -> Written {
        match self {
            Self::Now(written) => written,
            Self::After(_, work) => work(),
        }
    }
}

type Job = Box<dyn FnOnce() + Send>;

struct Workers(mpsc::Sender<Job>);

impl Workers {
    fn start(threads: usize) -> Self {
        let (sender, jobs) = mpsc::channel::<Job>();
        let jobs = Arc::new(Mutex::new(jobs));
        for _ in 0..threads {
            let jobs = Arc::clone(&jobs);
            std::thread::spawn(move || {
                loop {
                    let next = jobs.lock().unwrap_or_else(PoisonError::into_inner).recv();
                    let Ok(job) = next else { return };
                    job();
                }
            });
        }
        Self(sender)
    }
}

/// The app's pools, for one run of `serve`; their threads end with it.
pub(super) struct Pools {
    layout: Workers,
    search: Workers,
    read: Workers,
    blocking: Workers,
}

impl Pools {
    pub(super) fn start() -> Self {
        let cores = std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get);
        Self {
            layout: Workers::start(map_layout::wire::layout_threads(cores)),
            search: Workers::start(SEARCH_THREADS),
            read: Workers::start(READ_THREADS),
            blocking: Workers::start(BLOCKING_THREADS),
        }
    }

    /// Runs `work` on `pool` and hands `told` what it wrote.
    pub(super) fn run(
        &self,
        pool: Pool,
        work: impl FnOnce() -> Written + Send + 'static,
        told: impl FnOnce(Written) + Send + 'static,
    ) {
        let Workers(sender) = match pool {
            Pool::Layout => &self.layout,
            Pool::Search => &self.search,
            Pool::Read => &self.read,
            Pool::Blocking => &self.blocking,
        };
        let job = Box::new(move || {
            let answer = catch_unwind(AssertUnwindSafe(work));
            told(answer.unwrap_or_else(|_| written::<(), _>(Err(PANICKED))));
        });
        // The workers end only when this is dropped.
        let _ = sender.send(job);
    }
}
