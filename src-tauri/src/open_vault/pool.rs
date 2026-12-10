//! The three thread pools vault-size work runs on, none of them rayon's global pool: a layout
//! never delays a keystroke's search, and reading keeps the file system's best thread count.
//! A command awaits its job through a oneshot channel, so no tokio worker runs the work, and a
//! job that panics fails its own request with a code instead of aborting the app.
//!
//! Each pool starts on its first job; rayon's idle workers sleep on a condition variable, so a
//! pool costs no CPU between jobs.

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::OnceLock;

use rayon::{ThreadPool, ThreadPoolBuilder};
use tokio::sync::oneshot;

use super::protocol::OpenVaultError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Pool {
    Layout,
    Search,
    Read,
}

/// Two threads, so a search answers while the other runs and never waits behind a layout.
const SEARCH_THREADS: usize = 2;
/// The reader's own count (`src-tauri/crates/vault-document/src/reader_threads.rs`,
/// `READER_THREADS`): more threads only add CPU, because the opens of one volume serialize.
const READ_THREADS: usize = 3;
/// Cores a layout leaves to the WebView and the app's main thread.
const CORES_LEFT_BESIDE_A_LAYOUT: usize = 2;
const LAYOUT_THREADS_MAX: usize = 6;

/// `available_parallelism − 2`, at least 1 and at most 6.
fn layout_threads(available_cores: usize) -> usize {
    available_cores
        .saturating_sub(CORES_LEFT_BESIDE_A_LAYOUT)
        .clamp(1, LAYOUT_THREADS_MAX)
}

impl Pool {
    /// The pool's size; a layout also passes it to `map_layout` as its cluster thread count.
    pub(crate) fn threads(self) -> usize {
        match self {
            Pool::Layout => layout_threads(
                std::thread::available_parallelism().map_or(1, std::num::NonZeroUsize::get),
            ),
            Pool::Search => SEARCH_THREADS,
            Pool::Read => READ_THREADS,
        }
    }

    /// Each thread's name is this and its index.
    pub(crate) fn thread_name(self) -> &'static str {
        match self {
            Pool::Layout => "open-vault-layout",
            Pool::Search => "open-vault-search",
            Pool::Read => "open-vault-read",
        }
    }

    /// The code a request fails with when its job panics or its pool cannot run it.
    fn failure(self) -> OpenVaultError {
        match self {
            Pool::Layout => OpenVaultError::LayoutFailed,
            Pool::Search => OpenVaultError::SearchFailed,
            Pool::Read => OpenVaultError::ReadFailed,
        }
    }

    fn started(self) -> Option<&'static ThreadPool> {
        static LAYOUT: OnceLock<Option<ThreadPool>> = OnceLock::new();
        static SEARCH: OnceLock<Option<ThreadPool>> = OnceLock::new();
        static READ: OnceLock<Option<ThreadPool>> = OnceLock::new();
        let slot = match self {
            Pool::Layout => &LAYOUT,
            Pool::Search => &SEARCH,
            Pool::Read => &READ,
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
pub(crate) async fn run_on<T, F>(pool: Pool, job: F) -> Result<T, OpenVaultError>
where
    F: FnOnce() -> Result<T, OpenVaultError> + Send + 'static,
    T: Send + 'static,
{
    let threads = pool.started().ok_or(pool.failure())?;
    let (sender, receiver) = oneshot::channel();
    threads.spawn(move || {
        let outcome = catch_unwind(AssertUnwindSafe(job)).unwrap_or(Err(pool.failure()));
        // The receiver is gone when the command was dropped; the result has nowhere to go.
        let _ = sender.send(outcome);
    });
    receiver.await.unwrap_or(Err(pool.failure()))
}

#[cfg(test)]
mod tests {
    use super::{layout_threads, run_on, Pool, READ_THREADS, SEARCH_THREADS};
    use crate::open_vault::protocol::OpenVaultError;

    fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
        tauri::async_runtime::block_on(future)
    }

    #[test]
    fn a_layout_leaves_two_cores_and_takes_one_to_six() {
        assert_eq!(layout_threads(1), 1);
        assert_eq!(layout_threads(2), 1);
        assert_eq!(layout_threads(3), 1);
        assert_eq!(layout_threads(4), 2);
        assert_eq!(layout_threads(8), 6);
        assert_eq!(layout_threads(16), 6);
    }

    /// `rayon::current_num_threads` inside a job is the pool's own size, which is what
    /// `vault-document`'s reader scope sizes itself by; rayon's global pool never answers.
    #[test]
    fn each_job_runs_on_its_own_named_pool() {
        for (pool, threads) in [
            (Pool::Layout, Pool::Layout.threads()),
            (Pool::Search, SEARCH_THREADS),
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

    /// A busy layout pool must not hold a search: the two pools share no thread.
    #[test]
    fn a_search_answers_while_every_layout_thread_is_busy() {
        let (release, wait) = std::sync::mpsc::channel::<()>();
        let wait = std::sync::Arc::new(std::sync::Mutex::new(wait));
        let mut layouts = Vec::new();
        for _ in 0..Pool::Layout.threads() {
            let wait = wait.clone();
            layouts.push(std::thread::spawn(move || {
                block_on(run_on(Pool::Layout, move || {
                    let _ = wait.lock().unwrap().recv();
                    Ok(())
                }))
            }));
        }
        assert_eq!(
            block_on(run_on(Pool::Search, || Ok("answered"))),
            Ok("answered")
        );
        for _ in 0..layouts.len() {
            release.send(()).unwrap();
        }
        for layout in layouts {
            assert_eq!(layout.join().unwrap(), Ok(()));
        }
    }
}
