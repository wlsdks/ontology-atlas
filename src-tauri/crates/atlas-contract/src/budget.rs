use std::time::{Duration, Instant};

/// The time is up and nobody waits for the answer any more.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Late;

/// Until when an answer is wanted. One budget covers everything a reader does for one call.
#[derive(Debug, Clone, Copy)]
pub struct Budget {
    until: Instant,
}

impl Budget {
    pub fn of(limit: Duration) -> Self {
        Self {
            until: Instant::now() + limit,
        }
    }

    pub fn left(&self) -> Result<Duration, Late> {
        let left = self.until.saturating_duration_since(Instant::now());
        if left.is_zero() { Err(Late) } else { Ok(left) }
    }

    /// The budget of a part the answer can do without: `most`, and never the last quarter of what is
    /// left, so an answer that leaves the part out still goes in time.
    #[must_use]
    pub fn share(&self, most: Duration) -> Self {
        let left = self.until.saturating_duration_since(Instant::now());
        Self::of(most.min(left * 3 / 4))
    }

    /// The budget of one step among several alike: `most`, and no longer than this one.
    #[must_use]
    pub fn up_to(&self, most: Duration) -> Self {
        Self {
            until: self.until.min(Instant::now() + most),
        }
    }

    /// The time limit of one step that may take `most` and no longer than what is left.
    pub fn at_most(&self, most: Duration) -> Result<Duration, Late> {
        Ok(self.left()?.min(most))
    }
}

/// Why a reader ends without an answer. `budget.left()?` ends one that is late; its own failure it
/// names by hand, since nothing else turns into a `Halt`.
#[derive(Debug, PartialEq, Eq)]
pub enum Halt<Failure> {
    Late,
    Refused(Failure),
}

impl<Failure> From<Late> for Halt<Failure> {
    fn from(Late: Late) -> Self {
        Self::Late
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const AN_HOUR: Duration = Duration::from_hours(1);

    #[test]
    fn a_step_gets_its_own_limit_or_what_is_left_of_the_whole() {
        let budget = Budget::of(AN_HOUR);
        assert_eq!(budget.at_most(AN_HOUR / 2), Ok(AN_HOUR / 2));
        let left = budget.at_most(2 * AN_HOUR).expect("time is left");
        assert!(left <= AN_HOUR, "{left:?}");
    }

    #[test]
    fn a_part_is_over_before_the_whole_and_never_takes_more_than_its_share() {
        let budget = Budget::of(AN_HOUR);
        let part = budget.share(2 * AN_HOUR).left().expect("time is left");
        assert!(part <= AN_HOUR * 3 / 4, "{part:?}");
        assert!(part > AN_HOUR / 2, "{part:?}");
        let small = budget.share(AN_HOUR / 60).left().expect("time is left");
        assert!(small <= AN_HOUR / 60, "{small:?}");
        assert_eq!(
            Budget::of(Duration::ZERO).share(AN_HOUR).left(),
            Err(Late),
            "a spent budget has no share to give"
        );
    }

    #[test]
    fn a_reader_whose_time_is_up_ends_at_its_next_step() {
        fn read(budget: &Budget) -> Result<&'static str, Halt<&'static str>> {
            budget.at_most(AN_HOUR)?;
            Err(Halt::Refused("reached"))
        }
        assert_eq!(read(&Budget::of(Duration::ZERO)), Err(Halt::Late));
        assert_eq!(read(&Budget::of(AN_HOUR)), Err(Halt::Refused("reached")));
    }
}
