//! What Atlas did with nobody pressing, as the panel tells it: build cache it cleared by the person's rule.

use std::cell::Cell;

use atlas_contract::Moment;

const TOLD_FOR_MS: i64 = 24 * 60 * 60 * 1_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Cleared {
    /// Whole ones the free space of the disk grew by.
    pub(crate) gigabytes: u64,
    pub(crate) ended_at: Moment,
}

/// Asks the owner of build output, which the app names.
pub(crate) struct ActsAlone(pub(crate) fn(&tauri::AppHandle) -> Option<Cleared>);

thread_local! {
    /// The end of the last one the panel showed. On the main thread.
    static SHOWN: Cell<Option<Moment>> = const { Cell::new(None) };
}

/// The one to show now, which counts as shown from here on.
pub(super) fn to_show(last: Option<Cleared>, now: Moment) -> Option<Cleared> {
    let cleared = last.filter(|cleared| is_told(*cleared, SHOWN.get(), now))?;
    SHOWN.set(Some(cleared.ended_at));
    Some(cleared)
}

/// For a day, and past it until the person has opened the panel once.
fn is_told(cleared: Cleared, shown: Option<Moment>, now: Moment) -> bool {
    let is_new = now.epoch_ms() - cleared.ended_at.epoch_ms() < TOLD_FOR_MS;
    cleared.gigabytes > 0 && (is_new || shown != Some(cleared.ended_at))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(hours: i64) -> Moment {
        Moment::at_epoch_ms(hours * 60 * 60 * 1_000).expect("a moment")
    }

    #[test]
    fn it_is_told_for_a_day_and_never_goes_unseen() {
        let cleared = Cleared {
            gigabytes: 12,
            ended_at: at(100),
        };
        let seen = Some(at(100));
        for (shown, now, is_told_then) in [
            (None, 101, true),
            (seen, 123, true),
            (seen, 124, false),
            (None, 200, true),
            (Some(at(50)), 200, true),
        ] {
            assert_eq!(is_told(cleared, shown, at(now)), is_told_then, "{now}");
        }
        let under_one = Cleared {
            gigabytes: 0,
            ..cleared
        };
        assert!(!is_told(under_one, None, at(101)));
    }
}
