use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

use atlas_contract::{Budget, Late};
use machine_calls::process_key::ProcessKey;
use machine_facts::{Known, MachineFacts, ProcessTable};

use crate::acp::session::AcpSessions;

use super::agent_processes::{AgentProcess, agents_at_work};
use super::pids_of;

/// The agent sessions Atlas itself started.
trait AtlasAgents: Send + Sync {
    /// Each one running now, with the folder it works in.
    fn session_roots(&self) -> Vec<(ProcessKey, PathBuf)>;
    /// Each one that ended so lately that a table of processes may still name it.
    fn ended_lately(&self) -> Vec<ProcessKey>;
}

impl<R: Runtime> AtlasAgents for AppHandle<R> {
    fn session_roots(&self) -> Vec<(ProcessKey, PathBuf)> {
        self.state::<AcpSessions>().session_roots()
    }

    fn ended_lately(&self) -> Vec<ProcessKey> {
        self.state::<AcpSessions>().ended_lately()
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
        // Read after `acp_pids`, so a session that ends between the two is in one of them.
        let ended = self.agents.ended_lately();
        let table = tauri::async_runtime::block_on(self.machine.processes(budget.left()?));
        Ok(table.map(|table| agents_at_work(&table, &of_atlas(&table, acp_pids, &ended))))
    }
}

/// The pids whose command trees are Atlas's own in `table`, which may be older than an end.
fn of_atlas(table: &ProcessTable, running: &[u32], ended: &[ProcessKey]) -> Vec<u32> {
    let listed = ended.iter().filter(|key| table.listing.has(**key));
    running
        .iter()
        .copied()
        .chain(listed.map(|key| key.pid()))
        .collect()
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

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use atlas_contract::Why;
    use machine_calls::processes::ProcessRecord;
    use machine_calls::scripted::{Scripted, ScriptedProcesses};
    use tokio::runtime::{Builder, Handle};

    use super::*;
    use crate::work_status::agent_processes::credit_to_agents;

    const PERSON: u32 = 501;
    const LIMIT: Duration = Duration::from_secs(5);

    fn process(pid: u32, parent: u32, name: &str) -> Scripted {
        Scripted {
            record: ProcessRecord {
                key: ProcessKey::fixture(pid),
                parent,
                uid: PERSON,
                name: name.into(),
            },
            executable: Some(format!("/opt/{name}").into()),
            working_folder: Some("/work".into()),
        }
    }

    #[test]
    fn a_table_older_than_the_end_of_an_atlas_conversation_credits_nothing_of_it() {
        let runtime = Builder::new_current_thread()
            .enable_time()
            .start_paused(true)
            .build();
        runtime.expect("a runtime").block_on(async {
            let tree = vec![process(77, 30, "node"), process(78, 77, "claude")];
            let computer = ScriptedProcesses::running(PERSON, tree);
            let facts = MachineFacts::of(&Handle::current(), computer.clone());
            let ended = [ProcessKey::fixture(77)];
            let outside = async |ended: &[ProcessKey]| {
                let table = facts.processes(LIMIT).await;
                table.map(|table| {
                    let agents = credit_to_agents(&table, &of_atlas(&table, &[], ended));
                    agents.iter().map(|agent| agent.pid).collect::<Vec<_>>()
                })
            };
            assert_eq!(outside(&ended).await, Known::Yes(vec![]));
            let later_with_its_number = [ProcessKey::fixture_started(77, 1)];
            assert_eq!(outside(&later_with_its_number).await, Known::Yes(vec![78]));
            computer.refuse();
            tokio::time::advance(Duration::from_secs(2)).await;
            assert_eq!(outside(&ended).await, Known::AsOf(vec![], Why::Refused));
            assert_eq!(outside(&[]).await, Known::AsOf(vec![78], Why::Refused));
        });
    }
}
