use agents_at_work::running::Running;

use crate::process_signal::Stops;

/// What the reading of load and the stop of a dev server work on.
#[derive(Clone)]
pub struct ThisComputer {
    pub(crate) running: Running,
    pub(crate) stops: Stops,
}

impl ThisComputer {
    pub fn beside(running: Running) -> Self {
        Self {
            running,
            stops: Stops::on_this_computer(),
        }
    }

    /// With what a stop works on.
    #[cfg(all(unix, any(test, feature = "test-hooks")))]
    #[must_use]
    pub fn stopping_on(self, stops: Stops) -> Self {
        Self { stops, ..self }
    }
}
