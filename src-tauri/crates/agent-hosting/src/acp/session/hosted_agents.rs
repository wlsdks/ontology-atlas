use std::path::Path;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};
use turn_judge::{Placed, PlainCommand};

use super::AcpSessions;
use super::ending::end_orphans;
use super::hand_server::HandNow;
use super::placement::{place_in_session, reads_inside_project};
use workarounds::fix_worktree::FixStarts;

/// What the operations on a hosted agent need of the app.
#[derive(Clone)]
pub struct HostedAgents(Arc<dyn AgentsOfTheApp>);

pub trait AgentsOfTheApp: Send + Sync {
    fn sessions(&self) -> &AcpSessions;
    fn starts(&self) -> &FixStarts;
    fn end_orphans(&self);
}

impl<R: Runtime> AgentsOfTheApp for AppHandle<R> {
    fn sessions(&self) -> &AcpSessions {
        self.state::<AcpSessions>().inner()
    }

    fn starts(&self) -> &FixStarts {
        self.state::<FixStarts>().inner()
    }

    fn end_orphans(&self) {
        end_orphans(self);
    }
}

impl HostedAgents {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self(Arc::new(app.clone()))
    }

    #[cfg(test)]
    pub(in crate::acp) fn through(app: impl AgentsOfTheApp + 'static) -> Self {
        Self(Arc::new(app))
    }

    pub(in crate::acp) fn places(&self, session_id: &str, path: Option<&str>) -> Placed {
        place_in_session(self.0.sessions(), self.0.starts(), session_id, path)
    }

    pub(in crate::acp) fn end_orphans(&self) {
        self.0.end_orphans();
    }

    /// Whether this session was started for a fix, in its own worktree.
    pub(in crate::acp) fn works_on_a_fix(&self, session_id: &str) -> bool {
        matches!(self.0.sessions().fix_session(session_id), Ok(Some(_)))
    }

    /// Whether an allow this session's program keeps in a file lets a write of it go without a question.
    pub(in crate::acp) fn keeps_an_allow(&self, session_id: &str) -> bool {
        self.0.sessions().keeps_an_allow(session_id)
    }

    /// The hand this session's agent was handed, if any.
    pub(in crate::acp) fn hand_now(&self, session_id: &str) -> Option<HandNow> {
        self.0.sessions().hand_now(session_id)
    }

    /// Whether `folder` is where this session was started.
    pub(in crate::acp) fn runs_in(&self, session_id: &str, folder: &Path) -> bool {
        let started_in = self.0.sessions().vault_root(session_id);
        started_in.is_ok_and(|started_in| started_in == folder)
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
