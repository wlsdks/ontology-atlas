//! Memory held only while the page keeps asking: a hidden page asks nothing, so what a read holds
//! ends on a clock of Rust's own instead of waiting for some later ask.

#![cfg_attr(
    not(any(test, target_os = "macos")),
    expect(dead_code, reason = "no read holds memory on a lease yet")
)]

#[cfg(test)]
mod tests;

use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// How soon an end that could not run is tried again.
const RETRY: Duration = Duration::from_millis(100);

/// Runs `end` once, `quiet` after the last `renew`; the next `renew` starts it over.
///
/// `end` runs under the lease's own lock, so what a caller fills after `renew` returned stays for
/// a whole `quiet`. A caller therefore renews before it takes a lock `end` takes.
pub(super) struct Lease {
    quiet: Duration,
    end: End,
    /// `None` while no thread waits to run `end`.
    renewed_at: Mutex<Option<Instant>>,
}

enum End {
    Runs(fn()),
    /// `false`: something else held what it ends.
    Tries(fn() -> bool),
}

impl Lease {
    #[cfg_attr(
        all(not(test), target_os = "macos"),
        expect(
            dead_code,
            reason = "the tracked names and the field still hold nothing"
        )
    )]
    pub(super) const fn new(quiet: Duration, end: fn()) -> Self {
        Self::ending(quiet, End::Runs(end))
    }

    /// For an end that needs a lock a long read holds: `end` tries it and gives `false` when it is
    /// held, and is tried again until it ran or a `renew` came, which it never keeps waiting.
    pub(super) const fn trying(quiet: Duration, end: fn() -> bool) -> Self {
        Self::ending(quiet, End::Tries(end))
    }

    const fn ending(quiet: Duration, end: End) -> Self {
        Self {
            quiet,
            end,
            renewed_at: Mutex::new(None),
        }
    }

    pub(super) fn renew(&'static self) {
        if self.lock().replace(Instant::now()).is_none() {
            std::thread::spawn(|| self.end_when_quiet());
        }
    }

    fn end_when_quiet(&self) {
        loop {
            let mut renewed_at = self.lock();
            let mut left = renewed_at.map_or(Duration::ZERO, |at| {
                quiet_left(self.quiet, at, Instant::now())
            });
            if left.is_zero() {
                let ended = match self.end {
                    End::Runs(end) => {
                        end();
                        true
                    }
                    End::Tries(end) => end(),
                };
                if ended {
                    *renewed_at = None;
                    return;
                }
                left = RETRY;
            }
            drop(renewed_at);
            std::thread::sleep(left);
        }
    }

    fn lock(&self) -> MutexGuard<'_, Option<Instant>> {
        self.renewed_at
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }
}

fn quiet_left(quiet: Duration, renewed_at: Instant, now: Instant) -> Duration {
    quiet.saturating_sub(now.saturating_duration_since(renewed_at))
}
