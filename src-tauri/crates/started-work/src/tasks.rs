use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use act_door::Turns;
use atlas_contract::{DoorCode, FailureCode};
use confined_files::epoch_milliseconds;
use terminal_host::{Size, Terminals};
use uuid::Uuid;

use crate::answers::{
    ConversationState, EndAnswer, Left, LeftOut, Phase, Preview, Refusal, SetUp, SetUpEnd,
    StartAnswer, StartedTask, TaskTerminal, TerminalKind, UnopenedAgent,
};
use crate::branch_name::{proposed, typed};
use crate::git::{FindBase, Lock};
use crate::kept_words::{given_name, what_it_was};
use crate::making::{MOST_TIME, Made, claims, make};
use crate::project::{Checkout, Project, is_something_at, left_out};
use crate::terminals::{self, Conversation};

mod folders;
mod kept;

pub use folders::{Standing, TaskFolder, TaskFolders};

/// The most a first message holds, in characters.
const LONGEST_MESSAGE: usize = 100_000;
const LONGEST_TITLE: usize = 200;
/// How long what Git said of a project answers a person who goes on typing.
const PROJECT_KEPT: Duration = Duration::from_secs(5);
/// How long an end of the app waits for a start to clear what it made.
const STOP_WAIT: Duration = Duration::from_secs(6);
/// How long End waits for a start to break off before it answers that it is stopping.
const END_WAIT: Duration = Duration::from_secs(1);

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
    /// Told once when the tasks of this run will not outlive it, and why. It names no task.
    pub is_not_kept: fn(&str),
}

/// What a person typed and pressed Start on.
#[derive(Debug, Clone)]
pub struct Ask {
    /// The box it was typed in. One box starts one task, whose id this becomes, and starts again
    /// only what failed.
    pub id: Uuid,
    pub repository: PathBuf,
    pub message: String,
    /// The branch exactly as it was shown or typed; a taken one is refused. `None` takes the
    /// proposed name, or the next free one like it.
    pub branch: Option<String>,
    pub size: Size,
}

/// The tasks of this run of Atlas, and those of earlier ones once [`StartedWork::keep_in`] says where
/// they are kept. A clone is the same tasks.
#[derive(Clone)]
pub struct StartedWork {
    settings: Settings,
    host: Terminals,
    most_time: Duration,
    held: Arc<Shared>,
    record: Arc<kept::Record>,
}

#[derive(Default)]
struct Shared {
    held: Mutex<Held>,
    a_start_ended: Condvar,
}

#[derive(Default)]
struct Held {
    tasks: Vec<Task>,
    /// The ids of tasks that were ready once, which start nothing again.
    taken_off: Vec<Uuid>,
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
    /// The id Claude Code knows its conversation by.
    session: Uuid,
    /// A second conversation, for when Claude Code neither goes on with the first nor begins it. The
    /// first is still tried before it each time: it may only have been out of reach.
    spare: Option<Uuid>,
    repository: PathBuf,
    /// The checkout Git is asked in whether the folder is still there.
    asked_through: PathBuf,
    /// Tells one project from another, whichever worktree was asked in.
    shared: PathBuf,
    title: String,
    /// What stays of the message once Atlas is closed.
    what: String,
    /// The name the person gave it.
    name: Option<String>,
    /// Held until its conversation is known to have begun.
    message: Option<String>,
    branch: String,
    folder: PathBuf,
    /// Where the branch began; `None` when Git no longer says so of a task that came back.
    commit: Option<String>,
    started_at: i64,
    phase: Phase,
    left_before: Vec<Left>,
    set_up: Option<SetUp>,
    terminals: Vec<String>,
    last_agent: Option<LastAgent>,
    begun: Begun,
    /// An agent before the last one may have sent the message.
    may_have_sent: bool,
    /// An agent is being opened, so a second press opens none.
    is_opening: bool,
    /// The person pressed End while the folder was made or the agent opened.
    is_ending: bool,
}

