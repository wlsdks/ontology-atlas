//! The four thread pools vault-size work runs on, none of them rayon's global pool: a layout
//! never delays a keystroke's search, no screen's question delays a save, and reading keeps the
//! file system's best thread count.
//! A command awaits its job through a oneshot channel, so no tokio worker runs the work, and a
//! job that panics fails its own request with a code instead of aborting the app.
//!
//! Each pool starts on its first job; rayon's idle workers sleep on a condition variable, so a
//! pool costs no CPU between jobs.

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::OnceLock;

use rayon::{ThreadPool, ThreadPoolBuilder};
use tokio::sync::oneshot;

use super::protocol::OpenVaultError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Pool {
    Layout,
    Search,
    /// Opening a folder, applying its saves and preparing the Organization
    /// screen's writes, the judging of an agent's among them. A question takes only
    /// pointers here, in the folder's turn, and is worked out on another pool: what it did here
    /// would hold a save.
    Folder,
    Read,
}

/// Two threads, so a search answers while the other runs and never waits behind a layout.
const SEARCH_THREADS: usize = 2;
/// The reader's own count (`src-tauri/crates/vault-document/src/reader_threads.rs`,
/// `READER_THREADS`): more threads only add CPU, because the opens of one volume serialize.
const READ_THREADS: usize = 3;
/// One rule for the app and the site's layout program (`map_layout::wire`).
use map_layout::wire::layout_threads;

impl Pool {
    /// The pool's size; a layout of the whole folder also passes it to `map_layout` as its cluster
    /// thread count.
    pub fn threads(self) -> usize {
        match self {
            Self::Layout => layout_threads(
                std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get),
            ),
            Self::Search => SEARCH_THREADS,
            Self::Folder | Self::Read => READ_THREADS,
        }
    }

    /// Each thread's name is this and its index.
    pub(crate) fn thread_name(self) -> &'static str {
        match self {
            Self::Layout => "open-vault-layout",
            Self::Search => "open-vault-search",
            Self::Folder => "open-vault-folder",
            Self::Read => "open-vault-read",
        }
    }

    /// The code a request fails with when its job panics or its pool cannot run it.
    fn failure(self) -> OpenVaultError {
        match self {
            Self::Layout => OpenVaultError::LayoutFailed,
            Self::Search => OpenVaultError::SearchFailed,
            Self::Folder | Self::Read => OpenVaultError::ReadFailed,
        }
    }

    fn started(self) -> Option<&'static ThreadPool> {
        static LAYOUT: OnceLock<Option<ThreadPool>> = OnceLock::new();
        static SEARCH: OnceLock<Option<ThreadPool>> = OnceLock::new();
        static FOLDER: OnceLock<Option<ThreadPool>> = OnceLock::new();
        static READ: OnceLock<Option<ThreadPool>> = OnceLock::new();
        let slot = match self {
            Self::Layout => &LAYOUT,
            Self::Search => &SEARCH,
            Self::Folder => &FOLDER,
            Self::Read => &READ,
        };
        slot.get_or_init(|| self.start()).as_ref()
    }

    fn start(self) -> Option<ThreadPool> {
        let name = self.thread_name();
        ThreadPoolBuilder::new()
            .num_threads(self.threads())
            .thread_name(move |index| format!("{name}-{index}"))
            // Without a handler rayon aborts the process on a panic that escapes a spawned job;
            // `run_on` catches every panic first, so this only guards a panic in rayon itself.
            .panic_handler(|_| log::error!("an open-vault pool job panicked outside its guard"))
            .build()
            .map_err(|error| log::error!("open-vault pool did not start: {error}"))
            .ok()
    }
}

