use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use agents_at_work::running::Running;

use crate::load::servers_ended::ServersEnded;
use crate::next_ports::NextPorts;
use crate::process_signal::Stops;

/// What the reading of load and the stop of a dev server work on.
#[derive(Clone)]
pub struct ThisComputer {
    pub(crate) running: Running,
    pub(crate) stops: Stops,
    servers_ended: Arc<Mutex<ServersEnded>>,
    next_ports: Arc<Mutex<NextPorts>>,
}

impl ThisComputer {
    pub fn beside(running: Running) -> Self {
        Self {
            running,
            stops: Stops::on_this_computer(),
            servers_ended: Arc::default(),
            next_ports: Arc::default(),
        }
    }

    pub(crate) fn servers_ended(&self) -> MutexGuard<'_, ServersEnded> {
        let ended = self.servers_ended.lock();
        ended.unwrap_or_else(PoisonError::into_inner)
    }

    pub(crate) fn next_ports(&self) -> MutexGuard<'_, NextPorts> {
        let next = self.next_ports.lock();
        next.unwrap_or_else(PoisonError::into_inner)
    }

    /// With what a stop works on.
    #[cfg(all(unix, any(test, feature = "test-hooks")))]
    #[must_use]
    pub fn stopping_on(self, stops: Stops) -> Self {
        Self { stops, ..self }
    }
}
