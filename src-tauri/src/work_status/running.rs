use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use atlas_contract::{Budget, Late};
use machine_calls::process_key::ProcessKey;
use machine_facts::{Known, MachineFacts};

use crate::acp::session::AcpSessions;

use super::agent_processes::{AgentProcess, agents_at_work};
use super::pids_of;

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
    machine: MachineFacts,
    pub(super) data_folder: Option<PathBuf>,
}

impl Running {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self {
            agents: Arc::new(app.clone()),
            machine: machine_of(app),
            data_folder: app.path().app_data_dir().ok(),
        }
    }

    pub(super) fn agent_roots(&self) -> Vec<(ProcessKey, PathBuf)> {
        self.agents.session_roots()
    }

    pub(super) fn agent_pids(&self) -> Vec<u32> {
        pids_of(&self.agent_roots())
    }

    /// The agent programs outside Atlas at work now. The caller's thread waits, so it is a
    /// blocking one.
    pub(super) fn agents_outside(
        &self,
        acp_pids: &[u32],
        budget: &Budget,
    ) -> Result<Known<Vec<AgentProcess>>, Late> {
        let table = tauri::async_runtime::block_on(self.machine.processes(budget.left()?));
        Ok(table.map(|table| agents_at_work(&table, acp_pids)))
    }
}

/// The app's one owner of these facts, started by whoever needs it first.
fn machine_of<R: Runtime>(app: &AppHandle<R>) -> MachineFacts {
    if app.try_state::<MachineFacts>().is_none() {
        let runtime = tauri::async_runtime::handle();
        // Of two at once the first stays, and the other's lane ends with it.
        app.manage(MachineFacts::of_this_computer(runtime.inner()));
    }
    app.state::<MachineFacts>().inner().clone()
}
