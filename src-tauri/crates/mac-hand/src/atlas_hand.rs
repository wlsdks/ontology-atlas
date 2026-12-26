//! The helper program "Atlas Hand", which alone holds macOS's permission. The desk asks it through
//! [`Hand`]; who it is and how it starts is the seat's.

use std::sync::mpsc::Receiver;
use std::time::Duration;

use hand_rules::names::BundleId;
use hand_rules::wire::{AskOf, ToldOf};

#[cfg(unix)]
mod lines;
#[cfg(unix)]
pub(crate) mod seat;
#[cfg(target_os = "macos")]
pub(crate) mod stand_in;
#[cfg(target_os = "macos")]
pub(crate) mod start;

/// One helper program, from its hello to its end. A later one counts the parts of an app anew.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Life(pub(crate) u64);

/// An ask that went out.
pub(crate) struct Asked {
    pub(crate) id: u64,
    told: Receiver<ToldOf>,
}

impl Asked {
    pub(crate) const fn of(id: u64, told: Receiver<ToldOf>) -> Self {
        Self { id, told }
    }
}

pub(crate) trait Hand: Send + Sync {
    /// The one that lives, or a new one. `None` when none answers: it is of another build, or is no
    /// program of Atlas's.
    fn wake(&self) -> Option<Life>;
    fn living(&self) -> Option<Life>;
    /// `None` when that one is gone, and nothing went out.
    fn send(&self, to: Life, what: AskOf) -> Option<Asked>;
    fn end(&self, life: Life);
    /// Whether the person uses the app now, once the helper has said so.
    fn is_in_front(&self, app: &BundleId) -> Option<bool>;
}

/// `None` when nobody can tell what became of it: the helper died, or gave no answer `within` and was
/// ended for it.
pub(crate) fn answered(
    hand: &dyn Hand,
    by: Life,
    asked: &Asked,
    within: Duration,
) -> Option<ToldOf> {
    use std::sync::mpsc::RecvTimeoutError::{Disconnected, Timeout};
    match asked.told.recv_timeout(within) {
        Ok(told) => Some(told),
        Err(Timeout) => {
            hand.end(by);
            None
        }
        Err(Disconnected) => None,
    }
}

/// Where the hand is not offered.
pub(crate) struct NoHand;

impl Hand for NoHand {
    fn wake(&self) -> Option<Life> {
        None
    }

    fn living(&self) -> Option<Life> {
        None
    }

    fn send(&self, _: Life, _: AskOf) -> Option<Asked> {
        None
    }

    fn end(&self, _: Life) {}

    fn is_in_front(&self, _: &BundleId) -> Option<bool> {
        None
    }
}
