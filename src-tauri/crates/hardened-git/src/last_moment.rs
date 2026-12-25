//! When every run of one question ends. A run asks Git other things first, each with a time of its
//! own, and a question asks many, so the moment is kept for the thread that asks them.

use std::cell::Cell;
use std::time::{Duration, Instant};

thread_local! { static LAST_MOMENT: Cell<Option<Instant>> = const { Cell::new(None) }; }

struct Restore(Option<Instant>);

impl Drop for Restore {
    fn drop(&mut self) {
        LAST_MOMENT.set(self.0);
    }
}

/// `ask`, whose runs of `git` on this thread all end by `moment`, what they ask first too. Another
/// one that is nearer holds. A thread that `ask` starts is given [`last_moment`] by hand.
pub fn ending_by<T>(moment: Option<Instant>, ask: impl FnOnce() -> T) -> T {
    let before = last_moment();
    let nearest = before.into_iter().chain(moment).min();
    let _restore = Restore(LAST_MOMENT.replace(nearest));
    ask()
}

/// By when the runs that this thread starts end.
pub fn last_moment() -> Option<Instant> {
    LAST_MOMENT.get()
}

/// `longest`, or what is left until the last moment.
pub(crate) fn at_most(longest: Duration) -> Duration {
    last_moment().map_or(longest, |moment| {
        longest.min(moment.saturating_duration_since(Instant::now()))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_nearest_moment_holds_and_goes_with_its_question() {
        let now = Instant::now();
        let (near, far) = (now + Duration::from_mins(1), now + Duration::from_mins(2));
        ending_by(Some(near), || {
            ending_by(Some(far), || assert_eq!(last_moment(), Some(near)));
            ending_by(None, || assert_eq!(last_moment(), Some(near)));
            assert!(at_most(Duration::from_mins(5)) <= Duration::from_mins(1));
        });
        assert_eq!(last_moment(), None);
        ending_by(Some(now), || assert!(at_most(Duration::MAX).is_zero()));
    }
}