/// What is known of the conversation of a task, over every run of Atlas.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Begun {
    /// No agent was opened for it yet.
    NoAgent,
    /// One was, and may have ended before it wrote anything.
    Unknown,
    Known,
}

struct LastAgent {
    terminal: String,
    way: Way,
}

/// How an agent is opened.
#[derive(Clone, Copy)]
struct Way {
    conversation: Conversation,
    sends_message: bool,
}

/// Why a press on Start begins nothing.
enum NotBegun {
    Refused(Refusal),
    /// Its box started a task before.
    Started,
}

impl From<Refusal> for NotBegun {
    fn from(why: Refusal) -> Self {
        Self::Refused(why)
    }
}

impl StartedWork {
    pub fn new(settings: Settings, host: Terminals) -> Self {
        Self {
            settings,
            host,
            most_time: MOST_TIME,
            held: Arc::default(),
            record: Arc::default(),
        }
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
    /// there with the message, once nobody else in `turns` changes the repository. It takes as long as
    /// they do; meanwhile the list holds a row.
    pub fn start(&self, turns: &Turns, ask: &Ask) -> StartAnswer {
        self.bring_back();
        let begun = self.begin(ask);
        let (project, making) = match begun {
            Ok(begun) => begun,
            Err(NotBegun::Refused(why)) => return StartAnswer::Refused { why },
            Err(NotBegun::Started) => {
                return self.answer(ask.id, |task| StartAnswer::AlreadyStarted { task });
            }
        };
        let id = making.id;
        // Before Git makes anything, so that an Atlas that dies in the middle can name what it left.
        self.keep();
        let is_broken_off = || self.held().is_broken_off(id);
        let turn = turns.wait_unless(claims(&project, &making.branch), &is_broken_off);
        let made = match turn {
            Ok(Some(turn)) => make(
                turn,
                &project,
                &making.branch,
                self.most_time,
                (self.settings.environment)(),
                &is_broken_off,
            ),
            Ok(None) | Err(DoorCode::AppClosing) => Made::nothing(SetUpEnd::Stopped, Vec::new()),
            Err(DoorCode::Busy) => Made::nothing(SetUpEnd::Busy, Vec::new()),
            Err(refused) => Made::nothing(SetUpEnd::Failed, vec![refused.code().to_string()]),
        };
        let (folder, set_up) = match made {
            Made::Ready { folder, set_up } => (folder, set_up),
            Made::NotMade { ended, said, left } => {
                making.fail(Phase::Failed { ended, said, left });
                self.keep();
                return self.answer(id, |task| StartAnswer::Failed { task });
            }
        };
        making.succeed(folder, set_up);
        self.keep();
        let way = Way {
            conversation: Conversation::First,
            sends_message: true,
        };
        let opened = self.open_agent(id, ask.size, way);
        self.keep();
        if self.held().is_over {
            return StartAnswer::Refused {
                why: Refusal::Quitting,
            };
        }
        self.answer(id, |task| match opened {
            Ok(_) => StartAnswer::Started { task },
            Err(why) => StartAnswer::WithoutAgent { task, why },
        })
    }

    /// The answer about a task, unless the person took it off meanwhile.
    fn answer(&self, id: Uuid, about: impl FnOnce(StartedTask) -> StartAnswer) -> StartAnswer {
        let why = Refusal::Unknown;
        self.row(id).map_or(StartAnswer::Refused { why }, about)
    }

    /// Everything that can be refused before anything is made, and the row that reserves the name.
    fn begin(&self, ask: &Ask) -> Result<(Project, Making<'_>), NotBegun> {
        let running = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.held().check_box(ask.id)?;
        checked_message(&ask.message)?;
        if terminals::is_full(&running) {
            return Err(Refusal::TooManyTerminals {
                most: terminal_host::MOST_TERMINALS,
            }
            .into());
        }
        let project = Project::read(&ask.repository, &self.settings)?;
        // A program is started with no NUL in what it is given, and a person sees none.
        let message = ask.message.replace('\0', "");
        let mut held = self.held();
        if held.is_over {
            return Err(Refusal::Quitting.into());
        }
        // Another press in the same box may have come first while the project was read.
        held.check_box(ask.id)?;
        let is_this_ask = |task: &&Task| {
            task.phase == Phase::Making
                && task.shared == project.shared
                && task.message.as_deref() == Some(&message)
        };
        if held.tasks.iter().any(|task| is_this_ask(&task)) {
            return Err(Refusal::AlreadyStarting.into());
        }
        let reserved = held.branches_being_made(&project.shared);
        let branch = chosen_branch(&project, &reserved, &message, ask.branch.as_deref())?;
        let left_before = held.find(ask.id).map_or_else(Vec::new, Task::all_left);
        let task = Task {
            id: ask.id,
            session: Uuid::new_v4(),
            spare: None,
            repository: project.top.clone(),
            asked_through: project.lasting.clone(),
            shared: project.shared.clone(),
            title: title_of(&message),
            what: what_it_was(&message),
            name: None,
            message: Some(message),
            folder: project.folder_of(&branch),
            branch: branch.clone(),
            commit: Some(project.from.commit.clone()),
            started_at: epoch_milliseconds(SystemTime::now()),
            phase: Phase::Making,
            left_before,
            set_up: None,
            terminals: Vec::new(),
            last_agent: None,
            begun: Begun::NoAgent,
            may_have_sent: false,
            is_opening: false,
            is_ending: false,
        };
        match held.find(ask.id) {
            Some(failed) => *failed = task,
            None => held.tasks.push(task),
        }
        held.read = None;
        drop(held);
        let making = Making {
            work: self,
            id: ask.id,
            branch,
        };
        Ok((project, making))
    }

    /// Claude Code again, in a new terminal of the task: its conversation where one is found, else a
    /// new one. That gets the message only where it is known that it was never sent: the person may
    /// have changed the folder Claude Code keeps its conversations in. Returns the terminal's id.
    pub fn continue_task(&self, id: Uuid, size: Size) -> Result<String, Refusal> {
        self.forget_sent_messages();
        self.check_folder(id)?;
        let way = self.claim_agent(id)?;
        let opened = self.open_agent(id, size, way);
        self.keep();
        Ok(opened?)
    }

    /// The person's own shell in the task's folder.
    pub fn open_terminal(&self, id: Uuid, size: Size) -> Result<String, Refusal> {
        let folder = self.check_folder(id)?;
        let terminal = terminals::open_shell(&self.host, &folder, size)?;
        self.held().own(id, &terminal);
        Ok(terminal)
    }

    /// The place of the task's one agent, for the caller to fill: a second press finds it taken.
    ///
    /// A conversation cut off before Claude Code wrote anything of it can neither be resumed nor
    /// begun: Claude Code knows no such conversation and calls its id used. A broken settings file
    /// looks the same from here, so the spare never replaces the first one's id.
    fn claim_agent(&self, id: Uuid) -> Result<Way, Refusal> {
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
        task.may_have_sent = task.may_have_sent(&terminals);
        let is_stuck = task.last_among(&terminals).is_some_and(terminals::is_stuck);
        if is_stuck && task.begun != Begun::Known {
            task.spare.get_or_insert_with(Uuid::new_v4);
        }
        let conversation = match (task.begun, task.spare) {
            (Begun::NoAgent, _) => Conversation::First,
            (_, Some(spare)) => Conversation::OrSpare(spare),
            (_, None) => Conversation::Continue,
        };
        Ok(Way {
            conversation,
            sends_message: task.message.is_some() && !task.may_have_sent,
        })
    }

    fn open_agent(&self, id: Uuid, size: Size, way: Way) -> Result<String, UnopenedAgent> {
        let _opening = Opening { work: self, id };
        let (folder, session, message) = {
            let mut held = self.held();
            if held.is_broken_off(id) {
                return Err(UnopenedAgent::Ended);
            }
            let task = held.find(id).ok_or(UnopenedAgent::Ended)?;
            let message = task.message.clone().filter(|_| way.sends_message);
            (task.folder.clone(), task.session, message)
        };
        let message = message.unwrap_or_default();
        let terminal = terminals::open_agent(
            &self.host,
            &folder,
            size,
            session,
            message,
            way.conversation,
        )?;
        let mut held = self.held();
        held.own(id, &terminal);
        if let Some(task) = held.find(id) {
            let terminal = terminal.clone();
            task.last_agent = Some(LastAgent { terminal, way });
            if task.begun == Begun::NoAgent {
                task.begun = Begun::Unknown;
            }
        }
        if held.is_broken_off(id) {
            drop(held);
            let _ = self.host.end(&terminal);
            return Err(UnopenedAgent::Ended);
        }
        Ok(terminal)
    }

    /// The folder of a task that can go on: still granted, still a worktree Git lists, where it is now.
    fn check_folder(&self, id: Uuid) -> Result<PathBuf, Refusal> {
        let (asked_through, folder, branch) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            match task.phase {
                Phase::Ready => (
                    task.asked_through.clone(),
                    task.folder.clone(),
                    task.branch.clone(),
                ),
                Phase::Making => return Err(Refusal::Busy),
                Phase::Failed { .. } => return Err(Refusal::FolderGone),
            }
        };
        let checkout =
            Checkout::granted(&asked_through, &self.settings).map_err(|why| match why {
                // A disk that is not attached, not a folder the person has yet to choose.
                Refusal::NotGranted if !is_something_at(&asked_through) => Refusal::NoRepository,
                why => why,
            })?;
        let listed = checkout
            .worktree_of(&folder, &branch)
            .filter(|one| one.lock != Lock::Unfinished && is_something_at(&one.path))
            .ok_or(Refusal::FolderGone)?;
        if let Some(task) = self.held().find(id) {
            task.folder.clone_from(&listed.path);
        }
        Ok(listed.path.clone())
    }

