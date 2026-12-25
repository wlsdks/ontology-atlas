//! One read for every screen of a window that asks at once, or again before anything could have
//! changed.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex, PoisonError};

use tokio::sync::OnceCell;

/// Windows whose read is held, the last few asked.
const MAX_WINDOWS: usize = 4;

#[expect(
    clippy::struct_field_names,
    reason = "each name reads clearly where it is used; dropping the shared part makes it vaguer"
)]
/// What a read was made of: the folder's open and revision, and the page's count of its looks at
/// Git.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) struct Look {
    pub(super) open_id: u32,
    pub(super) revision: u32,
    pub(super) look: u32,
}

type Shared<T> = Arc<OnceCell<Arc<T>>>;

/// The newest read of each window, waited for by everyone who asks while it runs.
pub(super) struct SharedReads<T> {
    windows: Mutex<VecDeque<(String, Look, Shared<T>)>>,
}

impl<T> Default for SharedReads<T> {
    fn default() -> Self {
        Self {
            windows: Mutex::default(),
        }
    }
}

/// Why a read left nothing to share.
enum NotRead {
    Failed(String),
    Moving,
}

impl<T> SharedReads<T> {
    /// What `reading` gives, run once for `look`. `None` from it, and a failure, are not kept: the
    /// next to ask reads.
    pub(super) async fn read(
        &self,
        window: &str,
        look: Look,
        reading: impl Future<Output = Result<Option<T>, String>>,
    ) -> Result<Option<Arc<T>>, String> {
        let shared = self.shared(window, look);
        let read = shared.get_or_try_init(|| async {
            match reading.await {
                Ok(Some(read)) => Ok(Arc::new(read)),
                Ok(None) => Err(NotRead::Moving),
                Err(cause) => Err(NotRead::Failed(cause)),
            }
        });
        match read.await {
            Ok(read) => Ok(Some(Arc::clone(read))),
            Err(NotRead::Moving) => Ok(None),
            Err(NotRead::Failed(cause)) => Err(cause),
        }
    }

    /// The window's read for `look` when one has finished; never starts one, and never takes the
    /// place of the window's newest look.
    pub(super) fn finished(&self, window: &str, look: Look) -> Option<Arc<T>> {
        let windows = self.windows.lock().unwrap_or_else(PoisonError::into_inner);
        windows
            .iter()
            .find(|(held, held_look, _)| held == window && *held_look == look)
            .and_then(|(.., shared)| shared.get().cloned())
    }

    /// Waits for the window's read for `look` when one is running; never starts one.
    pub(super) async fn wait_for_running(&self, window: &str, look: Look) {
        let running = {
            let windows = self.windows.lock().unwrap_or_else(PoisonError::into_inner);
            let mut held = windows.iter();
            held.find(|(held, held_look, _)| held == window && *held_look == look)
                .map(|(.., shared)| Arc::clone(shared))
        };
        if let Some(running) = running {
            let _ = running.get_or_try_init(|| async { Err(()) }).await;
        }
    }

