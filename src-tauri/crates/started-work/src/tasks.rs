use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use confined_files::{epoch_milliseconds, is_same_folder};
use terminal_host::{Size, Terminals};
use uuid::Uuid;

use crate::answers::{
    Left, LeftOut, Phase, Preview, Refusal, SetUp, StartAnswer, StartedTask, TaskTerminal,
    TerminalKind, UnopenedAgent,
};
use crate::branch_name::{proposed, typed};
use crate::git::{FindBase, Git, listed_folders};
use crate::making::{MOST_TIME, Made, make};
use crate::project::{Project, granted_top, left_out};
use crate::terminals::{self, Conversation};

/// The most a first message holds, in characters.
const LONGEST_MESSAGE: usize = 100_000;
const LONGEST_TITLE: usize = 200;
/// How long what Git said of a project answers a person who goes on typing.
const PROJECT_KEPT: Duration = Duration::from_secs(5);
/// How long an end of the app waits for a start to clear what it made.
const STOP_WAIT: Duration = Duration::from_secs(6);

/// What the app knows and this crate asks.
#[derive(Clone, Copy)]
pub struct Settings {
    /// Whether the person gave Atlas this folder.
    pub is_granted: fn(&Path) -> bool,
    /// What the app's Git starts from.
    pub environment: fn() -> Vec<(OsString, OsString)>,
    /// The branch Monitor compares with, out of Git reads of one repository.
    pub base_line: FindBase,
    /// Which of these sessions are known to have begun their conversation, out of what the app has
    /// read anyway. One it does not name may have begun as well.
    pub have_begun: fn(&[Uuid]) -> Vec<Uuid>,
}

/// What a person typed and pressed Start on.
#[derive(Debug, Clone)]
pub struct Ask {
    pub repository: PathBuf,
    pub message: String,
    /// The branch exactly as it was shown or typed; a taken one is refused. `None` takes the
    /// proposed name, or the next free one like it.
    pub branch: Option<String>,
    pub size: Size,
}

/// The tasks of this run of Atlas. A clone is the same tasks.
#[derive(Clone)]
pub struct StartedWork {
    settings: Settings,
    host: Terminals,
    most_time: Duration,
    held: Arc<Shared>,
}

#[derive(Default)]
struct Shared {
    held: Mutex<Held>,
    a_start_ended: Condvar,
}

#[derive(Default)]
struct Held {
    tasks: Vec<Task>,
    /// The project a person types a sentence for, as it was read a moment ago.
    read: Option<RecentRead>,
    is_over: bool,
}

struct RecentRead {
    asked: PathBuf,
    at: Instant,
    project: Arc<(Project, LeftOut)>,
}

struct Task {
    id: Uuid,
    repository: PathBuf,
    /// Tells one project from another, whichever worktree was asked in.
    shared: PathBuf,
    title: String,
    /// Held until its conversation is known to have begun.
    message: Option<String>,
    branch: String,
    folder: PathBuf,
    commit: String,
    started_at: i64,
    phase: Phase,
    set_up: Option<SetUp>,
    terminals: Vec<String>,
    /// An agent is being opened, so a second press opens none.
    is_opening: bool,
}

impl StartedWork {
    pub fn new(settings: Settings, host: Terminals) -> Self {
        Self {
            settings,
            host,
            most_time: MOST_TIME,
            held: Arc::default(),
        }
    }

    /// For a test that waits for the limit.
    #[cfg(test)]
    pub(crate) fn with_most_time(mut self, most_time: Duration) -> Self {
        self.most_time = most_time;
        self
    }

    fn held(&self) -> MutexGuard<'_, Held> {
        self.held
            .held
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    /// What Start would do with this text. It writes nothing, and asks Git once in a few seconds.
    pub fn preview(&self, repository: &Path, message: &str, branch: Option<&str>) -> Preview {
        if terminals::all(&self.host).is_none() {
            return Preview::Refused {
                why: Refusal::NotSupportedHere,
            };
        }
        let read = match self.recent_project(repository) {
            Ok(read) => read,
            Err(why) => return Preview::Refused { why },
        };
        let (project, left_out) = &*read;
        let reserved = self.held().branches_being_made(&project.shared);
        let named = chosen_branch(project, &reserved, message, branch);
        let shown = match (&named, branch) {
            (Ok(name), _) => name.clone(),
            (Err(_), Some(typed)) => typed.to_string(),
            (Err(_), None) => project.free_name(&proposed(message), &reserved),
        };
        Preview::Would {
            folder: project.folder_of(&shown),
            branch: shown,
            from: project.from.clone(),
            left_out: *left_out,
            problem: checked_message(message).err().or_else(|| named.err()),
        }
    }

