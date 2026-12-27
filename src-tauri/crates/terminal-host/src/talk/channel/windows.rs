//! Each pipe has a thread of its own that wakes the desk, so a wait listens at nothing but that.

use std::io;
use std::marker::PhantomData;
use std::path::Path;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

pub(in crate::talk) use hook_relay::windows::{Connection, Listener};

/// Between two looks whether a hook says that it read its answer, which it does within a moment.
const BETWEEN_LOOKS: Duration = Duration::from_millis(2);

/// Has the one thread that hears look again.
pub(in crate::talk) struct Wakes {
    is_woken: Mutex<bool>,
    woken: Condvar,
}

impl Wakes {
    #[expect(clippy::unnecessary_wraps, reason = "a socket can fail to be made")]
    pub(in crate::talk) fn new() -> io::Result<Self> {
        Ok(Self {
            is_woken: Mutex::new(false),
            woken: Condvar::new(),
        })
    }

    fn is_woken(&self) -> MutexGuard<'_, bool> {
        self.is_woken.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(in crate::talk) fn wake(&self) {
        *self.is_woken() = true;
        self.woken.notify_all();
    }

    /// Whatever wakes the thread from now on is news.
    pub(in crate::talk) fn is_awake(&self, _room: &mut [u8]) {
        *self.is_woken() = false;
    }

    /// Until it is woken, or `limit` is over.
    #[expect(clippy::unnecessary_wraps, reason = "a poll can fail")]
    pub(in crate::talk) fn wait(
        &self,
        _sources: Sources<'_>,
        limit: Option<Duration>,
    ) -> io::Result<()> {
        let rests = |is_woken: &mut bool| !*is_woken;
        match limit {
            Some(limit) => drop(self.woken.wait_timeout_while(self.is_woken(), limit, rests)),
            None => drop(self.woken.wait_while(self.is_woken(), rests)),
        }
        Ok(())
    }
}

#[derive(Default)]
pub(in crate::talk) struct Sources<'a>(PhantomData<&'a Connection>);

#[expect(clippy::unused_self, reason = "a poll would listen at them")]
impl<'a> Sources<'a> {
    pub(in crate::talk) const fn listener(&mut self, _listener: &'a Listener) {}

    pub(in crate::talk) const fn connection(&mut self, _hook: &'a Connection) {}
}

/// `wake` is called whenever a hook comes, says something or ends.
pub(in crate::talk) fn listen_in(
    folder: &Path,
    wake: Arc<dyn Fn() + Send + Sync>,
) -> io::Result<Listener> {
    Listener::bind(folder, wake)
}

pub(in crate::talk) fn accept(listener: &Listener) -> io::Result<Connection> {
    listener.accept()
}

#[expect(clippy::unnecessary_wraps, reason = "a poll can fail")]
pub(in crate::talk) fn rest<'a>(
    _hooks: impl Iterator<Item = &'a Connection>,
    limit: Duration,
) -> io::Result<()> {
    thread::sleep(limit.min(BETWEEN_LOOKS));
    Ok(())
}

pub(in crate::talk) fn write_by(until: Instant, hook: &Connection, line: &[u8]) -> Option<()> {
    hook.write_by(until, line)
}