/// Runs `job` on `pool` and waits without holding a thread. Rayon calls inside the job, such as
/// `vault-document`'s reader scope, run on the same pool.
pub async fn run_on<T, F>(pool: Pool, job: F) -> Result<T, OpenVaultError>
where
    F: FnOnce() -> Result<T, OpenVaultError> + Send + 'static,
    T: Send + 'static,
{
    let threads = pool.started().ok_or_else(|| pool.failure())?;
    let (sender, receiver) = oneshot::channel();
    threads.spawn(move || {
        let outcome = catch_unwind(AssertUnwindSafe(job)).unwrap_or(Err(pool.failure()));
        // The receiver is gone when the command was dropped; the result has nowhere to go.
        let _ = sender.send(outcome);
    });
    receiver.await.unwrap_or(Err(pool.failure()))
}

/// What `then` gives while a job holds each thread of `pool`.
#[cfg(test)]
pub(crate) fn while_every_thread_is_busy<T>(pool: Pool, then: impl FnOnce() -> T) -> T {
    use std::sync::{Arc, Mutex, PoisonError, mpsc};

    // Two callers holding half of one pool each would wait for ever.
    static ONE_AT_A_TIME: Mutex<()> = Mutex::new(());
    let _turn = ONE_AT_A_TIME.lock().unwrap_or_else(PoisonError::into_inner);
    let (release, wait) = mpsc::channel::<()>();
    let wait = Arc::new(Mutex::new(wait));
    let (began, starts) = mpsc::channel::<()>();
    let threads = pool.started().unwrap();
    for _ in 0..pool.threads() {
        let (wait, began) = (Arc::clone(&wait), began.clone());
        threads.spawn(move || {
            let _ = began.send(());
            let _ = wait.lock().map(|wait| wait.recv());
        });
    }
    for _ in 0..pool.threads() {
        starts.recv().unwrap();
    }
    let given = then();
    // Every job ends once the sender is gone.
    drop(release);
    given
}

#[cfg(test)]
mod tests {
    use super::{Pool, READ_THREADS, SEARCH_THREADS, run_on, while_every_thread_is_busy};
    use crate::open_vault::protocol::OpenVaultError;

    fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
        tauri::async_runtime::block_on(future)
    }

    /// `rayon::current_num_threads` inside a job is the pool's own size, which is what
    /// `vault-document`'s reader scope sizes itself by; rayon's global pool never answers.
    #[test]
    fn each_job_runs_on_its_own_named_pool() {
        for (pool, threads) in [
            (Pool::Layout, Pool::Layout.threads()),
            (Pool::Search, SEARCH_THREADS),
            (Pool::Folder, READ_THREADS),
            (Pool::Read, READ_THREADS),
        ] {
            let caller = std::thread::current().id();
            let (name, size, worker) = block_on(run_on(pool, || {
                let thread = std::thread::current();
                Ok((
                    thread.name().unwrap_or_default().to_string(),
                    rayon::current_num_threads(),
                    thread.id(),
                ))
            }))
            .unwrap();
            assert!(name.starts_with(pool.thread_name()), "{name}");
            assert_eq!(size, threads);
            assert_ne!(worker, caller);
        }
    }

    #[test]
    fn a_panicking_job_fails_its_request_and_the_pool_keeps_working() {
        for (pool, code) in [
            (Pool::Layout, OpenVaultError::LayoutFailed),
            (Pool::Search, OpenVaultError::SearchFailed),
            (Pool::Folder, OpenVaultError::ReadFailed),
            (Pool::Read, OpenVaultError::ReadFailed),
        ] {
            let failed = block_on(run_on(pool, || -> Result<(), OpenVaultError> {
                panic!("simulated failure inside an open-vault job")
            }));
            assert_eq!(failed, Err(code));
            assert_eq!(block_on(run_on(pool, || Ok(7))), Ok(7));
        }
    }

    #[test]
    fn a_job_error_reaches_the_caller_unchanged() {
        assert_eq!(
            block_on(run_on(Pool::Search, || Err::<(), _>(
                OpenVaultError::Cancelled
            ))),
            Err(OpenVaultError::Cancelled)
        );
    }

    #[test]
    fn a_search_answers_while_every_layout_thread_is_busy() {
        let answered = while_every_thread_is_busy(Pool::Layout, || {
            block_on(run_on(Pool::Search, || Ok("answered")))
        });
        assert_eq!(answered, Ok("answered"));
    }
}