    fn recent_project(&self, repository: &Path) -> Result<Arc<(Project, LeftOut)>, Refusal> {
        if let Some(read) = &self.held().read
            && read.asked == repository
            && read.at.elapsed() < PROJECT_KEPT
            && (self.settings.is_granted)(repository)
        {
            return Ok(Arc::clone(&read.project));
        }
        let project = Project::read(repository, &self.settings)?;
        let left_out = left_out(&project.top, &self.settings);
        let project = Arc::new((project, left_out));
        self.held().read = Some(RecentRead {
            asked: repository.to_path_buf(),
            at: Instant::now(),
            project: Arc::clone(&project),
        });
        Ok(project)
    }

    /// Makes the folder and the branch, runs the repository's own set-up and starts Claude Code
    /// there with the message. It takes as long as they do; meanwhile the list holds a row.
    pub fn start(&self, ask: &Ask) -> StartAnswer {
        let begun = self.begin(ask);
        let (project, making) = match begun {
            Ok(begun) => begun,
            Err(why) => return StartAnswer::Refused { why },
        };
        let made = make(
            &project,
            &making.branch,
            self.most_time,
            (self.settings.environment)(),
            &|| self.held().is_over,
        );
        let (folder, set_up) = match made {
            Made::Ready { folder, set_up } => (folder, set_up),
            Made::NotMade {
                said,
                timed_out,
                left,
            } => {
                making.fail(&left);
                return StartAnswer::Failed {
                    said,
                    timed_out,
                    left,
                };
            }
        };
        let id = making.id;
        making.succeed(folder, set_up);
        if self.held().is_over {
            return StartAnswer::Refused {
                why: Refusal::Quitting,
            };
        }
        let opened = self.open_agent(id, ask.size, &Conversation::First);
        let Some(task) = self.row(id) else {
            return StartAnswer::Refused {
                why: Refusal::Quitting,
            };
        };
        match opened {
            Ok(_) => StartAnswer::Started { task },
            Err(why) => StartAnswer::WithoutAgent { task, why },
        }
    }

    /// Everything that can be refused before anything is made, and the row that reserves the name.
    fn begin(&self, ask: &Ask) -> Result<(Project, Making<'_>), Refusal> {
        let running = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        checked_message(&ask.message)?;
        if terminals::is_full(&running) {
            return Err(Refusal::TooManyTerminals {
                most: terminal_host::MOST_TERMINALS,
            });
        }
        let project = Project::read(&ask.repository, &self.settings)?;
        // A program is started with no NUL in what it is given, and a person sees none.
        let message = ask.message.replace('\0', "");
        let mut held = self.held();
        if held.is_over {
            return Err(Refusal::Quitting);
        }
        let is_this_ask = |task: &&Task| {
            task.phase == Phase::Making
                && task.shared == project.shared
                && task.message.as_deref() == Some(&message)
        };
        if held.tasks.iter().any(|task| is_this_ask(&task)) {
            return Err(Refusal::AlreadyStarting);
        }
        let reserved = held.branches_being_made(&project.shared);
        let branch = chosen_branch(&project, &reserved, &message, ask.branch.as_deref())?;
        let id = Uuid::new_v4();
        held.tasks.push(Task {
            id,
            repository: project.top.clone(),
            shared: project.shared.clone(),
            title: title_of(&message),
            message: Some(message),
            folder: project.folder_of(&branch),
            branch: branch.clone(),
            commit: project.from.commit.clone(),
            started_at: epoch_milliseconds(SystemTime::now()),
            phase: Phase::Making,
            set_up: None,
            terminals: Vec::new(),
            is_opening: false,
        });
        held.read = None;
        drop(held);
        let making = Making {
            work: self,
            id,
            branch,
        };
        Ok((project, making))
    }

    /// Claude Code again, in a new terminal of the task: its conversation where one began, else a
    /// first one with the message. Returns the terminal's id.
    pub fn continue_task(&self, id: Uuid, size: Size) -> Result<String, Refusal> {
        self.forget_sent_messages();
        self.check_folder(id)?;
        self.claim_agent(id)?;
        Ok(self.open_agent(id, size, &Conversation::Continue)?)
    }

    /// The person's own shell in the task's folder.
    pub fn open_terminal(&self, id: Uuid, size: Size) -> Result<String, Refusal> {
        let folder = self.check_folder(id)?;
        let terminal = terminals::open_shell(&self.host, &folder, size)?;
        self.held().own(id, &terminal);
        Ok(terminal)
    }

