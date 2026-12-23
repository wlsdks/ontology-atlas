use std::time::{Duration, Instant};

/// The time is up and nobody waits for the answer any more.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Late;

/// Until when an answer is wanted. One budget covers everything a reader does for one call.
#[derive(Debug)]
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
    fn a_reader_whose_time_is_up_ends_at_its_next_step() {
        fn read(budget: &Budget) -> Result<&'static str, Halt<&'static str>> {
            budget.at_most(AN_HOUR)?;
            Err(Halt::Refused("reached"))
        }
        assert_eq!(read(&Budget::of(Duration::ZERO)), Err(Halt::Late));
        assert_eq!(read(&Budget::of(AN_HOUR)), Err(Halt::Refused("reached")));
    }
}
