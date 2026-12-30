use std::time::Duration;

use tokio::time::Instant;

/// When something began, by the clock a test can hold still.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Moment(Instant);

impl Moment {
    pub fn now() -> Self {
        Self(Instant::now())
    }

    pub fn ago(self) -> Duration {
        self.0.elapsed()
    }

    /// Whether it was at least `age` ago.
    pub fn is_older_than(self, age: Duration) -> bool {
        self.0.elapsed() >= age
    }
}