    /// The place of the task's one agent, for the caller to fill: a second press finds it taken.
    fn claim_agent(&self, id: Uuid) -> Result<(), Refusal> {
        let mut held = self.held();
        // Listed under the lock: a terminal opened since would be missing from an older list.
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        if task.is_opening {
            return Err(Refusal::Busy);
        }
        if !task.row(&terminals).can_continue {
            return Err(Refusal::AgentRuns);
        }
        task.is_opening = true;
        Ok(())
    }

    fn open_agent(
        &self,
        id: Uuid,
        size: Size,
        conversation: &Conversation,
    ) -> Result<String, UnopenedAgent> {
        let (folder, message) = {
            let mut held = self.held();
            let Some(task) = held.find(id) else {
                return Err(UnopenedAgent::NoTerminal {
                    reason: String::new(),
                });
            };
            let message = task.message.clone().unwrap_or_default();
            (task.folder.clone(), message)
        };
        let opened = terminals::open_agent(&self.host, &folder, size, id, message, conversation);
        let mut held = self.held();
        if let Ok(terminal) = &opened {
            held.own(id, terminal);
        }
        if let Some(task) = held.find(id) {
            task.is_opening = false;
        }
        opened
    }

    /// The folder of a task that can go on: still granted, still a worktree Git lists.
    fn check_folder(&self, id: Uuid) -> Result<PathBuf, Refusal> {
        let (repository, folder) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            match task.phase {
                Phase::Ready => (task.repository.clone(), task.folder.clone()),
                Phase::Making => return Err(Refusal::Busy),
                Phase::Failed { .. } => return Err(Refusal::FolderGone),
            }
        };
        let top = granted_top(&repository, &self.settings)?;
        let git = Git::at(&top, (self.settings.environment)());
        let listed = listed_folders(&git).ok_or(Refusal::NoRepository)?;
        let is_there = listed.iter().any(|one| is_same_folder(&one.path, &folder));
        is_there.then_some(folder).ok_or(Refusal::FolderGone)
    }

    /// Ends the task's terminals and what runs in them; the folder and the branch stay. Returns how
    /// many programs still run, `None` when the system did not say.
    pub fn end(&self, id: Uuid) -> Result<Option<usize>, Refusal> {
        let terminals = {
            let mut held = self.held();
            held.find(id).ok_or(Refusal::Unknown)?.terminals.clone()
        };
        let still_run = terminals.iter().map(|terminal| {
            // A terminal the host forgot has ended.
            self.host.end(terminal).unwrap_or(Some(0))
        });
        Ok(still_run
            .collect::<Vec<_>>()
            .into_iter()
            .sum::<Option<usize>>())
    }

    /// Forgets the task and its message. The folder and the branch stay.
    pub fn take_off(&self, id: Uuid) -> Result<(), Refusal> {
        let row = self.row(id).ok_or(Refusal::Unknown)?;
        if row.phase == Phase::Making {
            return Err(Refusal::Busy);
        }
        if row.terminals.iter().any(|terminal| terminal.is_running) {
            return Err(Refusal::TerminalsRun);
        }
        self.held().tasks.retain(|task| task.id != id);
        Ok(())
    }

    /// The tasks of this run, the first started first. `Err` where Atlas runs no terminals.
    pub fn list(&self) -> Result<Vec<StartedTask>, Refusal> {
        self.forget_sent_messages();
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let held = self.held();
        Ok(held.tasks.iter().map(|task| task.row(&terminals)).collect())
    }

    fn row(&self, id: Uuid) -> Option<StartedTask> {
        let terminals = terminals::all(&self.host)?;
        Some(self.held().find(id)?.row(&terminals))
    }

    /// A conversation that is known to have begun got its message, which is never sent again.
    fn forget_sent_messages(&self) {
        let is_waiting = |task: &&Task| task.phase == Phase::Ready && task.message.is_some();
        let waiting: Vec<Uuid> = {
            let held = self.held();
            held.tasks
                .iter()
                .filter(is_waiting)
                .map(|task| task.id)
                .collect()
        };
        if waiting.is_empty() {
            return;
        }
        let begun = (self.settings.have_begun)(&waiting);
        for task in &mut self.held().tasks {
            if begun.contains(&task.id) {
                task.message = None;
            }
        }
    }

    /// The app ends: no start begins, and one that is being made is stopped, which clears what it
    /// made. A folder whose set-up was running stays, since Git lists it.
    pub fn stop(&self) {
        let mut held = self.held();
        held.is_over = true;
        let is_making = |held: &mut Held| held.tasks.iter().any(|task| task.phase == Phase::Making);
        drop(
            self.held
                .a_start_ended
                .wait_timeout_while(held, STOP_WAIT, is_making),
        );
    }
}

