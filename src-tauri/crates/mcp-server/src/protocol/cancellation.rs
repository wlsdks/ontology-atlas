//! When a `notifications/cancelled` takes effect, as the JavaScript server's one thread decided it.
//!
//! The SDK drops the answer of a request whose cancellation it read before the handler's promise
//! settled. It reads input only between handlers or while a handler awaits, and every tool handler
//! of the JavaScript server ran to its end without awaiting, except where it waited for a person. So
//! a cancellation read with the request (the same chunk, or while it was still queued) or while its
//! call waited took effect; one that arrived while a handler ran on its own was read only after the
//! answer was sent, and the call was answered. This server reads input on its own thread, so it
//! keeps the second kind back: such a cancellation is held, and takes effect only if the call then
//! waits. A handler sees the cancellation that took effect, and only that one drops the answer.
//!
//! Every change is made under the session's state lock, so the reader and the worker see one order.

use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Default)]
pub struct Cancellation {
    /// The cancellation took effect: the handler may stop, and the answer is dropped.
    effective: AtomicBool,
    /// A cancellation arrived while the handler ran on its own; it takes effect if the call waits.
    held: AtomicBool,
    /// The handler is running and not waiting off the queue.
    running: AtomicBool,
}

impl Cancellation {
    /// The flag a handler and a wait read: set once the cancellation took effect.
    pub fn flag(&self) -> &AtomicBool {
        &self.effective
    }

    pub fn took_effect(&self) -> bool {
        self.effective.load(Ordering::SeqCst)
    }

    /// The client cancelled the request.
    pub(super) fn cancel(&self) {
        if self.running.load(Ordering::SeqCst) {
            self.held.store(true, Ordering::SeqCst);
        } else {
            self.effective.store(true, Ordering::SeqCst);
        }
    }

    /// The handler runs on its own, so a cancellation arriving now is held.
    pub(super) fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    /// The handler started, or would have on the JavaScript server's one thread.
    pub(super) fn start(&self) {
        self.running.store(true, Ordering::SeqCst);
    }

    /// The call waits off the queue: a cancellation held so far takes effect, and so does any that
    /// arrives while it waits.
    pub(super) fn begin_wait(&self) {
        self.running.store(false, Ordering::SeqCst);
        if self.held.load(Ordering::SeqCst) {
            self.effective.store(true, Ordering::SeqCst);
        }
    }

    /// The wait ended and the handler runs on.
    pub(super) fn end_wait(&self) {
        self.running.store(true, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cancellation_takes_effect_before_the_handler_starts_and_while_it_waits_but_not_while_it_runs(
    ) {
        let queued = Cancellation::default();
        queued.cancel();
        assert!(queued.took_effect());

        let running = Cancellation::default();
        running.start();
        running.cancel();
        assert!(
            !running.took_effect(),
            "a call running on its own is answered"
        );
        running.begin_wait();
        assert!(
            running.took_effect(),
            "the held cancellation takes effect when the call waits"
        );

        let waiting = Cancellation::default();
        waiting.start();
        waiting.begin_wait();
        waiting.cancel();
        assert!(waiting.took_effect());
        waiting.end_wait();
        assert!(
            waiting.took_effect(),
            "a cancellation that took effect stays"
        );
    }
}
