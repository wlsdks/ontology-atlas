use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};

#[cfg(not(windows))]
use act_door::Turns;
use atlas_contract::{Budget, Late, Why};
use machine_calls::process_key::ProcessKey;
use machine_facts::{HeldLoad, Known, MachineFacts, ProcessFacts, ProcessTable};
use started_work::StartedWork;

use git_calls::kept_indexes::PageIndexes;

use crate::agent_processes::agents_told;
use crate::agent_roll::Agents;
use crate::git_watcher::is_git_watcher;
use crate::plain_text::PlainText;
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
            Known::Yes(table) => Ok(Some(self.commands_in(&table, agent.key).next().is_some())),
            Known::AsOf(_, Why::Late) | Known::Unknown(Why::Late) => Err(Late),
            Known::AsOf(..) | Known::Unknown(_) => Ok(None),
        }
    }
}

/// What the agents in a terminal started and did not wait for.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RunsStill {
    /// Each by the name of its program, or of the script that program runs. Never empty.
    Commands(Vec<String>),
    Nothing,
    NotKnown,
}

impl Running {
    /// The program of each command an agent under `program` started that still runs. The one place that says
    /// what counts as one: the file watcher of Git does not, whoever started it.
    fn commands_in<'a>(
        &'a self,
        table: &'a ProcessTable,
        program: ProcessKey,
    ) -> impl Iterator<Item = &'a ProcessFacts> {
        table.programs_of_commands(program, |one| {
            self.machine.is_git_watcher(one, is_git_watcher)
        })
    }

    /// What was started by an agent under `program`, which is the shell of its terminal. A new look at
    /// the processes for at most `limit`, on the thread of the caller.
    pub fn commands_under(&self, program: ProcessKey, limit: Duration) -> RunsStill {
        let Known::Yes(table) = tauri::async_runtime::block_on(self.machine.processes_anew(limit))
        else {
            return RunsStill::NotKnown;
        };
        if !table.listing.has(program) {
            return RunsStill::NotKnown;
        }
        let name_of = |program: &ProcessFacts| {
            let script = self.machine.script_of(program);
            let name = script.as_deref().and_then(shown);
            name.or_else(|| shown(&program.name))
                .unwrap_or_else(|| program.pid.to_string())
        };
        let names: Vec<_> = self.commands_in(&table, program).map(name_of).collect();
        if names.is_empty() {
            RunsStill::Nothing
        } else {
            RunsStill::Commands(names)
        }
    }
}

const NAME_AT_MOST: usize = 60;

