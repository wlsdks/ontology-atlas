#[cfg(not(windows))]
use std::path::Path;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager, Runtime};

#[cfg(not(windows))]
use act_door::{Turn, Turns};
use atlas_contract::{Budget, Late};
use machine_calls::process_key::ProcessKey;
pub use machine_facts::{HeldLoad, LoadReader};
use machine_facts::{Known, MachineFacts, ProcessFacts, ProcessTable};
use started_work::{Place, RunningThere, StartedWork};

use git_calls::kept_indexes::PageIndexes;

use crate::agent_processes::agents_told;
use crate::agent_roll::Agents;
use crate::git_watcher::is_git_watcher;
use crate::plain_text::PlainText;
use crate::script_name::script_name;

/// The folder and id of each task Atlas started whose terminal it holds open now.
pub type OpenTaskFolders = Arc<dyn Fn() -> Vec<(PathBuf, String)> + Send + Sync>;

/// Each program in a terminal Atlas opened in a project's own folder, by its number, with that terminal's id.
pub type InProjectTerminals = Arc<dyn Fn() -> Vec<(u32, String)> + Send + Sync>;

/// The folder of each task Atlas lists, at work or not; `None` where its list could not be read.
pub type TaskFolders = Arc<dyn Fn() -> Option<Vec<PathBuf>> + Send + Sync>;

/// What the app hands over before the first ask, as managed state.
pub struct NeedsOfRunning {
    pub open_task_folders: OpenTaskFolders,
    pub in_project_terminals: InProjectTerminals,
    pub task_folders: TaskFolders,
    /// For what an offer has to change before it can show anything: only Cleanup's fetch.
    #[cfg(not(windows))]
    pub turns_of_an_offer: Turns,
    #[cfg(not(windows))]
    pub holds_files: HoldsFiles,
}

/// How files that Git ignores in a worktree stay in Git while its folder is gone.
#[cfg(not(windows))]
#[derive(Clone, Copy)]
pub struct HoldsFiles {
    /// `None` where they could not be held and proved.
    pub hold: fn(&Turn, &Path, &[String]) -> Option<FilesHeld>,
    /// Whether all are in the folder again. They are held still.
    pub give_back: fn(&Turn, &Path, &HeldAt, IntoFolder) -> bool,
    pub let_go: fn(&Turn, &Path, &HeldAt),
}

/// The name in Git that points at `commit`, which has the files.
#[cfg(not(windows))]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldAt {
    pub name: String,
    pub commit: String,
}

#[cfg(not(windows))]
pub struct FilesHeld {
    pub at: HeldAt,
    /// Whether the folder holds this and nothing else, asked right before it goes.
    pub is_all_of: Box<dyn Fn(&Path) -> bool>,
}

#[cfg(not(windows))]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum IntoFolder {
    /// It stood there, and what is in it is somebody's.
    Standing,
    /// This press made it.
    New,
}

/// For [`OpenTaskFolders`].
pub fn folders_of_open_tasks(started: &StartedWork) -> Vec<(PathBuf, String)> {
    // A system without terminals lists no task.
    let tasks = started.list().unwrap_or_default();
    folders_of_open(tasks.into_iter().map(|task| TaskHeld {
        terminals_run: task.terminals.iter().map(|one| one.is_running).collect(),
        folder: task.folder,
        id: task.id.to_string(),
    }))
}

/// For [`InProjectTerminals`].
pub fn programs_in_project_terminals(started: &StartedWork) -> Vec<(u32, String)> {
    let there = started.project_terminals().into_iter();
    let programs = there.flat_map(|RunningThere { terminal, programs }| {
        programs.into_iter().map(move |pid| (pid, terminal.clone()))
    });
    programs.collect()
}

/// For [`TaskFolders`].
pub fn folders_of_tasks(started: &StartedWork) -> Option<Vec<PathBuf>> {
    let Ok(tasks) = started.list() else {
        // A system without terminals lists no task.
        return Some(Vec::new());
    };
    let stand = tasks.into_iter().map(|task| (task.folder, task.place));
    folders_to_keep(stand, !started.lost().ok()?.is_empty())
}

/// A folder that Git moved is kept where it stands now too. A lost line may be of any folder, and so may a
/// task whose folder and branch both have other names by now.
fn folders_to_keep(
    tasks: impl IntoIterator<Item = (PathBuf, Option<Place>)>,
    is_a_line_lost: bool,
) -> Option<Vec<PathBuf>> {
    let places = |(folder, place)| match place {
        Some(Place::Moved { to }) => vec![folder, to],
        _ => vec![folder],
    };
    let tasks: Vec<_> = tasks.into_iter().collect();
    let is_one_unknown = tasks
        .iter()
        .any(|(_, place)| *place == Some(Place::Unknown));
    (!is_a_line_lost && !is_one_unknown).then(|| tasks.into_iter().flat_map(places).collect())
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
    open_task_folders: OpenTaskFolders,
    in_project_terminals: InProjectTerminals,
    machine: MachineFacts,
    pub data_folder: Option<PathBuf>,
    pub indexes: PageIndexes,
}

impl Running {
    pub fn of<R: Runtime>(app: &AppHandle<R>) -> Self {
        let needs = app.state::<NeedsOfRunning>();
        Self {
            open_task_folders: Arc::clone(&needs.open_task_folders),
            in_project_terminals: Arc::clone(&needs.in_project_terminals),
            machine: machine_of(app),
            data_folder: app.path().app_data_dir().ok(),
            indexes: PageIndexes::of(app),
        }
    }

