//! Commands await their blocking work here, not on the main thread, which a slow disk sync or Keychain prompt
//! would freeze: it runs on the blocking pool, and a panic fails that one command rather than the app.
//! The exit handler calls [`close`] and [`drain`]: new work is refused and running work gets a bounded time to finish its rename.

#[cfg(not(any(test, feature = "test-hooks")))]
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Condvar, Mutex};
use std::time::{Duration, Instant};

/// Long enough for an fsync on a slow disk, short enough that quitting still feels immediate.
pub const EXIT_DRAIN_LIMIT: Duration = Duration::from_secs(3);

/// The app is quitting; new work would be cut off part-way, so it is refused.
pub const CLOSING: &str = "app-closing";

struct InFlight {
    closing: AtomicBool,
    running: AtomicUsize,
    lock: Mutex<()>,
    finished: Condvar,
}

fn new_state() -> InFlight {
    InFlight {
        closing: AtomicBool::new(false),
        running: AtomicUsize::new(0),
        lock: Mutex::new(()),
        finished: Condvar::new(),
    }
}

#[cfg(not(any(test, feature = "test-hooks")))]
fn in_flight() -> &'static InFlight {
    static STATE: OnceLock<InFlight> = OnceLock::new();
    STATE.get_or_init(new_state)
}

/// One state per test thread, so a test that exits cannot close the commands of another.
#[cfg(any(test, feature = "test-hooks"))]
fn in_flight() -> &'static InFlight {
    thread_local! {
        static STATE: &'static InFlight = Box::leak(Box::new(new_state()));
    }
    STATE.with(|state| *state)
}

#[cfg(any(test, feature = "test-hooks"))]
pub fn is_closing() -> bool {
    in_flight().closing.load(Ordering::SeqCst)
}