fn shown(name: &str) -> Option<String> {
    PlainText::line(name, NAME_AT_MOST).map(|name| name.text().to_owned())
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
    use machine_calls::processes::{ProcessRecord, Unlisted};
    use machine_calls::scripted::{Scripted, ScriptedProcesses, ScriptedUse};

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

    struct NoAgents;

    impl AtlasAgents for NoAgents {
        fn hosted_agents(&self) -> Vec<HostedAgent> {
            Vec::new()
        }

        fn ended_lately(&self) -> Vec<ProcessKey> {
            Vec::new()
        }

        fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
            Vec::new()
        }
    }

    struct HostsTheAgent;

    impl AtlasAgents for HostsTheAgent {
        fn hosted_agents(&self) -> Vec<HostedAgent> {
            vec![HostedAgent {
                key: ProcessKey::fixture(71),
                runtime_id: "claude".into(),
                folder: "/work".into(),
            }]
        }

        fn ended_lately(&self) -> Vec<ProcessKey> {
            Vec::new()
        }

        fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
            Vec::new()
        }
    }

    fn left_under(shell: u32, computer: ScriptedProcesses) -> RunsStill {
        let runtime = tauri::async_runtime::handle();
        let running = Running {
            agents: Arc::new(NoAgents),
            machine: MachineFacts::of(runtime.inner(), computer, script_name),
            data_folder: None,
            indexes: PageIndexes::default(),
        };
        running.commands_under(ProcessKey::fixture(shell), LIMIT)
    }

    #[test]
    fn what_an_agent_of_a_terminal_left_running_is_named_by_its_program() {
        let tree = || {
            vec![
                process(70, 1, "zsh"),
                process(71, 70, "claude"),
                process(72, 71, "a-tool-server"),
            ]
        };
        let quiet = ScriptedProcesses::running(PERSON, tree());
        assert_eq!(left_under(70, quiet), RunsStill::Nothing);
        let with_commands = [
            process(73, 71, "zsh"),
            process(74, 73, "sh"),
            process(75, 74, "cargo"),
            process(76, 75, "rustc"),
            process(77, 71, "bash"),
            process(78, 71, "node"),
        ];
        let busy =
            ScriptedProcesses::running(PERSON, tree().into_iter().chain(with_commands).collect());
        for leader in [73, 77, 78] {
            busy.starts_a_session(leader);
        }
        let server = ["node", "/work/node_modules/.bin/vite", "--token=secret"];
        busy.uses(
            78,
            ScriptedUse {
                arguments: server.map(str::to_owned).to_vec(),
                ..ScriptedUse::default()
            },
        );
        assert_eq!(left_under(99, busy.clone()), RunsStill::NotKnown);
        let RunsStill::Commands(mut names) = left_under(70, busy) else {
            panic!("three run");
        };
        names.sort();
        assert_eq!(names, ["bash", "cargo", "vite"]);
        let refusing = ScriptedProcesses::unlisted(Unlisted::Refused);
        assert_eq!(left_under(70, refusing), RunsStill::NotKnown);
    }

    /// As Claude Code keeps it for as long as its session lives.
    const WATCHER: &str = "git -c protocol.ext.allow=never -c core.alternateRefsCommand=true \
         --literal-pathspecs fsmonitor--daemon run";

    fn with_the_watcher_and(beside: &[(Scripted, &str)]) -> ScriptedProcesses {
        let tree = [
            process(70, 1, "zsh"),
            process(71, 70, "claude"),
            process(72, 71, "a-tool-server"),
            process(73, 71, "sh"),
            process(74, 73, "git"),
            process(75, 73, "sh"),
            process(76, 74, "git"),
        ];
        let beside_it = beside.iter().map(|(one, _)| one.clone());
        let all = tree.into_iter().chain(beside_it).collect();
        let computer = ScriptedProcesses::running(PERSON, all);
        let own = beside
            .iter()
            .map(|(one, words)| (one.record.key.pid(), *words));
        for (pid, words) in own.chain([(74, WATCHER), (76, WATCHER)]) {
            let arguments = words.split_whitespace().map(str::to_owned).collect();
            computer.uses(
                pid,
                ScriptedUse {
                    arguments,
                    ..ScriptedUse::default()
                },
            );
        }
        computer.starts_a_session(73);
        computer
    }

    /// What both looks say of the agent 71 in the terminal of the shell 70.
    fn both_looks(computer: ScriptedProcesses) -> (RunsStill, Option<bool>) {
        let runtime = tauri::async_runtime::handle();
        let running = Running {
            agents: Arc::new(HostsTheAgent),
            machine: MachineFacts::of(runtime.inner(), computer, script_name),
            data_folder: None,
            indexes: PageIndexes::default(),
        };
        let budget = Budget::of(LIMIT);
        let Ok(left) = running.left_running(71, &budget) else {
            panic!("it is told in time");
        };
        (running.commands_under(ProcessKey::fixture(70), LIMIT), left)
    }

    #[test]
    fn the_file_watcher_of_git_is_nobodys_command() {
        let alone = with_the_watcher_and(&[]);
        assert_eq!(both_looks(alone.clone()), (RunsStill::Nothing, Some(false)));
        assert!(
            alone
                .reads()
                .arguments
                .iter()
                .all(|pid| [74, 76].contains(pid)),
            "only Git's words are read"
        );
        let named = |name: &str| (RunsStill::Commands(vec![name.into()]), Some(true));
        for (beside, name) in [
            ((process(77, 73, "vite"), "vite"), "vite"),
            ((process(77, 75, "vite"), "vite"), "vite"),
            (
                (process(77, 73, "git"), "git fetch fsmonitor--daemon"),
                "git",
            ),
            (
                (process(77, 73, "git"), "git -c fsmonitor--daemon fetch"),
                "git",
            ),
        ] {
            assert_eq!(both_looks(with_the_watcher_and(&[beside])), named(name));
        }
        // Nobody can tell what one runs whose words the system does not hand over.
        let untold = with_the_watcher_and(&[(process(77, 73, "git"), "")]);
        assert_eq!(both_looks(untold), named("git"));
        let of_its_own = with_the_watcher_and(&[
            (process(77, 71, "git"), WATCHER),
            (process(78, 71, "zsh"), "zsh"),
            (process(79, 78, "git"), "git status"),
        ]);
        of_its_own.starts_a_session(77);
        assert_eq!(
            both_looks(of_its_own.clone()),
            (RunsStill::Nothing, Some(false))
        );
        of_its_own.starts_a_session(78);
        assert_eq!(both_looks(of_its_own), named("git"));
    }

    /// A page asks as it is about to end the terminal, and the list that all share may be a second old.
    #[test]
    fn a_command_that_began_since_the_last_listing_is_named() {
        let computer = ScriptedProcesses::running(
            PERSON,
            vec![process(70, 1, "zsh"), process(71, 70, "claude")],
        );
        let runtime = tauri::async_runtime::handle();
        let machine = MachineFacts::of(runtime.inner(), computer.clone(), script_name);
        let running = Running {
            agents: Arc::new(NoAgents),
            machine,
            data_folder: None,
            indexes: PageIndexes::default(),
        };
        let shell = ProcessKey::fixture(70);
        assert_eq!(running.commands_under(shell, LIMIT), RunsStill::Nothing);
        for (shell, program, name) in [(73, 74, "vite"), (75, 76, "cargo")] {
            computer.start(process(shell, 71, "zsh"));
            computer.starts_a_session(shell);
            computer.start(process(program, shell, name));
        }
        let RunsStill::Commands(mut names) = running.commands_under(shell, LIMIT) else {
            panic!("two run");
        };
        names.sort();
        assert_eq!(names, ["cargo", "vite"]);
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