    /// Ends the task's terminals and what runs in them; the folder and the branch stay. A start on
    /// its way breaks off: it clears what it made of an unfinished folder and opens no agent, and one
    /// that waits in `turns` leaves the line.
    pub fn end(&self, turns: &Turns, id: Uuid) -> Result<EndAnswer, Refusal> {
        let (terminals, is_stopping) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            task.is_ending = task.is_on_its_way();
            // It asks this row whether it goes on.
            drop(held);
            turns.look_again();
            let held = self.held();
            let is_on_its_way =
                |held: &mut Held| held.find(id).is_some_and(|it| it.is_on_its_way());
            let (mut held, _) = self
                .held
                .a_start_ended
                .wait_timeout_while(held, END_WAIT, is_on_its_way)
                .unwrap_or_else(PoisonError::into_inner);
            let is_stopping = is_on_its_way(&mut held);
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            (task.terminals.clone(), is_stopping)
        };
        let still_run = terminals.iter().map(|terminal| {
            // A terminal the host forgot has ended.
            self.host.end(terminal).unwrap_or(Some(0))
        });
        let still_run = still_run
            .collect::<Vec<_>>()
            .into_iter()
            .sum::<Option<usize>>();
        if is_stopping {
            return Ok(EndAnswer::Stopping);
        }
        Ok(EndAnswer::Over { still_run })
    }

    /// Forgets the task and its message. The folder and the branch stay.
    pub fn take_off(&self, id: Uuid) -> Result<(), Refusal> {
        let mut held = self.held();
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        if task.is_on_its_way() {
            return Err(Refusal::Busy);
        }
        let row = task.row(&terminals);
        if row.terminals.iter().any(|terminal| terminal.is_running) {
            return Err(Refusal::TerminalsRun);
        }
        let at = held.tasks.iter().position(|task| task.id == id);
        let at = at.ok_or(Refusal::Unknown)?;
        let task = held.tasks.remove(at);
        if row.phase == Phase::Ready {
            held.taken_off.push(id);
        }
        drop(held);
        self.save().inspect_err(|_| {
            let mut held = self.held();
            held.taken_off.retain(|one| *one != id);
            let at = at.min(held.tasks.len());
            held.tasks.insert(at, task);
        })
    }

    /// Calls the task what the person typed, or by its own words again where that is nothing.
    pub fn rename(&self, id: Uuid, name: &str) -> Result<(), Refusal> {
        let name = given_name(name);
        let before = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            std::mem::replace(&mut task.name, name)
        };
        self.save().inspect_err(|_| {
            if let Some(task) = self.held().find(id) {
                task.name = before;
            }
        })
    }

    /// The tasks, the first started first. `Err` where Atlas runs no terminals.
    pub fn list(&self) -> Result<Vec<StartedTask>, Refusal> {
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.bring_back();
        self.forget_sent_messages();
        // Claude Code may have gone over to the task's second conversation since.
        self.keep();
        let held = self.held();
        Ok(held.tasks.iter().map(|task| task.row(&terminals)).collect())
    }

    fn row(&self, id: Uuid) -> Option<StartedTask> {
        let terminals = terminals::all(&self.host)?;
        Some(self.held().find(id)?.row(&terminals))
    }

    /// A conversation that is known to have begun got its message, which is never sent again.
    fn forget_sent_messages(&self) {
        let is_waiting = |task: &&Task| task.phase == Phase::Ready && task.begun != Begun::Known;
        let waiting: Vec<Uuid> = {
            let held = self.held();
            held.tasks
                .iter()
                .filter(is_waiting)
                .flat_map(Task::conversations)
                .collect()
        };
        if waiting.is_empty() {
            return;
        }
        let begun = (self.settings.have_begun)(&waiting);
        for task in &mut self.held().tasks {
            if task.conversations().any(|one| begun.contains(&one)) {
                task.message = None;
                task.begun = Begun::Known;
            }
        }
    }

    /// The app ends: no start begins, and one that is being made is stopped, which clears what it
    /// made. A folder whose set-up was running stays, since Git lists it.
    pub fn stop(&self) {
        let mut held = self.held();
        held.is_over = true;
        let is_making = |held: &mut Held| held.tasks.iter().any(Task::is_on_its_way);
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

    /// The row stays with its message, which exists nowhere else.
    fn fail(self, phase: Phase) {
        if let Some(task) = self.work.held().find(self.id) {
            task.phase = phase;
            task.is_ending = false;
        }
    }
}