    /// The window's read for `look`, in place of the one it had for another.
    fn shared(&self, window: &str, look: Look) -> Shared<T> {
        let mut windows = self.windows.lock().unwrap_or_else(PoisonError::into_inner);
        let held = windows
            .iter()
            .position(|(held, ..)| held == window)
            .and_then(|at| windows.remove(at))
            .filter(|(_, held, _)| *held == look);
        let (_, _, shared) = held.unwrap_or_else(|| (window.to_string(), look, Shared::default()));
        windows.push_back((window.to_string(), look, Arc::clone(&shared)));
        if windows.len() > MAX_WINDOWS {
            windows.pop_front();
        }
        shared
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    use std::task::{Context, Poll, Waker};

    const FIRST: Look = Look {
        open_id: 1,
        revision: 1,
        look: 0,
    };

    fn ask(reads: &SharedReads<u32>, window: &str, look: Look, ran: &Cell<u32>) -> Option<u32> {
        let reading = async {
            ran.set(ran.get() + 1);
            Ok(Some(ran.get()))
        };
        let read = tauri::async_runtime::block_on(reads.read(window, look, reading));
        read.unwrap().map(|read| *read)
    }

    #[test]
    fn waiting_where_nothing_runs_returns_at_once() {
        let reads = SharedReads::<u32>::default();
        tauri::async_runtime::block_on(reads.wait_for_running("main", FIRST));
        assert!(reads.finished("main", FIRST).is_none());
    }

    #[test]
    fn a_finished_read_is_found_and_an_unread_look_is_not() {
        let (reads, ran) = (SharedReads::default(), Cell::new(0));
        assert!(reads.finished("main", FIRST).is_none());
        assert_eq!(ask(&reads, "main", FIRST, &ran), Some(1));
        assert_eq!(reads.finished("main", FIRST).map(|read| *read), Some(1));
        assert!(reads.finished("main", Look { look: 1, ..FIRST }).is_none());
        assert!(reads.finished("other", FIRST).is_none());
        assert_eq!(ran.get(), 1);
    }

    #[test]
    fn a_window_reads_once_for_each_revision_and_look() {
        let (reads, ran) = (SharedReads::default(), Cell::new(0));
        assert_eq!(ask(&reads, "main", FIRST, &ran), Some(1));
        assert_eq!(ask(&reads, "main", FIRST, &ran), Some(1));
        assert_eq!(ask(&reads, "other", FIRST, &ran), Some(2));
        let looked_again = Look { look: 1, ..FIRST };
        assert_eq!(ask(&reads, "main", looked_again, &ran), Some(3));
        let saved = Look {
            revision: 2,
            ..looked_again
        };
        assert_eq!(ask(&reads, "main", saved, &ran), Some(4));
        assert_eq!(ask(&reads, "main", saved, &ran), Some(4));
    }

    /// Polled by hand, so the later asks are known to wait before the read they meet is let finish.
    #[test]
    fn asks_that_meet_wait_for_one_read() {
        let reads = SharedReads::default();
        let mut turn = Context::from_waker(Waker::noop());
        let (release, held) = tokio::sync::oneshot::channel::<()>();
        let mut first = std::pin::pin!(reads.read("main", FIRST, async {
            let _ = held.await;
            Ok(Some(7))
        }));
        let mut second = std::pin::pin!(reads.read("main", FIRST, async { Ok(Some(8)) }));
        let mut waiting = std::pin::pin!(reads.wait_for_running("main", FIRST));
        assert!(first.as_mut().poll(&mut turn).is_pending(), "it reads");
        assert!(second.as_mut().poll(&mut turn).is_pending(), "it waits");
        assert!(waiting.as_mut().poll(&mut turn).is_pending(), "it waits");

        release.send(()).unwrap();
        let done = [
            first.as_mut().poll(&mut turn),
            second.as_mut().poll(&mut turn),
        ];
        for read in done {
            assert_eq!(read, Poll::Ready(Ok(Some(Arc::new(7)))));
        }
        assert!(waiting.as_mut().poll(&mut turn).is_ready());
    }

    #[test]
    fn a_failure_and_a_history_that_moves_are_read_again() {
        let (reads, ran) = (SharedReads::default(), Cell::new(0));
        let failed = tauri::async_runtime::block_on(
            reads.read("main", FIRST, async { Err("stale-revision".to_string()) }),
        );
        assert_eq!(failed, Err("stale-revision".to_string()));
        let moving = tauri::async_runtime::block_on(reads.read("main", FIRST, async { Ok(None) }));
        assert_eq!(moving, Ok(None));
        assert_eq!(ask(&reads, "main", FIRST, &ran), Some(1));
    }

    #[test]
    fn the_windows_held_are_the_last_few_asked() {
        let (reads, ran) = (SharedReads::default(), Cell::new(0));
        for window in ["a", "b", "c", "d", "a", "e"] {
            ask(&reads, window, FIRST, &ran);
        }
        assert_eq!(ran.get(), 5);
        assert_eq!(ask(&reads, "a", FIRST, &ran), Some(1));
        assert_eq!(ask(&reads, "b", FIRST, &ran), Some(6));
    }
}
