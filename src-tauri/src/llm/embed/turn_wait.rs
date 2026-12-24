// The one signal every wait for an embedding turn sleeps on: the built-in model's worker and the
// loopback runner's one batch in flight. A waiter looks again only after a ring, which comes
// when a turn is handed back, a question gives up waiting or a job's stop is set.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Instant;

/// How many times a turn changed; a waiter sleeps until it moves.
static RUNG: Mutex<u64> = Mutex::new(0);
static CHANGED: Condvar = Condvar::new();

#[cfg(test)]
static RINGS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
#[cfg(test)]
static WAITING: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

#[cfg(test)]
thread_local! {
    static LOOKS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn rung() -> MutexGuard<'static, u64> {
    RUNG.lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// Wakes every turn waiter to look again.
pub(crate) fn ring() {
    let mut rung = rung();
    *rung = rung.wrapping_add(1);
    #[cfg(test)]
    RINGS.fetch_add(1, Ordering::SeqCst);
    drop(rung);
    CHANGED.notify_all();
}

/// Sets a job's stop and wakes every turn wait, which reads its stop only when woken.
pub(crate) fn stop_embedding(flag: &AtomicBool) {
    flag.store(true, Ordering::SeqCst);
    ring();
}

/// Rings once dropped. A turn declares it after its lock guard, so the lock is let go first and
/// a waiter woken by the ring finds the turn free.
pub(crate) struct HandBack;

impl Drop for HandBack {
    fn drop(&mut self) {
        ring();
    }
}

/// `look`'s answer, looking again only after each ring.
pub(crate) fn wait_until<T>(mut look: impl FnMut() -> Option<T>) -> T {
    loop {
        if let Some(found) = wait(None, &mut look) {
            return found;
        }
    }
}

/// `look`'s answer, looking again only after each ring or once at `deadline`; `None` when it
/// still had none then.
pub(crate) fn wait_until_or<T>(
    deadline: Instant,
    mut look: impl FnMut() -> Option<T>,
) -> Option<T> {
    wait(Some(deadline), &mut look)
}

/// `look` runs under the signal's lock, so a ring between its answer and the sleep is never
/// missed. It must not block, and must not hand back a turn: that rings, which waits on this lock.
fn wait<T>(deadline: Option<Instant>, look: &mut impl FnMut() -> Option<T>) -> Option<T> {
    #[cfg(test)]
    let _waiting = Waiting::enter();
    let mut rung = rung();
    loop {
        #[cfg(test)]
        LOOKS.with(|looks| looks.set(looks.get() + 1));
        if let Some(found) = look() {
            return Some(found);
        }
        let seen = *rung;
        rung = match deadline {
            None => CHANGED
                .wait_while(rung, |now| *now == seen)
                .unwrap_or_else(std::sync::PoisonError::into_inner),
            Some(deadline) => {
                let left = deadline.saturating_duration_since(Instant::now());
                if left.is_zero() {
                    return None;
                }
                CHANGED
                    .wait_timeout_while(rung, left, |now| *now == seen)
                    .unwrap_or_else(std::sync::PoisonError::into_inner)
                    .0
            }
        };
    }
}

/// Counts a wait in progress until it ends, however it ends.
#[cfg(test)]
struct Waiting;

#[cfg(test)]
impl Waiting {
    fn enter() -> Self {
        WAITING.fetch_add(1, Ordering::SeqCst);
        Self
    }
}

#[cfg(test)]
impl Drop for Waiting {
    fn drop(&mut self) {
        WAITING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// Waits in progress in this process, every test's included.
#[cfg(test)]
pub(crate) fn waiting() -> usize {
    WAITING.load(Ordering::SeqCst)
}

/// Rings so far in this process, every test's included.
#[cfg(test)]
pub(crate) fn rings() -> usize {
    RINGS.load(Ordering::SeqCst)
}

/// How often waits on this thread looked at their turn.
#[cfg(test)]
pub(crate) fn looks_on_this_thread() -> usize {
    LOOKS.with(std::cell::Cell::get)
}