/// Counted before the closing check, so [`drain`] either sees this work or this work
/// sees the closing flag; dropping it, on success or panic, releases the count.
struct Ticket(&'static InFlight);

impl Ticket {
    fn take(state: &'static InFlight) -> Result<Self, String> {
        state.running.fetch_add(1, Ordering::SeqCst);
        let ticket = Self(state);
        if state.closing.load(Ordering::SeqCst) {
            return Err(CLOSING.into());
        }
        Ok(ticket)
    }
}

impl Drop for Ticket {
    fn drop(&mut self) {
        if self.0.running.fetch_sub(1, Ordering::SeqCst) == 1 {
            let _guard = self
                .0
                .lock
                .lock()
                .unwrap_or_else(std::sync::PoisonError::into_inner);
            self.0.finished.notify_all();
        }
    }
}

/// Waits for `work` on the blocking pool of `runtime`, which is named, as a caller may be polled
/// outside it.
pub async fn run_blocking<T, F>(runtime: tokio::runtime::Handle, work: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    let ticket = Ticket::take(in_flight())?;
    let waited = runtime.spawn_blocking(move || {
        let _ticket = ticket;
        work()
    });
    waited.await.map_err(|error| error.to_string())?
}

/// Runs `work` where it stands and tells the runtime first that this thread is about to wait, so
/// the other tasks of an async worker move to another thread. Mostly for the body of a command that is
/// not an `async fn`: `#[tauri::command(async)]` runs it on a worker of the async runtime, and once as
/// many of them wait on a disk or a program as there are workers, nothing else on the runtime
/// moves. Outside the runtime, as in a test, it only calls `work`.
pub fn in_place<T>(work: impl FnOnce() -> T) -> T {
    tokio::task::block_in_place(work)
}

/// [`in_place`] for work a quit lets finish: [`drain`] gives it its bounded time, and once the app is
/// closing it is refused.
pub fn in_place_to_the_end<T>(work: impl FnOnce() -> T) -> Result<T, String> {
    to_the_end(in_flight(), work)
}

fn to_the_end<T>(state: &'static InFlight, work: impl FnOnce() -> T) -> Result<T, String> {
    let _ticket = Ticket::take(state)?;
    Ok(in_place(work))
}

/// Starts `work` on the blocking pool for nobody to await: the last work of a quit, which [`drain`]
/// gives its bounded time. Refused, like any other, once the app is closing. `runtime` is named, as a
/// quit ends outside every task.
pub fn start_blocking(runtime: &tokio::runtime::Handle, work: impl FnOnce() + Send + 'static) {
    let Ok(ticket) = Ticket::take(in_flight()) else {
        return;
    };
    runtime.spawn_blocking(move || {
        let _ticket = ticket;
        work();
    });
}

/// Refuses new work from here on. What runs goes on: [`drain`] waits for it.
pub fn close() {
    close_state(in_flight());
}

fn close_state(state: &InFlight) {
    state.closing.store(true, Ordering::SeqCst);
}

/// Waits for running work until `deadline`, once [`close`] lets no more begin. Returns how many
/// were still running when the wait ended, so the caller can log an exit that cut work short.
pub fn drain(deadline: Instant) -> usize {
    drain_state(in_flight(), deadline)
}

fn drain_state(state: &InFlight, deadline: Instant) -> usize {
    let mut guard = state
        .lock
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    loop {
        let running = state.running.load(Ordering::SeqCst);
        let now = Instant::now();
        if running == 0 || now >= deadline {
            return running;
        }
        guard = state
            .finished
            .wait_timeout(guard, deadline - now)
            .unwrap_or_else(std::sync::PoisonError::into_inner)
            .0;
    }
}

#[cfg(test)]
mod tests {
    use super::{
        CLOSING, InFlight, Ticket, close_state, drain_state, in_place, new_state, to_the_end,
    };
    use std::sync::atomic::Ordering;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    /// Past this a drain is taken never to return; no drain here waits that long.
    const HANG_DETECTOR: Duration = Duration::from_secs(30);

    fn waited<T>(command: impl Future<Output = T>) -> T {
        tokio::runtime::Builder::new_multi_thread()
            .build()
            .expect("a runtime starts")
            .block_on(command)
    }

    async fn run_blocking<T: Send + 'static>(
        work: impl FnOnce() -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        super::run_blocking(tokio::runtime::Handle::current(), work).await
    }

    fn fresh() -> &'static InFlight {
        Box::leak(Box::new(new_state()))
    }

    /// `drain_state` on its own thread, its count of running work received within the hang
    /// detector.
    fn drained_within_the_hang_detector(state: &'static InFlight, limit: Duration) -> usize {
        let (sent, received) = mpsc::channel();
        std::thread::spawn(move || {
            close_state(state);
            sent.send(drain_state(state, Instant::now() + limit))
        });
        received
            .recv_timeout(HANG_DETECTOR)
            .expect("the drain returned")
    }

    /// Every worker waits in place for a word that only another task of the same runtime can
    /// send, and that task starts once all of them wait. Without the hand-over no worker is left
    /// to start waiting or to run it.
    #[test]
    fn work_waiting_in_place_leaves_the_runtime_its_workers() {
        const WORKERS: usize = 2;
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(WORKERS)
            .build()
            .expect("a runtime starts");
        let (waiting_to, waiting) = mpsc::channel();
        let (words, tasks): (Vec<_>, Vec<_>) = (0..WORKERS)
            .map(|_| {
                let (word_to, word) = mpsc::channel::<()>();
                let waiting_to = waiting_to.clone();
                let task = runtime.spawn(async move {
                    in_place(|| {
                        waiting_to.send(()).is_ok() && word.recv_timeout(HANG_DETECTOR).is_ok()
                    })
                });
                (word_to, task)
            })
            .unzip();
        for _ in 0..WORKERS {
            waiting
                .recv_timeout(HANG_DETECTOR)
                .expect("every task reached its wait");
        }
        let (sent_to, sent) = mpsc::channel();
        runtime.spawn(async move {
            for word in words {
                let _ = word.send(());
            }
            let _ = sent_to.send(());
        });
        sent.recv_timeout(HANG_DETECTOR)
            .expect("the task that frees the waiting workers ran");
        for task in tasks {
            assert!(runtime.block_on(task).expect("the waiting task ended"));
        }
    }

    #[test]
    fn work_in_place_outside_a_runtime_is_only_called() {
        let caller = std::thread::current().id();
        assert_eq!(in_place(|| std::thread::current().id()), caller);
    }

    #[test]
    fn returns_the_work_result_and_its_error_unchanged() {
        assert_eq!(waited(run_blocking(|| Ok::<_, String>(7))), Ok(7));
        assert_eq!(
            waited(run_blocking(|| Err::<(), _>("vault-gone".into()))),
            Err("vault-gone".to_string())
        );
    }

    #[test]
    fn runs_off_the_calling_thread() {
        let caller = std::thread::current().id();
        let worker = waited(run_blocking(move || Ok(std::thread::current().id()))).unwrap();
        assert_ne!(worker, caller);
    }

    #[test]
    fn a_panic_fails_the_command_instead_of_the_process() {
        let result = waited(run_blocking(|| -> Result<(), String> {
            panic!("simulated failure inside a command")
        }));
        assert!(result.is_err());
    }

    /// Quitting mid-write must let the write reach its rename, not cut it off. The work ends only
    /// once the drain has begun, so a drain that answers none running has waited for it; with a
    /// limit of an hour, a drain that missed the end would wait past the hang detector.
    #[test]
    fn exit_waits_for_running_work_then_refuses_new_work() {
        let state = fresh();
        let ticket = Ticket::take(state).unwrap();
        let worker = std::thread::spawn(move || {
            while !state.closing.load(Ordering::SeqCst) {
                std::thread::yield_now();
            }
            // The drain holds this lock until it waits, so taking it means the drain is waiting.
            drop(
                state
                    .lock
                    .lock()
                    .unwrap_or_else(std::sync::PoisonError::into_inner),
            );
            drop(ticket);
        });
        assert_eq!(
            drained_within_the_hang_detector(state, Duration::from_secs(3600)),
            0
        );
        worker.join().unwrap();
        assert_eq!(Ticket::take(state).err().as_deref(), Some(CLOSING));
    }

    /// A command that waits in place is part of what a quit waits for: its clean-up runs.
    #[test]
    fn exit_waits_for_a_command_that_must_reach_its_end() {
        let state = fresh();
        let cleaned = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|scope| {
            let (started_to, started) = mpsc::channel();
            let cleaned = &cleaned;
            scope.spawn(move || {
                to_the_end(state, || {
                    started_to.send(()).unwrap();
                    while !state.closing.load(Ordering::SeqCst) {
                        std::thread::yield_now();
                    }
                    std::thread::sleep(Duration::from_millis(50));
                    cleaned.store(true, Ordering::SeqCst);
                })
            });
            started.recv_timeout(HANG_DETECTOR).unwrap();
            assert_eq!(
                drained_within_the_hang_detector(state, Duration::from_secs(3600)),
                0
            );
            assert!(cleaned.load(Ordering::SeqCst));
        });
        assert_eq!(to_the_end(state, || ()), Err(CLOSING.to_string()));
    }

    #[test]
    fn exit_gives_up_at_the_limit() {
        let state = fresh();
        let stuck = Ticket::take(state).unwrap();
        assert_eq!(
            drained_within_the_hang_detector(state, Duration::from_millis(100)),
            1
        );
        drop(stuck);
    }

    #[test]
    fn a_panicking_job_still_releases_its_count() {
        let state = fresh();
        let ticket = Ticket::take(state).unwrap();
        let _ = std::thread::spawn(move || {
            let _ticket = ticket;
            panic!("simulated failure inside a command");
        })
        .join();
        assert_eq!(
            drain_state(state, Instant::now() + Duration::from_millis(50)),
            0
        );
    }
}
