//! How long what Moru says stands before somebody: no time passes while nobody sees it, and it does not go
//! from under a pointer.

use std::time::{Duration, Instant};

/// Once the pointer has gone.
const LINGERS: Duration = Duration::from_secs(2);

#[derive(Debug, Clone, Copy)]
pub(in crate::app_shell) struct Before {
    /// Nothing hides it: no app in full screen, no locked screen, no screen that sleeps.
    pub(in crate::app_shell) is_in_sight: bool,
    pub(in crate::app_shell) is_under_the_pointer: bool,
}

#[derive(Debug, Clone, Copy)]
pub(in crate::app_shell) struct CardTime {
    stands: Duration,
    until: Instant,
    was_in_sight: bool,
}

impl CardTime {
    pub(in crate::app_shell) fn begins(now: Instant, stands: Duration) -> Self {
        Self {
            stands,
            until: now + stands,
            was_in_sight: true,
        }
    }

    pub(in crate::app_shell) const fn until(&self) -> Instant {
        self.until
    }

    pub(in crate::app_shell) fn is_over(&self, now: Instant) -> bool {
        self.until <= now
    }

    pub(in crate::app_shell) fn lasts_at_least(&mut self, until: Instant) {
        self.until = self.until.max(until);
    }

    /// Asked while the card stands, and at once when it comes into sight or goes out of it.
    pub(in crate::app_shell) fn goes_on(&mut self, now: Instant, before: Before) {
        let comes_into_sight = before.is_in_sight && !self.was_in_sight;
        self.was_in_sight = before.is_in_sight;
        if comes_into_sight || (!before.is_in_sight && self.is_over(now)) {
            self.until = now + self.stands;
        } else if before.is_under_the_pointer && self.is_over(now) {
            self.until = now + LINGERS;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const S: Duration = Duration::from_secs(1);
    const SEEN: Before = Before {
        is_in_sight: true,
        is_under_the_pointer: false,
    };
    const HIDDEN: Before = Before {
        is_in_sight: false,
        ..SEEN
    };
    const POINTED_AT: Before = Before {
        is_under_the_pointer: true,
        ..SEEN
    };

    #[test]
    fn before_somebody_it_stands_its_time_and_no_longer() {
        let now = Instant::now();
        let mut card = CardTime::begins(now, 14 * S);
        card.goes_on(now + 13 * S, SEEN);
        assert!(!card.is_over(now + 13 * S));
        card.goes_on(now + 14 * S, SEEN);
        assert!(card.is_over(now + 14 * S));
    }

    #[test]
    fn whoever_comes_back_has_its_whole_time() {
        let now = Instant::now();
        let mut card = CardTime::begins(now, 14 * S);
        for after in [5, 14, 28, 3_600] {
            card.goes_on(now + after * S, HIDDEN);
            assert!(!card.is_over(now + after * S), "after {after} s");
        }
        let back = now + 3_601 * S;
        card.goes_on(back, SEEN);
        assert!(!card.is_over(back + 13 * S));
        card.goes_on(back + 14 * S, SEEN);
        assert!(card.is_over(back + 14 * S));
    }

    #[test]
    fn it_does_not_go_from_under_the_pointer() {
        let now = Instant::now();
        let mut card = CardTime::begins(now, 14 * S);
        for after in 14..60 {
            card.goes_on(now + after * S, POINTED_AT);
            assert!(!card.is_over(now + after * S), "after {after} s");
        }
        card.goes_on(now + 62 * S, SEEN);
        assert!(card.is_over(now + 62 * S));
    }
}
