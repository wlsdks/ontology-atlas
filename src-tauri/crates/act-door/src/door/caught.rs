//! An act's own code may panic wherever the door meets it, and so may the drop of what the act made.
//! None of it runs while a lock of the door is held.

use std::mem::take;
use std::panic::{AssertUnwindSafe, catch_unwind};

pub(crate) fn caught<T>(work: impl FnOnce() -> T) -> Option<T> {
    catch_unwind(AssertUnwindSafe(work)).ok()
}

/// Drops a value of an act. The door has said by then what it knows, and a panic changes none of it.
pub(crate) fn let_go<T>(value: T) {
    let _ = caught(|| drop(value));
}

/// What an offer named, let go one by one: a second panic while the first unwinds would end Atlas.
pub(super) struct Targets<Target, Seen>(pub Vec<(Target, Seen)>);

impl<Target, Seen> Drop for Targets<Target, Seen> {
    fn drop(&mut self) {
        for (target, seen) in take(&mut self.0) {
            let_go(target);
            let_go(seen);
        }
    }
}
