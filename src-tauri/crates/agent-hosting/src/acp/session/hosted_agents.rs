use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde_json::{Map, Value};
use tauri::{AppHandle, Manager, Runtime};
use turn_judge::{Placed, PlainCommand};

use super::AcpSessions;
use super::ending::end_orphans;
use super::fix_scope::FixSession;
use super::placement::{place_in, place_in_session, reads_inside_project};
use workarounds::fix_worktree::FixStarts;

/// What the operations on a hosted agent need of the app.
#[derive(Clone)]
pub struct HostedAgents {
    app: Arc<dyn AgentsOfTheApp>,
    talks: Arc<dyn AsksOfTalks>,
}

/// The questions that wait in the conversations a panel has with an agent in a terminal.
pub trait AsksOfTalks: Send + Sync {
    /// `None` for a question that waits no more, or that no panel's rule may answer.
    fn asked(&self, terminal: &str, ask: &str) -> Option<AskedInTalk>;
}

/// One such question, as the agent asked it.
pub struct AskedInTalk {
    pub place: Arc<PlaceOfTalk>,
    /// The name Atlas's server has in that run alone.
    pub atlas_server: Option<String>,
    pub tool: String,
    /// `None` where they were too long to be held whole.
    pub arguments: Option<Map<String, Value>>,
}

/// Where the agent of a panel was started.
pub struct PlaceOfTalk {
    pub(in crate::acp) folder: PathBuf,
    pub(in crate::acp) fix: Option<FixSession>,
}

impl PlaceOfTalk {
    /// `folder` is a vault as its grant names it.
    pub const fn vault(folder: PathBuf) -> Self {
        Self { folder, fix: None }
    }

    pub fn folder(&self) -> &Path {
        &self.folder
    }
}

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
    pub fn of<R: Runtime>(app: &AppHandle<R>, talks: Arc<dyn AsksOfTalks>) -> Self {
        Self {
            app: Arc::new(app.clone()),
            talks,
        }
    }

    #[cfg(test)]
    pub(in crate::acp) fn through(
        app: impl AgentsOfTheApp + 'static,
        talks: Arc<dyn AsksOfTalks>,
    ) -> Self {
        Self {
            app: Arc::new(app),
            talks,
        }
    }

    pub(in crate::acp) fn asked_in_talk(&self, terminal: &str, ask: &str) -> Option<AskedInTalk> {
        self.talks.asked(terminal, ask)
    }

    pub(in crate::acp) fn places_of(&self, talk: &PlaceOfTalk, path: Option<&str>) -> Placed {
        place_in(&talk.folder, talk.fix.as_ref(), self.app.starts(), path)
    }

    pub(in crate::acp) fn places(&self, session_id: &str, path: Option<&str>) -> Placed {
        place_in_session(self.app.sessions(), self.app.starts(), session_id, path)
    }

    pub(in crate::acp) fn end_orphans(&self) {
        self.app.end_orphans();
    }

    /// Whether this session was started for a fix, in its own worktree.
    pub(in crate::acp) fn works_on_a_fix(&self, session_id: &str) -> bool {
        matches!(self.app.sessions().fix_session(session_id), Ok(Some(_)))
    }

    /// Whether an allow this session's program keeps in a file lets a write of it go without a question.
    pub(in crate::acp) fn keeps_an_allow(&self, session_id: &str) -> bool {
        self.app.sessions().keeps_an_allow(session_id)
    }

    /// Whether `folder` is where this session was started.
    pub(in crate::acp) fn runs_in(&self, session_id: &str, folder: &Path) -> bool {
        let started_in = self.app.sessions().vault_root(session_id);
        started_in.is_ok_and(|started_in| started_in == folder)
    }

    pub(in crate::acp) fn places_command(
        &self,
        session_id: &str,
        PlainCommand { command, cwd }: PlainCommand<'_>,
    ) -> Placed {
        if reads_inside_project(self.app.sessions(), session_id, command, cwd) {
            Placed::CodeFolder
        } else {
            Placed::Elsewhere
        }
    }
}
