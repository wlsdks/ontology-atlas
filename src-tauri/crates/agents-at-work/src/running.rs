use std::path::PathBuf;
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

#[cfg(not(windows))]
use act_door::Turns;
use atlas_contract::{Budget, Late, Why};
use machine_calls::process_key::ProcessKey;
use machine_facts::{HeldLoad, Known, MachineFacts, ProcessTable};
use started_work::StartedWork;

use git_calls::kept_indexes::PageIndexes;

use crate::agent_processes::agents_told;
use crate::agent_roll::Agents;
use crate::script_name::script_name;

/// An agent program Atlas runs for one conversation, and the folder it works in.
#[derive(Debug, Clone)]
pub struct HostedAgent {
    pub key: ProcessKey,
    pub runtime_id: String,
    pub folder: PathBuf,
}

pub fn pids_of(agents: &[HostedAgent]) -> Vec<u32> {
    agents.iter().map(|agent| agent.key.pid()).collect()
}

/// The agent sessions Atlas itself started.
pub trait AtlasAgents: Send + Sync {
    /// Each one running now.
    fn hosted_agents(&self) -> Vec<HostedAgent>;
    /// Each one that ended so lately that a table of processes may still name it.
    fn ended_lately(&self) -> Vec<ProcessKey>;
    /// The folder and id of each task Atlas started whose terminal it holds open now.
    fn open_task_folders(&self) -> Vec<(PathBuf, String)>;
}

/// What the app hands over before the first ask, as managed state.
pub struct NeedsOfRunning {
    pub agents: Arc<dyn AtlasAgents>,
    /// For what an offer has to change before it can show anything: only Cleanup's fetch.
    #[cfg(not(windows))]
    pub turns_of_an_offer: Turns,
}

/// For [`AtlasAgents::open_task_folders`].
pub fn folders_of_open_tasks(started: &StartedWork) -> Vec<(PathBuf, String)> {
    // A system without terminals lists no task.
    let tasks = started.list().unwrap_or_default();
    folders_of_open(tasks.into_iter().map(|task| TaskHeld {
        terminals_run: task.terminals.iter().map(|one| one.is_running).collect(),
        folder: task.folder,
        id: task.id.to_string(),
    }))
}

/// What decides whether a started task's folder is looked at for sessions.
pub struct TaskHeld {
    pub folder: PathBuf,
    pub id: String,
    /// Whether each of its terminals still runs.
    pub terminals_run: Vec<bool>,
}

/// A task whose terminals have all ended, or that has none, is still listed; its folder is left alone.
pub fn folders_of_open(tasks: impl IntoIterator<Item = TaskHeld>) -> Vec<(PathBuf, String)> {
    let is_open = |task: &TaskHeld| task.terminals_run.contains(&true);
    let open = tasks.into_iter().filter(is_open);
    open.map(|task| (task.folder, task.id)).collect()
}

/// What Running's reads need of the app, so none of them names it.
#[derive(Clone)]
pub struct Running {
    agents: Arc<dyn AtlasAgents>,
    machine: MachineFacts,
    pub data_folder: Option<PathBuf>,
    pub indexes: PageIndexes,
}

impl Running {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let needs = app.state::<NeedsOfRunning>();
        Self {
            agents: Arc::clone(&needs.agents),
            machine: machine_of(app),
            data_folder: app.path().app_data_dir().ok(),
            indexes: PageIndexes::of(app),
        }
    }

    pub fn hosted_agents(&self) -> Vec<HostedAgent> {
        self.agents.hosted_agents()
    }

    pub fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
        self.agents.open_task_folders()
    }

    /// Each conversation of Atlas that ended so lately that a table of processes may still name it.
    pub fn ended_lately(&self) -> Vec<ProcessKey> {
        self.agents.ended_lately()
    }

    /// What this computer spends; `None` while load is not switched on. The caller's thread waits, so
    /// it is a blocking one.
    pub fn load(&self, budget: &Budget) -> Result<Option<Known<HeldLoad>>, Late> {
        Ok(tauri::async_runtime::block_on(
            self.machine.load(budget.left()?),
        ))
    }

    pub fn agent_pids(&self) -> Vec<u32> {
        pids_of(&self.hosted_agents())
    }

    /// The agent programs outside Atlas, at work and gone. The caller's thread waits, so it is a
    /// blocking one.
    pub fn agents_outside(&self, acp_pids: &[u32], budget: &Budget) -> Result<Known<Agents>, Late> {
        // Read after `acp_pids`, so a session that ends between the two is in one of them.
        let ended = self.agents.ended_lately();
        let table = tauri::async_runtime::block_on(self.machine.processes(budget.left()?));
        Ok(agents_told(table, |table| {
            of_atlas(table, acp_pids, &ended)
        }))
    }
}

impl Running {
    /// Whether a command the agent program `agent_pid` of an Atlas conversation started still runs;
    /// `None` where the processes cannot be told now. The caller's thread waits, so it is a blocking
    /// one.
    pub fn left_running(&self, agent_pid: u32, budget: &Budget) -> Result<Option<bool>, Late> {
        let hosted = self.hosted_agents();
        let Some(agent) = hosted.iter().find(|agent| agent.key.pid() == agent_pid) else {
            return Ok(Some(false));
        };
        match tauri::async_runtime::block_on(self.machine.processes(budget.left()?)) {
            Known::Yes(table) => Ok(Some(table.runs_a_command_of(agent.key))),
            Known::AsOf(_, Why::Late) | Known::Unknown(Why::Late) => Err(Late),
            Known::AsOf(..) | Known::Unknown(_) => Ok(None),
        }
    }
}

/// The pids whose command trees are Atlas's own in `table`, which may be older than an end.
pub fn of_atlas(table: &ProcessTable, running: &[u32], ended: &[ProcessKey]) -> Vec<u32> {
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
        app.manage(MachineFacts::of_this_computer(runtime.inner(), script_name));
    }
    app.state::<MachineFacts>().inner().clone()
}

/// Off holds here, so no ask starts a read; it ends once a read in flight did and every figure is
/// gone.
pub async fn switch_load<R: Runtime>(app: &AppHandle<R>, on: bool) {
    machine_of(app).switch_load(on).await;
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use machine_calls::processes::ProcessRecord;
    use machine_calls::scripted::{Scripted, ScriptedProcesses};

    use super::*;
    use crate::agent_processes::credit_to_agents;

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

    /// Shared for a second, and told with its reason while newer listings miss.
    #[test]
    fn a_table_older_than_the_end_of_an_atlas_conversation_credits_nothing_of_it() {
        let tree = vec![process(77, 30, "node"), process(78, 77, "claude")];
        let computer = ScriptedProcesses::running(PERSON, tree);
        let runtime = tauri::async_runtime::handle();
        let facts = MachineFacts::of(runtime.inner(), computer, script_name);
        let Known::Yes(table) = tauri::async_runtime::block_on(facts.processes(LIMIT)) else {
            panic!("the table is read");
        };
        let outside = |ended: ProcessKey| {
            let agents = credit_to_agents(&table, &of_atlas(&table, &[], &[ended]));
            agents.iter().map(|agent| agent.pid).collect::<Vec<_>>()
        };
        assert!(outside(ProcessKey::fixture(77)).is_empty());
        let later_with_its_number = ProcessKey::fixture_started(77, 1);
        assert_eq!(outside(later_with_its_number), [78]);
    }
}
