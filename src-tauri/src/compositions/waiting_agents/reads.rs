use std::sync::Arc;

use act_door::{Attached, StreamOwner};

#[cfg(target_os = "macos")]
use super::operations::RepositoryWaits;
use super::operations::{WaitingAgents, WaitingAgentsNow};

/// Who waits, as the watch of the menu bar last counted.
#[derive(Clone)]
pub(crate) struct Reads(Arc<StreamOwner<WaitingAgents>>);

impl Default for Reads {
    fn default() -> Self {
        Self(Arc::new(StreamOwner::new(WaitingAgentsNow::default())))
    }
}

impl Reads {
    #[cfg(target_os = "macos")]
    pub(crate) fn tell(&self, repositories: Vec<RepositoryWaits>) {
        if self.0.publish(WaitingAgentsNow { repositories }).is_err() {
            log::warn!("menu bar: who waits was not told to the page");
        }
    }

    pub(super) fn attach(&self) -> Attached<WaitingAgents> {
        self.0.attach()
    }
}
