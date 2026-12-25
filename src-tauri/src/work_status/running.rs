use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use tauri::{AppHandle, Manager, Runtime};

#[cfg(not(windows))]
use act_door::Turns;
use atlas_contract::{Budget, Late, Reading, Why};
use build_output::KeepFree;
use machine_calls::process_key::ProcessKey;
use machine_facts::{Known, MachineFacts, ProcessTable};
use started_work::StartedWork;

use crate::git::{PageIndexes, worktree_folders};

use super::agent_processes::agents_told;
use super::agent_roll::Agents;
use super::build_output::BuildOutput;
#[cfg(not(windows))]
use super::cleanup::removed::{LastRemoval, last_removal_of};
use super::load::script_name::script_name;
use super::load::{Asked, LoadAnswer, LoadRead, joined, source_reading};
use super::pids_of;
use super::process_signal::Stops;

/// An agent program Atlas runs for one conversation, and the folder it works in.
#[derive(Debug, Clone)]
pub(crate) struct HostedAgent {
    pub(crate) key: ProcessKey,
    pub(crate) runtime_id: String,
    pub(crate) folder: PathBuf,
}

/// The agent sessions Atlas itself started.
pub(crate) trait AtlasAgents: Send + Sync {
    /// Each one running now.
    fn hosted_agents(&self) -> Vec<HostedAgent>;
    /// Each one that ended so lately that a table of processes may still name it.
    fn ended_lately(&self) -> Vec<ProcessKey>;
    /// The folder and id of each task Atlas started whose terminal it holds open now.
    fn open_task_folders(&self) -> Vec<(PathBuf, String)>;
}

/// What the app hands over before the first ask, as managed state.
pub(crate) struct NeedsOfRunning {
    pub(crate) agents: Arc<dyn AtlasAgents>,
    /// For what an offer has to change before it can show anything: only Cleanup's fetch.
    #[cfg(not(windows))]
    pub(crate) turns_of_an_offer: Turns,
}

/// For [`AtlasAgents::open_task_folders`].
pub(crate) fn folders_of_open_tasks(started: &StartedWork) -> Vec<(PathBuf, String)> {
    // A system without terminals lists no task.
    let tasks = started.list().unwrap_or_default();
    folders_of_open(tasks.into_iter().map(|task| TaskHeld {
        terminals_run: task.terminals.iter().map(|one| one.is_running).collect(),
        folder: task.folder,
        id: task.id.to_string(),
    }))
}

/// What decides whether a started task's folder is looked at for sessions.
pub(super) struct TaskHeld {
    pub(super) folder: PathBuf,
    pub(super) id: String,
    /// Whether each of its terminals still runs.
    pub(super) terminals_run: Vec<bool>,
}

/// A task whose terminals have all ended, or that has none, is still listed; its folder is left alone.
pub(super) fn folders_of_open(tasks: impl IntoIterator<Item = TaskHeld>) -> Vec<(PathBuf, String)> {
    let is_open = |task: &TaskHeld| task.terminals_run.contains(&true);
    let open = tasks.into_iter().filter(is_open);
    open.map(|task| (task.folder, task.id)).collect()
}

/// What Running's reads need of the app, so none of them names it.
#[derive(Clone)]
pub(crate) struct Running {
    agents: Arc<dyn AtlasAgents>,
    machine: MachineFacts,
    pub(super) stops: Stops,
    pub(super) build_output: BuildOutput,
    pub(super) data_folder: Option<PathBuf>,
    pub(super) indexes: PageIndexes,
    #[cfg(not(windows))]
    pub(super) last_removal: LastRemoval,
    /// For the fetch of Cleanup's offer, which the door gives no turn.
    #[cfg(not(windows))]
    pub(super) turns: Turns,
}

impl Running {
    pub(crate) fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let needs = app.state::<NeedsOfRunning>();
        Self {
            agents: Arc::clone(&needs.agents),
            machine: machine_of(app),
            stops: Stops::on_this_computer(),
            build_output: BuildOutput::of(app),
            data_folder: app.path().app_data_dir().ok(),
            indexes: PageIndexes::of(app),
            #[cfg(not(windows))]
            last_removal: last_removal_of(app),
            #[cfg(not(windows))]
            turns: needs.turns_of_an_offer.clone(),
        }
    }

    /// For the clears of a rule that keeps `keep` free.
    pub(super) fn keeping_free(self, keep: KeepFree) -> Self {
        Self {
            build_output: self.build_output.keeping_free(keep),
            ..self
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

    /// The agent programs outside Atlas, at work and gone. The caller's thread waits, so it is a
    /// blocking one.
    pub(super) fn agents_outside(
        &self,
        acp_pids: &[u32],
        budget: &Budget,
    ) -> Result<Known<Agents>, Late> {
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
            worktrees: &worktrees,
            home: home.as_deref(),
            acp_pids: &of_atlas(&load.table, &running, &ended),
            session_pids: &shown.session_pids,
            step_starts_ms: shown.step_starts_ms.as_ref(),
        };
        Ok(Some(LoadAnswer::Read(Box::new(joined(&load, asked)))))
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

/// Off holds here, so no ask starts a read; it ends once a read in flight did and every figure is
/// gone.
pub(super) async fn switch_load<R: Runtime>(app: &AppHandle<R>, on: bool) {
    machine_of(app).switch_load(on).await;
}

#[cfg(all(test, unix))]
impl Running {
    /// With what a stop works on.
    pub(crate) fn stopping_on(self, stops: Stops) -> Self {
        Self { stops, ..self }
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