/// Which branch Start makes: the person's own name as it is, or a free one like the proposed.
fn chosen_branch(
    project: &Project,
    reserved: &[String],
    message: &str,
    own: Option<&str>,
) -> Result<String, Refusal> {
    let Some(own) = own else {
        return Ok(project.free_name(&proposed(message), reserved));
    };
    let name = typed(own).ok_or(Refusal::NameInvalid)?;
    if project.is_taken(&name, reserved) {
        return Err(Refusal::NameTaken {
            free: project.free_name(&name, reserved),
        });
    }
    Ok(name)
}

fn checked_message(message: &str) -> Result<(), Refusal> {
    let count = message.chars().count();
    if count > LONGEST_MESSAGE {
        return Err(Refusal::TooLong {
            most: LONGEST_MESSAGE,
            count,
        });
    }
    Ok(())
}

fn title_of(message: &str) -> String {
    let line = message.lines().map(str::trim).find(|line| !line.is_empty());
    line.unwrap_or_default()
        .chars()
        .take(LONGEST_TITLE)
        .collect()
}

/// A row while its folder is made. One that is dropped without an end takes its row away, so a
/// start that broke off keeps no name reserved.
struct Making<'a> {
    work: &'a StartedWork,
    id: Uuid,
    branch: String,
}

impl Making<'_> {
    fn succeed(self, folder: PathBuf, set_up: Option<SetUp>) {
        if let Some(task) = self.work.held().find(self.id) {
            task.phase = Phase::Ready;
            task.folder = folder;
            task.set_up = set_up;
            // Its first agent comes next.
            task.is_opening = true;
        }
    }

    /// The row stays where it names something that is still there.
    fn fail(self, left: &Left) {
        if let Some(task) = self
            .work
            .held()
            .find(self.id)
            .filter(|_| !left.is_nothing())
        {
            task.phase = Phase::Failed { left: left.clone() };
            task.message = None;
        }
    }
}

impl Drop for Making<'_> {
    fn drop(&mut self) {
        let mut held = self.work.held();
        held.tasks
            .retain(|task| task.id != self.id || task.phase != Phase::Making);
        held.read = None;
        drop(held);
        self.work.held.a_start_ended.notify_all();
    }
}

impl Held {
    fn find(&mut self, id: Uuid) -> Option<&mut Task> {
        self.tasks.iter_mut().find(|task| task.id == id)
    }

    fn own(&mut self, id: Uuid, terminal: &str) {
        if let Some(task) = self.find(id) {
            task.terminals.push(terminal.to_string());
        }
    }

    fn branches_being_made(&self, shared: &Path) -> Vec<String> {
        let making = self
            .tasks
            .iter()
            .filter(|task| task.phase == Phase::Making && task.shared == shared);
        making.map(|task| task.branch.clone()).collect()
    }
}

impl Task {
    fn row(&self, all: &[TaskTerminal]) -> StartedTask {
        let own = |id: &String| {
            let terminal = all.iter().find(|terminal| terminal.id == *id)?;
            let is_closed = terminal.kind == TerminalKind::Shell && !terminal.is_running;
            (!is_closed).then(|| terminal.clone())
        };
        let terminals: Vec<TaskTerminal> = self.terminals.iter().filter_map(own).collect();
        StartedTask {
            id: self.id,
            repository: self.repository.clone(),
            title: self.title.clone(),
            branch: self.branch.clone(),
            folder: self.folder.clone(),
            commit: self.commit.clone(),
            started_at: self.started_at,
            phase: self.phase.clone(),
            set_up: self.set_up.clone(),
            can_continue: self.phase == Phase::Ready
                && !self.is_opening
                && !terminals.iter().any(terminals::holds_agent),
            holds_message: self.message.is_some(),
            terminals,
        }
    }
}

#[cfg(test)]
#[cfg(target_os = "macos")]
mod tests;

#[cfg(test)]
#[cfg(not(target_os = "macos"))]
mod elsewhere_tests {
    use super::*;

    #[test]
    fn another_system_says_so_before_it_makes_anything() {
        let settings = Settings {
            is_granted: |_| panic!("nothing is asked"),
            environment: Vec::new,
            base_line: |_| None,
            have_begun: |_| Vec::new(),
        };
        let work = StartedWork::new(settings, Terminals::default());
        let why = Refusal::NotSupportedHere;
        let ask = Ask {
            repository: PathBuf::from("/"),
            message: "work".into(),
            branch: None,
            size: Size { cols: 80, rows: 24 },
        };
        assert_eq!(work.list(), Err(why.clone()));
        let refused = Preview::Refused { why: why.clone() };
        assert_eq!(work.preview(Path::new("/"), "work", None), refused);
        assert_eq!(work.start(&ask), StartAnswer::Refused { why });
    }
}
