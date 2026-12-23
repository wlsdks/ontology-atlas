use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use crate::acp::session::AcpSessions;
use crate::child_process::process_key::ProcessKey;

/// The agent sessions Atlas itself started.
trait AtlasAgents: Send + Sync {
    /// Each one running now, with the folder it works in.
    fn session_roots(&self) -> Vec<(ProcessKey, PathBuf)>;
}

impl<R: Runtime> AtlasAgents for AppHandle<R> {
    fn session_roots(&self) -> Vec<(ProcessKey, PathBuf)> {
        self.state::<AcpSessions>().session_roots()
    }
}

/// What Running's reads need of the app, so none of them names it.
#[derive(Clone)]
pub(crate) struct Running {
    agents: Arc<dyn AtlasAgents>,
    pub(super) data_folder: Option<PathBuf>,
}

impl Running {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self {
            agents: Arc::new(app.clone()),
            data_folder: app.path().app_data_dir().ok(),
        }
    }

    pub(super) fn agent_roots(&self) -> Vec<(ProcessKey, PathBuf)> {
        self.agents.session_roots()
    }

    /// The pid of each running Atlas agent session, which the process reads credit to that session.
    pub(super) fn agent_pids(&self) -> Vec<u32> {
        self.agent_roots()
            .iter()
            .map(|(key, _)| key.pid())
            .collect()
    }
}
