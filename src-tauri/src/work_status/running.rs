use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Instant;

use tauri::{AppHandle, Manager, Runtime};

use atlas_contract::{Budget, Late, Reading, Why};
use machine_calls::process_key::ProcessKey;
use machine_facts::{Known, MachineFacts, ProcessTable};
use started_work::StartedWork;

use crate::acp::session::{AcpSessions, HostedAgent};

use super::agent_processes::{AgentProcess, agents_at_work};
use super::load::offers::HeldOffers;
use super::load::script_name::script_name;
use super::load::{Asked, LoadAnswer, LoadRead, joined, source_reading};
use super::{pids_of, worktree_folders};

/// The agent sessions Atlas itself started.
trait AtlasAgents: Send + Sync {
    /// Each one running now.
    fn hosted_agents(&self) -> Vec<HostedAgent>;
    /// Each one that ended so lately that a table of processes may still name it.
    fn ended_lately(&self) -> Vec<ProcessKey>;
    /// The folder and id of each task Atlas started whose terminal it holds open now.
    fn open_task_folders(&self) -> Vec<(PathBuf, String)>;
}

impl<R: Runtime> AtlasAgents for AppHandle<R> {
    fn hosted_agents(&self) -> Vec<HostedAgent> {
        self.state::<AcpSessions>().hosted_agents()
    }

    fn ended_lately(&self) -> Vec<ProcessKey> {
        self.state::<AcpSessions>().ended_lately()
    }

    fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
        // A system without terminals lists no task.
        let started = self.try_state::<StartedWork>();
        let tasks = started
            .and_then(|work| work.list().ok())
            .unwrap_or_default();
        let open = tasks
            .into_iter()
            .filter(|task| task.terminals.iter().any(|terminal| terminal.is_running));
        open.map(|task| (task.folder, task.id.to_string()))
            .collect()
    }
}

/// What Running's reads need of the app, so none of them names it.
#[derive(Clone)]
pub(crate) struct Running {
    agents: Arc<dyn AtlasAgents>,
    machine: MachineFacts,
    offers: HeldOffers,
    pub(super) data_folder: Option<PathBuf>,
}

impl Running {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        Self {
            agents: Arc::new(app.clone()),
            machine: machine_of(app),
            offers: offers_of(app),
            data_folder: app.path().app_data_dir().ok(),
        }
    }

    pub(super) fn hosted_agents(&self) -> Vec<HostedAgent> {
        self.agents.hosted_agents()
    }

    pub(super) fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
        self.agents.open_task_folders()
    }

    pub(super) fn agent_pids(&self) -> Vec<u32> {
        pids_of(&self.hosted_agents())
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

impl Running {
    /// Whether a command the agent program `agent_pid` of an Atlas conversation started still runs;
    /// `None` where the processes cannot be told now. The caller's thread waits, so it is a blocking
    /// one.
    pub(super) fn left_running(
        &self,
        agent_pid: u32,
        budget: &Budget,
    ) -> Result<Option<bool>, Late> {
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

/// What the page sends with an ask for load.
pub(super) struct Shown {
    pub(super) session_pids: Vec<u32>,
    pub(super) step_starts_ms: Option<HashMap<u32, i64>>,
}

impl Running {
    /// What this computer spends, for the sessions `shown` of the granted repository `root`. `None`
    /// while load is not switched on. The caller's thread waits, so it is a blocking one.
    pub(super) fn load(
        &self,
        root: &Path,
        shown: &Shown,
        budget: &Budget,
    ) -> Result<Option<LoadAnswer>, Late> {
        if source_reading() == Reading::NO_SOURCE {
            return Ok(Some(LoadAnswer::NoSource));
        }
        let worktrees = worktree_folders(root);
        let running = self.agent_pids();
        // Read after `running`, so a session that ends between the two is in one of them.
        let ended = self.agents.ended_lately();
        let told = tauri::async_runtime::block_on(self.machine.load(budget.left()?));
        let Some(told) = told else {
            return Ok(None);
        };
        self.offers.keep_for(root);
        let load = match told {
            Known::Yes(load) => load,
            Known::AsOf(_, why) | Known::Unknown(why) => {
                return match why {
                    Why::Late => Err(Late),
                    Why::NoSource => Ok(Some(LoadAnswer::NoSource)),
                    _ => Ok(Some(LoadAnswer::Read(Box::new(LoadRead::failed())))),
                };
            }
        };
        let home = crate::home::home_folder();
        let asked = Asked {
            root,
            worktrees: &worktrees,
            home: home.as_deref(),
            acp_pids: &of_atlas(&load.table, &running, &ended),
            session_pids: &shown.session_pids,
            step_starts_ms: shown.step_starts_ms.as_ref(),
        };
        // `load` is held until the offers are made, and switching off waits for it to be let go.
        let read = joined(&load, asked, &mut self.offers.lock(), Instant::now());
        drop(load);
        Ok(Some(LoadAnswer::Read(Box::new(read))))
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
        app.manage(MachineFacts::of_this_computer(runtime.inner(), script_name));
    }
    app.state::<MachineFacts>().inner().clone()
}

/// The stops the page was offered, which leave memory with the load they were made from.
pub(super) fn offers_of<R: Runtime>(app: &AppHandle<R>) -> HeldOffers {
    if app.try_state::<HeldOffers>().is_none() {
        app.manage(HeldOffers::default());
    }
    app.state::<HeldOffers>().inner().clone()
}

/// Off holds here, so no ask starts a read; it ends once a read in flight did and every figure and
/// offer is gone.
pub(super) async fn switch_load<R: Runtime>(app: &AppHandle<R>, on: bool) {
    let (machine, offers) = (machine_of(app), offers_of(app));
    machine.switch_load(on).await;
    if !on {
        offers.lock().clear();
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use machine_calls::processes::ProcessRecord;
    use machine_calls::scripted::{Scripted, ScriptedProcesses};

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
