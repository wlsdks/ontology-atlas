//! What the control says by the clock, and when it next says something else. At rest that is never, so no
//! timer runs then.

use std::time::Duration;

use crate::hand_control::{Did, Shows};

/// An agent that acts says what it does; one that has not for this long, when it did last.
const QUIET_AFTER_S: u64 = 10;
/// A disk that takes longer may never answer, as the switch on the page has it.
const KEPT_WITHIN: Duration = Duration::from_secs(3);
const MINUTE: u64 = 60;
const HOUR: u64 = 60 * MINUTE;

/// What is true of the moment and not of the hand.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) struct Now {
    /// How long ago an agent acted last, where that is worth saying.
    pub(super) quiet_s: Option<u64>,
    /// The disk has not said in time that Off is kept.
    pub(super) is_late: bool,
    pub(super) is_guide_open: bool,
}

/// `told_since` is how long it shows this already. Beside what is true now, how long that holds.
pub(super) fn now(
    shows: &Shows,
    told_since: Duration,
    now_ms: i64,
    is_guide_open: bool,
) -> (Now, Option<Duration>) {
    let mut now = Now {
        is_guide_open,
        ..Now::default()
    };
    let holds = match shows {
        Shows::Works {
            did, last_act_ms, ..
        } if !matches!(did, Did::Nothing | Did::UnderWay(_)) => {
            let ago = u64::try_from(now_ms.saturating_sub(*last_act_ms)).unwrap_or(0) / 1000;
            now.quiet_s = (ago >= QUIET_AFTER_S).then_some(ago - ago % step(ago));
            Some(Duration::from_secs(step(ago) - ago % step(ago)))
        }
        Shows::Off { is_kept: None, .. } => {
            let left = KEPT_WITHIN
                .checked_sub(told_since)
                .filter(|left| !left.is_zero());
            now.is_late = left.is_none();
            left
        }
        _ => None,
    };
    (now, holds)
}

/// It counts on in tens of seconds: a figure that runs would hold the eye.
const fn step(ago: u64) -> u64 {
    if ago < MINUTE {
        QUIET_AFTER_S
    } else if ago < HOUR {
        MINUTE
    } else {
        HOUR
    }
}

#[cfg(test)]
mod tests {
    use super::super::rendered_tests::app;
    use super::*;
    use crate::hand_control::{Act, Step};

    fn works(did: Did) -> Shows {
        Shows::Works {
            app: app("Notes", "/Notes.app"),
            others: Vec::new(),
            did,
            last_act_ms: 1_000,
            waits: None,
        }
    }

    fn after(seconds: i64) -> (Option<u64>, Option<u64>) {
        let at = 1_000 + seconds * 1000;
        let (now, holds) = now(&works(Did::CannotTell), Duration::ZERO, at, false);
        (now.quiet_s, holds.map(|holds| holds.as_secs()))
    }

    #[test]
    fn the_time_since_the_last_act_is_said_after_ten_seconds_and_in_ever_longer_steps() {
        assert_eq!(after(0), (None, Some(10)));
        assert_eq!(after(9), (None, Some(1)));
        assert_eq!(after(10), (Some(10), Some(10)));
        assert_eq!(after(47), (Some(40), Some(3)));
        assert_eq!(after(130), (Some(120), Some(50)));
        assert_eq!(after(7300), (Some(7200), Some(3500)));
        assert_eq!(after(-5), (None, Some(10)), "a clock that was set back");
    }

    #[test]
    fn at_rest_and_for_whoever_waits_nothing_is_timed() {
        let notes = app("Notes", "/Notes.app");
        let off = Shows::Off {
            is_kept: Some(true),
            stopped: None,
            did_not_turn_on: false,
        };
        let asks = Shows::Asks {
            app: notes.clone(),
            conversation: String::new(),
        };
        let front = Shows::WaitsForFront { app: notes };
        let looks = works(Did::Nothing);
        let is_out = works(Did::UnderWay(Step {
            act: Act::Press,
            on: "Slow".to_owned(),
        }));
        for shows in [
            Shows::AtRest,
            off,
            asks,
            front,
            looks,
            is_out,
            Shows::NeedsPermission {
                is_waited_for: false,
            },
        ] {
            let (_, holds) = now(&shows, Duration::ZERO, 1_000_000, false);
            assert_eq!(holds, None, "{shows:?}");
        }
    }

    #[test]
    fn a_disk_that_does_not_answer_in_time_has_not_kept_it() {
        let off = Shows::Off {
            is_kept: None,
            stopped: None,
            did_not_turn_on: false,
        };
        let after = |millis| {
            let (now, holds) = now(&off, Duration::from_millis(millis), 0, false);
            (now.is_late, holds)
        };
        assert_eq!(after(1000), (false, Some(Duration::from_secs(2))));
        assert_eq!(after(3000), (true, None));
    }
}