    pub fn open_task_folders(&self) -> Vec<(PathBuf, String)> {
        (self.open_task_folders)()
    }

    pub fn in_project_terminals(&self) -> Vec<(u32, String)> {
        (self.in_project_terminals)()
    }

    /// What this computer spends; `None` while load is not switched on. The caller's thread waits, so
    /// it is a blocking one.
    pub fn load(&self, budget: &Budget) -> Result<Option<Known<HeldLoad>>, Late> {
        Ok(tauri::async_runtime::block_on(
            self.machine.load(LoadReader::Work, budget.left()?),
        ))
    }

    /// The same for the menu bar's panel, which reads only while it stands open. `anew`: by a reading
    /// that began after this ask.
    pub async fn load_for_panel(&self, anew: bool, limit: Duration) -> Option<Known<HeldLoad>> {
        if anew {
            self.machine
                .load_anew(LoadReader::MenuBarPanel, limit)
                .await
        } else {
            self.machine.load(LoadReader::MenuBarPanel, limit).await
        }
    }

    /// The agent programs of this computer, at work and gone. The caller's thread waits, so it is a
    /// blocking one.
    pub fn agents(&self, budget: &Budget) -> Result<Known<Agents>, Late> {
        let table = tauri::async_runtime::block_on(self.machine.processes(budget.left()?));
        Ok(agents_told(table))
    }

    /// The same by a listing that began after this ask, for whoever acts on it.
    pub fn agents_anew(&self, budget: &Budget) -> Result<Known<Agents>, Late> {
        let table = tauri::async_runtime::block_on(self.machine.processes_anew(budget.left()?));
        Ok(agents_told(table))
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
pub async fn switch_load<R: Runtime>(app: &AppHandle<R>, reader: LoadReader, on: bool) {
    machine_of(app).switch_load(reader, on).await;
}

#[cfg(test)]
mod tests {
    use machine_calls::processes::{ProcessRecord, Unlisted};
    use machine_calls::scripted::{Scripted, ScriptedProcesses, ScriptedUse};

    use super::*;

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

    fn left_under(shell: u32, computer: ScriptedProcesses) -> RunsStill {
        let runtime = tauri::async_runtime::handle();
        let running = Running {
            open_task_folders: Arc::new(Vec::new),
            in_project_terminals: Arc::new(Vec::new),
            machine: MachineFacts::of(runtime.inner(), computer, script_name),
            data_folder: None,
            indexes: PageIndexes::default(),
        };
        running.commands_under(ProcessKey::fixture(shell), LIMIT)
    }

    #[test]
    fn a_task_is_kept_where_it_was_made_and_where_git_moved_it() {
        let made = |name: &str| PathBuf::from(format!("/worktrees/{name}"));
        let tasks = || {
            let to = made("renamed");
            [
                (made("one"), Some(Place::There)),
                (made("two"), Some(Place::Moved { to })),
                (made("three"), None),
            ]
        };
        let kept = ["one", "two", "renamed", "three"].map(made).to_vec();
        assert_eq!(folders_to_keep(tasks(), false), Some(kept));
        assert_eq!(
            folders_to_keep(tasks(), true),
            None,
            "it may be of any folder"
        );
        let elsewhere = (made("four"), Some(Place::Unknown));
        assert_eq!(folders_to_keep([elsewhere], false), None);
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

    /// What runs under the agent 71 in the terminal of the shell 70.
    fn what_runs(computer: ScriptedProcesses) -> RunsStill {
        let runtime = tauri::async_runtime::handle();
        let running = Running {
            open_task_folders: Arc::new(Vec::new),
            in_project_terminals: Arc::new(Vec::new),
            machine: MachineFacts::of(runtime.inner(), computer, script_name),
            data_folder: None,
            indexes: PageIndexes::default(),
        };
        running.commands_under(ProcessKey::fixture(70), LIMIT)
    }

    #[test]
    fn the_file_watcher_of_git_is_nobodys_command() {
        let alone = with_the_watcher_and(&[]);
        assert_eq!(what_runs(alone.clone()), RunsStill::Nothing);
        assert!(
            alone
                .reads()
                .arguments
                .iter()
                .all(|pid| [74, 76].contains(pid)),
            "only Git's words are read"
        );
        let named = |name: &str| RunsStill::Commands(vec![name.into()]);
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
            assert_eq!(what_runs(with_the_watcher_and(&[beside])), named(name));
        }
        // Nobody can tell what one runs whose words the system does not hand over.
        let untold = with_the_watcher_and(&[(process(77, 73, "git"), "")]);
        assert_eq!(what_runs(untold), named("git"));
        let of_its_own = with_the_watcher_and(&[
            (process(77, 71, "git"), WATCHER),
            (process(78, 71, "zsh"), "zsh"),
            (process(79, 78, "git"), "git status"),
        ]);
        of_its_own.starts_a_session(77);
        assert_eq!(what_runs(of_its_own.clone()), RunsStill::Nothing);
        of_its_own.starts_a_session(78);
        assert_eq!(what_runs(of_its_own), named("git"));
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
            open_task_folders: Arc::new(Vec::new),
            in_project_terminals: Arc::new(Vec::new),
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
}
