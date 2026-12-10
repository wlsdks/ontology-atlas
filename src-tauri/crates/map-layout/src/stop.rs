//! The caller's question "should this layout stop?", asked between units of work: each
//! ForceAtlas2 iteration, each separation round and each cluster. Once it has answered yes, the
//! answer is kept and the caller is not asked again, so every pass still running unwinds at its
//! next check without another call.

use std::sync::atomic::{AtomicBool, Ordering};

/// The question a layout asks between units of work; `true` stops it.
pub type Stopped<'a> = &'a (dyn Fn() -> bool + Sync);

fn never_stopped() -> bool {
    false
}

pub(crate) struct Stop<'a> {
    asked: Stopped<'a>,
    seen: AtomicBool,
}

impl<'a> Stop<'a> {
    pub(crate) fn new(asked: Stopped<'a>) -> Self {
        Stop {
            asked,
            seen: AtomicBool::new(false),
        }
    }

    /// A layout nobody stops: every check answers no without a call.
    pub(crate) fn never() -> Stop<'static> {
        Stop::new(&never_stopped)
    }

    /// Asks the caller unless an earlier check already answered yes. O(1) plus the caller's call.
    pub(crate) fn now(&self) -> bool {
        if self.seen.load(Ordering::Relaxed) {
            return true;
        }
        if (self.asked)() {
            self.seen.store(true, Ordering::Relaxed);
            return true;
        }
        false
    }

    /// Stops the layout without asking: a worker that unwinds calls this so the others end at
    /// their next check.
    pub(crate) fn halt(&self) {
        self.seen.store(true, Ordering::Relaxed);
    }

    /// Whether a check has answered yes, without asking.
    pub(crate) fn seen(&self) -> bool {
        self.seen.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A stop that answers yes from its `k`-th call on, counting every call.
    pub(crate) struct After {
        pub(crate) k: usize,
        pub(crate) calls: AtomicUsize,
    }

    impl After {
        pub(crate) fn new(k: usize) -> Self {
            After {
                k,
                calls: AtomicUsize::new(0),
            }
        }

        pub(crate) fn ask(&self) -> bool {
            self.calls.fetch_add(1, Ordering::Relaxed) + 1 >= self.k
        }

        pub(crate) fn calls(&self) -> usize {
            self.calls.load(Ordering::Relaxed)
        }
    }

    #[test]
    fn a_yes_is_kept_and_the_caller_is_not_asked_again() {
        let after = After::new(2);
        let asked = || after.ask();
        let stop = super::Stop::new(&asked);
        assert!(!stop.now());
        assert!(stop.now());
        assert!(stop.now() && stop.seen());
        assert_eq!(after.calls(), 2);
    }
}