/// The time in which an agent is opened for a task, however it ends.
struct Opening<'a> {
    work: &'a StartedWork,
    id: Uuid,
}

impl Drop for Opening<'_> {
    fn drop(&mut self) {
        if let Some(task) = self.work.held().find(self.id) {
            task.is_opening = false;
            task.is_ending = false;
        }
        self.work.held.a_start_ended.notify_all();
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

    /// One box starts one task. Only a failed one makes room for another try.
    fn check_box(&mut self, id: Uuid) -> Result<(), NotBegun> {
        if self.taken_off.contains(&id) {
            return Err(Refusal::Unknown.into());
        }
        match self.find(id) {
            Some(Task {
                phase: Phase::Making | Phase::Ready,
                ..
            }) => Err(NotBegun::Started),
            Some(_) | None => Ok(()),
        }
    }

    /// Whether the start or the Continue of this task is to go no further.
    fn is_broken_off(&mut self, id: Uuid) -> bool {
        self.is_over || self.find(id).is_some_and(|task| task.is_ending)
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
    /// What each failed try of this box made and could not take away.
    fn all_left(&mut self) -> Vec<Left> {
        let mut all = std::mem::take(&mut self.left_before);
        if let Phase::Failed { left, .. } = &self.phase
            && !left.is_nothing()
        {
            all.push(left.clone());
        }
        all
    }

    /// Its folder is being made or its agent opened.
    fn is_on_its_way(&self) -> bool {
        self.phase == Phase::Making || self.is_opening
    }

    fn conversations(&self) -> impl Iterator<Item = Uuid> {
        std::iter::once(self.session).chain(self.spare)
    }

    /// The one its last Claude Code was started for.
    fn live_conversation(&self, all: &[TaskTerminal]) -> Uuid {
        let is_spare = self.last_among(all).is_some_and(|last| last.is_spare);
        self.spare.filter(|_| is_spare).unwrap_or(self.session)
    }

    /// The terminal of the last agent, unless the host forgot it.
    fn last_among<'a>(&self, all: &'a [TaskTerminal]) -> Option<&'a TaskTerminal> {
        let last = self.last_agent.as_ref()?;
        all.iter().find(|one| one.id == last.terminal)
    }

    /// Unless it is known that no agent ever sent the message, one may have.
    fn may_have_sent(&self, all: &[TaskTerminal]) -> bool {
        let last_was_given_it = self
            .last_agent
            .as_ref()
            .is_some_and(|it| it.way.sends_message);
        let last_started_none = self.last_among(all).is_some_and(terminals::started_none);
        self.may_have_sent || (last_was_given_it && !last_started_none)
    }

    fn conversation_state(&self, all: &[TaskTerminal]) -> ConversationState {
        if self.phase == Phase::Ready && self.begun == Begun::NoAgent && self.message.is_none() {
            return ConversationState::NeverBegan;
        }
        let was_given_it = self
            .last_agent
            .as_ref()
            .is_some_and(|it| it.way.sends_message);
        let last = self.last_among(all);
        if !was_given_it && last.is_some_and(|last| last.began_anew || last.is_spare) {
            return ConversationState::NotFound;
        }
        ConversationState::Usual
    }

    fn row(&self, all: &[TaskTerminal]) -> StartedTask {
        let own = |id: &String| {
            let terminal = all.iter().find(|terminal| terminal.id == *id)?;
            let is_closed = terminal.kind == TerminalKind::Shell && !terminal.is_running;
            (!is_closed).then(|| terminal.clone())
        };
        let terminals: Vec<TaskTerminal> = self.terminals.iter().filter_map(own).collect();
        let conversation = self.conversation_state(all);
        let is_unsent = conversation == ConversationState::NotFound
            || matches!(self.phase, Phase::Failed { .. });
        StartedTask {
            id: self.id,
            session: self.live_conversation(all),
            repository: self.repository.clone(),
            title: self.title.clone(),
            name: self.name.clone(),
            branch: self.branch.clone(),
            folder: self.folder.clone(),
            commit: self.commit.clone(),
            started_at: self.started_at,
            phase: self.phase.clone(),
            left_before: self.left_before.clone(),
            set_up: self.set_up.clone(),
            can_continue: self.phase == Phase::Ready
                && !self.is_opening
                && !terminals.iter().any(terminals::holds_agent),
            holds_message: self.message.is_some() && !self.may_have_sent(all),
            conversation,
            unsent: self.message.clone().filter(|_| is_unsent),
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
            is_not_kept: |_| {},
        };
        let work = StartedWork::new(settings, Terminals::default());
        let why = Refusal::NotSupportedHere;
        let ask = Ask {
            id: Uuid::nil(),
            repository: PathBuf::from("/"),
            message: "work".into(),
            branch: None,
            size: Size { cols: 80, rows: 24 },
        };
        assert_eq!(work.list(), Err(why.clone()));
        let refused = Preview::Refused { why: why.clone() };
        assert_eq!(work.preview(Path::new("/"), "work", None), refused);
        let turns = Turns::shared_with_nobody();
        assert_eq!(work.start(&turns, &ask), StartAnswer::Refused { why });
    }
}
