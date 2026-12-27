//! The helper program "Atlas Hand", which alone holds macOS's permission. The desk asks it through
//! [`Hand`]; who it is and how it starts is the seat's.

use std::sync::mpsc::Receiver;
use std::time::Duration;

use hand_rules::names::BundleId;
use hand_rules::wire::{AskOf, ToldOf};

#[cfg(target_os = "macos")]
mod lines;
#[cfg(target_os = "macos")]
pub(crate) mod seat;
#[cfg(target_os = "macos")]
pub(crate) mod stand_in;
#[cfg(target_os = "macos")]
pub(crate) mod start;

/// One helper program, from its hello to its end. A later one counts the parts of an app anew.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub(crate) struct Life(pub(crate) u64);

/// A large app is read in some seconds. A helper that takes longer hangs, and is ended.
const ANSWERS_WITHIN: Duration = Duration::from_secs(30);

/// An ask that went out.
pub(crate) struct Asked {
    pub(crate) id: u64,
    heard: Receiver<Heard>,
}

/// What comes of an ask.
pub(crate) enum Heard {
    /// The helper does one after the other, and all before it are done.
    IsTakenUp,
    Told(ToldOf),
}

/// No more than comes of one ask.
pub(crate) const HEARD_OF_ONE: usize = 2;

/// Nobody can tell what became of an ask.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum NoAnswer {
    /// The helper died, or none starts.
    Gone,
    /// It took too long, and was ended for it.
    Late,
    /// The helper is never in that app, whoever asks.
    Never,
    /// The switch is off, and nothing went out.
    TurnedOff,
}

impl Asked {
    pub(crate) const fn of(id: u64, heard: Receiver<Heard>) -> Self {
        Self { id, heard }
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
    fn answers_within(&self) -> Duration {
        ANSWERS_WITHIN
    }
}

/// Its time runs from when the helper takes it up: one behind a slow one is not late for that. Until then
/// whoever asked before it ends a helper that hangs.
pub(crate) fn answered(
    hand: &dyn Hand,
    by: Life,
    asked: &Asked,
    within: Duration,
) -> Result<ToldOf, NoAnswer> {
    use std::sync::mpsc::RecvTimeoutError::{Disconnected, Timeout};
    match asked.heard.recv().map_err(|_| NoAnswer::Gone)? {
        Heard::Told(told) => return Ok(told),
        Heard::IsTakenUp => {}
    }
    match asked.heard.recv_timeout(within) {
        Ok(Heard::Told(told)) => Ok(told),
        Err(Timeout) => {
            hand.end(by);
            Err(NoAnswer::Late)
        }
        Ok(Heard::IsTakenUp) | Err(Disconnected) => Err(NoAnswer::Gone),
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
