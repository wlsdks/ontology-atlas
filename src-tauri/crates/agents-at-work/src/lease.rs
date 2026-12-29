//! Memory held only while the page keeps asking: a hidden page asks nothing, so what a read holds
//! ends on a clock of Rust's own instead of waiting for some later ask.

#[cfg(test)]
mod tests;

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// How soon an end that could not run is tried again.
const RETRY: Duration = Duration::from_millis(100);

/// Runs each of `ends` once, `quiet` after the last `renew` of it; the next `renew` starts it over.
/// They share one lock and at most one waiting thread.
///
/// An end runs under the lease's own lock, so what a caller fills after `renew` returned stays for
/// a whole `quiet`. A caller therefore renews before it takes a lock an end takes.
pub struct Lease<const N: usize> {
    quiet: Duration,
    /// `false`: something else held what it ends.
    ends: [fn() -> bool; N],
    /// Each is `None` while nothing waits to run its end.
    renewed_at: Mutex<[Option<Instant>; N]>,
}

impl<const N: usize> Lease<N> {
    /// An end tries the lock it needs, which a long read may hold, and gives `false` when it is held;
    /// it is tried again until it ran or a `renew` came, which it never keeps waiting.
    pub const fn trying(quiet: Duration, ends: [fn() -> bool; N]) -> Self {
        Self {
            quiet,
            ends,
            renewed_at: Mutex::new([None; N]),
        }
    }

    /// Starts the time of the end at `which` over.
    pub fn renew(&'static self, which: usize) {
        let mut renewed_at = self.lock();
        let is_waited_for = renewed_at.iter().any(Option::is_some);
        if let Some(at) = renewed_at.get_mut(which) {
            *at = Some(Instant::now());
        }
        drop(renewed_at);
        if !is_waited_for {
            std::thread::spawn(|| self.end_when_quiet());
        }
    }

    fn end_when_quiet(&self) {
        while let Some(left) = self.end_the_quiet() {
            std::thread::sleep(left);
        }
    }

    /// How long until the next end is due; `None` once each ran.
    fn end_the_quiet(&self) -> Option<Duration> {
        let mut renewed_at = self.lock();
        let mut next: Option<Duration> = None;
        for (at, end) in renewed_at.iter_mut().zip(&self.ends) {
            let Some(since) = *at else { continue };
            let mut left = quiet_left(self.quiet, since, Instant::now());
            if left.is_zero() {
                if end() {
                    *at = None;
                    continue;
                }
                left = RETRY;
            }
            next = Some(next.map_or(left, |next| next.min(left)));
        }
        next
    }

    fn lock(&self) -> MutexGuard<'_, [Option<Instant>; N]> {
        self.renewed_at
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

fn quiet_left(quiet: Duration, renewed_at: Instant, now: Instant) -> Duration {
    quiet.saturating_sub(now.saturating_duration_since(renewed_at))
}
