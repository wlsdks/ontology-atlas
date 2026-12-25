use std::sync::Arc;

use agent_writes::{Placed, PlainCommand};
use tauri::{AppHandle, Manager, Runtime};

use super::AcpSessions;
use super::placement::{place_in_session, reads_inside_project};
use crate::workarounds::fix_worktree::FixStarts;

/// What the operations on a hosted agent need of the app.
#[derive(Clone)]
pub(crate) struct HostedAgents(Arc<dyn AgentsOfTheApp>);

pub(in crate::acp) trait AgentsOfTheApp: Send + Sync {
    fn sessions(&self) -> &AcpSessions;
    fn starts(&self) -> &FixStarts;
}

impl<R: Runtime> AgentsOfTheApp for AppHandle<R> {
    fn sessions(&self) -> &AcpSessions {
        self.state::<AcpSessions>().inner()
    }

    fn starts(&self) -> &FixStarts {
        self.state::<FixStarts>().inner()
    }
}

impl HostedAgents {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self(Arc::new(app.clone()))
    }

    #[cfg(test)]
    pub(in crate::acp) fn through(app: impl AgentsOfTheApp + 'static) -> Self {
        Self(Arc::new(app))
    }

    pub(in crate::acp) fn places(&self, session_id: &str, path: Option<&str>) -> Placed {
        place_in_session(self.0.sessions(), self.0.starts(), session_id, path)
    }

    pub(in crate::acp) fn places_command(
        &self,
        session_id: &str,
        PlainCommand { command, cwd }: PlainCommand<'_>,
    ) -> Placed {
        if reads_inside_project(self.0.sessions(), session_id, command, cwd) {
            Placed::CodeFolder
        } else {
            Placed::Elsewhere
        }
    }
}
