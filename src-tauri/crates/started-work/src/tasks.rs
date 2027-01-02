use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use act_door::{LineStands, Turn, Turns};
use agent_accounts::{Account, AccountId, Accounts, OpensOn, Refusal as AccountRefusal};
use agent_talk::program::{AgentProgram, ModelName, PlainAgent, TalkProgram};
use agent_talk::{Heard, KeptSession, Order};
use atlas_contract::{DoorCode, FailureCode};
use confined_files::{epoch_milliseconds, is_same_folder};
use rule_versions::RuleVersions;
use serde::Deserialize;
use terminal_host::{
    Arrived, HearsTalk, JudgesCalls, NotTyped, OnTold, OwnMessage, PlainStart, Sent, SignIns, Size,
    Terminals,
};
use uuid::Uuid;

use crate::answers::{
    AccountCheck, Agent, BaseGone, EarlierRun, EndAnswer, InTheAccount, Left, LeftOut, LostLine,
    OtherAgent, OtherAgentOpened, Phase, Place, Preview, Refusal, RulesUnusable, SetUp, SetUpEnd,
    StartAnswer, StartedTask, TaskAccount, TaskRules, TaskTerminal, TerminalKind, ToldByAgent,
    UnopenedAgent,
};
use crate::branch_name::{kept_words, proposed, typed};
use crate::checks_seen::{KeptChecks, ReadsCommands};
use crate::destination::{Destination, Makes, Occupied, uncommitted_in};
use crate::git::FindBase;
use crate::kept_lines::{KeptLine, KeptLines, NamedByAgent};
use crate::making::{MOST_TIME, Made, claims, make};
use crate::project::{Project, Reserved, left_out};
use crate::project_settings::{ProjectSettings, Told as Settled};
use crate::report::{length_of_request, request_behind, with_request};
use crate::terminals::{self, At, Conversation, Told};
use crate::tidied::Tidied;
use crate::what_came::{KeptEnd, KeptTurn, ReportAsked};

mod coming_back;
mod cut_off;
mod ends;
mod folders;
mod for_a_panel;
mod new_tasks;
mod on_an_account;
mod program_is_there;
mod project_folder;
mod rules;
mod tidying;
mod where_it_ran;
mod who_is_signed_in;
use coming_back::Looked;
pub use cut_off::CutOffTask;
use cut_off::ItsAgent;
use ends::OfTask;
pub use ends::{EndedTask, NotSettled, TaskEnd};
pub use for_a_panel::CheckedAccount;
use program_is_there::LONGEST_LOOK;
use project_folder::OwnFolder;
pub use project_folder::{OwnTerminal, ProjectFolder, RunningThere, TerminalPlace};
use tidying::refused_for;
pub use tidying::{FolderClaimed, TaskBranch, TaskWorktree};
pub use where_it_ran::{LinkedWorktree, WhereItRan, WorktreeWithoutBranch};
use who_is_signed_in::OpensWith;
pub use who_is_signed_in::signed_in;

use rules::RunsWith;
pub use rules::{
    ChosenRules, FolderRules, RulesListUnread, RulesNotKept, SavedRules, SavedRulesVersion,
    UsualRules, WhyRulesNotRead,
};

pub use new_tasks::{
    BranchToStartFrom, ChosenPlace, ChosenStart, ForThisTask, KeptBranch, KeptFolder, KeptPlace,
    KeptStart, NewTaskChoices, NewTaskSetting, Opens, PlaceStands, SettingChange, SettingName,
    SettingNotKept, SettingUndo, SettingsFile,
};
use new_tasks::{Picked, Undone};

pub use folders::{Standing, TaskFolder, TaskFolders};

/// The most a first message holds, in characters.
const LONGEST_MESSAGE: usize = 100_000;
/// How long what Git said of a project answers a person who goes on typing.
const PROJECT_KEPT: Duration = Duration::from_secs(5);
/// How long a folder that was not there is not looked at again, unless the disk says something new.
const FOLDER_LOOKED_AT_AGAIN: Duration = Duration::from_secs(10);
/// How long an end of the app waits for a start to clear what it made.
const STOP_WAIT: Duration = Duration::from_secs(6);
/// How long End waits for a start to break off before it answers that it is stopping.
const END_WAIT: Duration = Duration::from_secs(1);

/// What the app knows and this crate asks.
#[derive(Clone, Copy)]
pub struct Settings {
    /// The agent a task is started with where the box names none.
    pub program: &'static dyn TalkProgram,
    /// The others a box may name. A kept task of any goes on with its own.
    pub others: &'static [&'static dyn TalkProgram],
    /// Those of which a box may name one too. Atlas starts them and reads what they say of themselves, and hands
    /// them no account, rules, model or hook.
    pub other_agents: &'static [PlainAgent],
    /// Whether the person gave Atlas this folder.
    pub is_granted: fn(&Path) -> bool,
    /// What the app's Git starts from.
    pub environment: fn() -> Vec<(OsString, OsString)>,
    /// The branch Monitor compares with, out of Git reads of one repository.
    pub base_line: FindBase,
    /// Which of these sessions, all in one folder, are known to have begun their conversation, out of what the app has
    /// read anyway. One it does not name may have begun as well.
    pub have_begun: fn(&Path, &[Uuid]) -> Vec<Uuid>,
    /// Whether an account's folder holds one of these conversations of a task's folder.
    pub holds_conversation: fn(&Path, &Path, &[Uuid]) -> bool,
    /// The person's own status line of Claude Code in a task's folder, on an account's folder or the
    /// terminal's own.
    pub own_status_line: fn(&Path, Option<&Path>) -> OwnStatusLine,
    /// What a run in a folder on an account is kept from reading, as patterns of a `.gitignore` below it. `Err`
    /// names the settings that could not be read.
    pub denied_reads: fn(&Path, Option<&Path>) -> Result<Vec<String>, String>,
}

impl Settings {
    fn programs(&self) -> impl Iterator<Item = &'static dyn TalkProgram> {
        std::iter::once(self.program).chain(self.others.iter().copied())
    }

    fn commands(&self) -> impl Iterator<Item = &'static str> {
        self.programs().map(AgentProgram::command)
    }

    fn called(&self, command: &str) -> Option<&'static dyn TalkProgram> {
        self.programs().find(|one| one.command() == command)
    }

    fn other_agent(&self, id: &str) -> Option<&'static PlainAgent> {
        self.other_agents.iter().find(|agent| agent.id == id)
    }

    fn of(&self, own: &ForThisTask) -> &'static dyn TalkProgram {
        own.program.unwrap_or(self.program)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OwnStatusLine {
    Command(String),
    None,
    /// Their settings could not be read as Claude Code reads them, so Atlas sets none over it.
    Unknown,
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
    pub own: ForThisTask,
    /// A conversation the task's agent opens in place of a new one.
    pub conversation: Option<EarlierConversation>,
    /// Whether the box showed the sentence [`Preview::Would`] gives, which then stands behind the message.
    pub report: ReportAsked,
    /// `None` where the person wants none.
    pub ticket: Option<TicketAsked>,
    /// The account the box showed. The task keeps it for good.
    pub account: OpensOn,
    pub size: Size,
}

/// The ticket a task starts with.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "is", rename_all = "camelCase", deny_unknown_fields)]
pub enum TicketAsked {
    /// A new one, with the person's own words.
    Written { asked: String },
    /// One nobody has taken yet, by its number as they saw it. A task of another repository than the one
    /// `repository` is a folder of takes none.
    Taken { number: String, repository: PathBuf },
}

/// A conversation that no program has open.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EarlierConversation {
    pub id: Uuid,
    /// The worktree it ran in. Claude Code finds it by that folder.
    pub ran_in: PathBuf,
}

/// Names a model where the person's own settings would have every message fail.
pub trait NamesModels: Send + Sync {
    /// The model to begin with in `folder` in place of the one their settings name. `None` leaves it to them.
    fn in_place_of_theirs(&self, program: &dyn TalkProgram, folder: &Path) -> Option<ModelName>;
}

/// What the agents of the tasks say, one conversation for each terminal, held for whoever shows them.
pub trait Talks: Send + Sync {
    /// As [`HearsTalk`] has them, for a terminal of `task`. `agent` is the command of its program, which works in
    /// `folder`.
    fn opened(&self, task: Uuid, terminal: &str, agent: &str, folder: &Path);
    fn hear(&self, task: Uuid, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant>;

    fn forgotten(&self, task: Uuid, terminal: &str);

    /// The task left the list, and nothing of it is shown any more.
    fn left_the_list(&self, task: Uuid);
}

/// Hears each call of the agent of a task before it goes, and what became of it.
pub trait WatchesCalls: Send + Sync {
    /// `agent` is the command of its program, which works in `folder`.
    fn of_task(&self, task: Uuid, agent: &str, folder: &Path) -> Arc<dyn JudgesCalls>;
}

/// Writes down what a person asked for. It says nothing back: work starts with its ticket or without.
pub trait WritesTickets: Send + Sync {
    fn work_starts(&self, work: &WorkToWriteDown<'_>);
}

#[derive(Debug, Clone, Copy)]
pub struct WorkToWriteDown<'a> {
    /// The worktree, made and not worked in yet.
    pub folder: &'a Path,
    pub ticket: &'a TicketAsked,
    /// The command of the agent that is about to open; `None` for a terminal alone.
    pub agent: Option<&'static str>,
}

/// What the agent of a task told its terminal last, of one that only its terminal hears.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ToldNow {
    pub task: Uuid,
    pub terminal: String,
    pub told: ToldByAgent,
}

/// The tasks of this run of Atlas and those kept from earlier ones. A clone is the same tasks.
#[derive(Clone)]
pub struct StartedWork {
    settings: Settings,
    host: Terminals,
    accounts: Accounts,
    sign_ins: SignIns,
    most_time: Duration,
    longest_look: Duration,
    held: Arc<Shared>,
    /// Who holds what the agents say; nobody until the app listens.
    talks: Arc<OnceLock<Arc<dyn Talks>>>,
    /// Nobody until the app says who.
    tickets: Arc<OnceLock<Arc<dyn WritesTickets>>>,
    /// The same.
    watch: Arc<OnceLock<Arc<dyn WatchesCalls>>>,
    /// The same. Without it no check is known.
    commands: Arc<OnceLock<Arc<dyn ReadsCommands>>>,
    models: Arc<OnceLock<Arc<dyn NamesModels>>>,
}

#[derive(Default)]
struct Shared {
    held: Mutex<Held>,
    a_start_ended: Condvar,
    /// What new tasks of each project start with, once the app says where that is kept.
    settings: OnceLock<ProjectSettings>,
    /// The versions of rules a person saved, once the app says where they are kept.
    rules: OnceLock<RuleVersions>,
    /// Where the lines are kept. Taken before `held`, never after it.
    lines: Mutex<Option<KeptLines>>,
}

#[derive(Default)]
struct Held {
    tasks: Vec<Task>,
    own_folders: Vec<OwnFolder>,
    /// The ids of tasks that were ready once, which start nothing again.
    taken_off: Vec<Uuid>,
    /// The project a person types a sentence for, as it was read a moment ago.
    read: Option<RecentRead>,
    counted: Option<RecentCount>,
    is_over: bool,
    /// The kept lines were read.
    is_brought_back: bool,
    lost: Vec<LostLine>,
    /// The folders the person picked for new tasks.
    picked: Vec<Picked>,
    undone: Vec<Undone>,
}

struct RecentRead {
    asked: PathBuf,
    at: Instant,
    project: Arc<(Project, LeftOut)>,
}

/// The uncommitted files of a worktree the person looks at.
struct RecentCount {
    folder: PathBuf,
    at: Instant,
    files: Option<usize>,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each says one thing of its own, and any of them may hold together"
)]
struct Task {
    id: Uuid,
    program: &'static dyn TalkProgram,
    /// The id its agent knows its conversation by, unless it is `named` by the agent. It names the kept line.
    session: Uuid,
    /// What an agent that names its conversations itself named this one, once it said so.
    named: Option<NamedByAgent>,
    /// It is of a session that ran elsewhere, so none begins in its place while Atlas runs.
    goes_on_only: bool,
    /// A second conversation, for when Claude Code neither goes on with the first nor begins it. The
    /// first is still tried before it each time: it may only have been out of reach.
    spare: Option<Uuid>,
    /// Those of the two in which an answer was seen.
    begun: Vec<Uuid>,
    is_of_earlier_run: bool,
    /// An agent was opened for it, or is about to be: it is kept before it happens. It does not say that a
    /// conversation began.
    is_agent_opened: bool,
    its_agent: ItsAgent,
    repository: PathBuf,
    /// Tells one project from another, whichever worktree was asked in.
    shared: PathBuf,
    title: String,
    /// The words that are kept of the message.
    work: String,
    name: Option<String>,
    /// Held until its conversation is known to have begun.
    message: Option<String>,
    report_asked: ReportAsked,
    opens: Opens,
    last_turn: Option<KeptTurn>,
    came: Option<KeptEnd>,
    /// `None` for one that no agent ran a turn in, and for one of a build that did not note them.
    checks: Option<KeptChecks>,
    branch: String,
    folder: PathBuf,
    account: Option<Account>,
    runs_with: RunsWith,
    rules_refused: Option<RulesUnusable>,
    /// Nothing of a copy that an earlier run laid lies in its folder.
    is_cleared_of_rules: bool,
    /// As it was looked at last.
    account_is_there: bool,
    /// Claude Code's file of a conversation of its was seen, in this run or an earlier one. `false` says
    /// only that it is not known.
    has_begun: bool,
    conversation: InTheAccount,
    account_check: Option<AccountCheck>,
    commit: Option<String>,
    base_gone: Option<BaseGone>,
    started_at: i64,
    phase: Phase,
    looked: Option<Looked>,
    is_kept: bool,
    /// Another Atlas removed its line. Nothing the agent says is held from then on, until a press writes a
    /// line anew.
    was_taken_off: bool,
    /// Its line while the row waits to be put back: whatever ends Atlas meanwhile brings no work back.
    line_taken_out: Option<KeptLine>,
    /// Its folder was cleared away, or stands again without all that was held of it.
    tidied: Option<Tidied>,
    /// The name of what was given back last, so that no line another Atlas wrote brings it back.
    let_go: Option<String>,
    /// Its folder is being cleared away or made again.
    is_folder_claimed: bool,
    /// Atlas made its branch. Else it is the person's own, or an older line does not say.
    has_made_branch: bool,
    left_before: Vec<Left>,
    set_up: Option<SetUp>,
    terminals: Vec<String>,
    last_agent: Option<LastAgent>,
    /// An agent before the last one may have sent the message.
    may_have_sent: bool,
    /// An agent is being opened, so a second press opens none.
    is_opening: bool,
    /// The person pressed End while the folder was made or the agent opened.
    is_ending: bool,
}

struct LastAgent {
    terminal: String,
    opened_at: i64,
    /// Words went with it.
    was_told: bool,
    way: Way,
    with: OpensWith,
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

/// A greeting alone asks for no work, so for no report of it.
fn report_asked_of(ask: &Ask) -> ReportAsked {
    match request_behind(&ask.message) {
        Some(_) if ask.own.opens == Opens::Agent => ask.report,
        _ => ReportAsked::No,
    }
}

impl StartedWork {
    pub fn new(settings: Settings, host: Terminals, accounts: Accounts, sign_ins: SignIns) -> Self {
        Self {
            settings,
            host,
            accounts,
            sign_ins,
            most_time: MOST_TIME,
            longest_look: LONGEST_LOOK,
            held: Arc::default(),
            talks: Arc::default(),
            tickets: Arc::default(),
            watch: Arc::default(),
            commands: Arc::default(),
            models: Arc::default(),
        }
    }

    /// Has `talks` told what every agent says that is opened from then on, once for a run of Atlas.
    pub fn tell_talks(&self, talks: Arc<dyn Talks>) {
        let _ = self.talks.set(talks);
    }

    /// Has `tickets` write down every piece of work that starts from then on, once for a run of Atlas.
    pub fn write_tickets_with(&self, tickets: Arc<dyn WritesTickets>) {
        let _ = self.tickets.set(tickets);
    }

    /// Has `watch` hear the calls of every agent that is opened from then on, once for a run of Atlas.
    pub fn watch_calls_with(&self, watch: Arc<dyn WatchesCalls>) {
        let _ = self.watch.set(watch);
    }

    /// Has `commands` tell the checks of every agent that is opened from then on, once for a run of Atlas.
    pub fn read_commands_with(&self, commands: Arc<dyn ReadsCommands>) {
        let _ = self.commands.set(commands);
    }

    /// Has `models` name the model of every conversation that begins from then on, once for a run of Atlas.
    pub fn name_models_with(&self, models: Arc<dyn NamesModels>) {
        let _ = self.models.set(models);
    }

    fn write_ticket(&self, ask: &Ask, folder: &Path) {
        let (Some(ticket), Some(tickets)) = (&ask.ticket, self.tickets.get()) else {
            return;
        };
        let asks_for_work = match ticket {
            TicketAsked::Written { asked } => !kept_words(asked).is_empty(),
            TicketAsked::Taken { .. } => true,
        };
        if !asks_for_work {
            return;
        }
        tickets.work_starts(&WorkToWriteDown {
            folder,
            ticket,
            agent: match ask.own.opens {
                Opens::Agent => Some(self.settings.of(&ask.own).command()),
                Opens::Other(agent) => Some(agent.command),
                Opens::Shell => None,
            },
        });
    }

    fn talk_of(
        &self,
        task: Uuid,
        agent: &'static str,
        folder: &Path,
    ) -> Option<Arc<dyn HearsTalk>> {
        let talks = Arc::clone(self.talks.get()?);
        Some(Arc::new(OfTask::new(
            task,
            (agent, folder.to_path_buf()),
            talks,
            self.commands.get().cloned(),
            Arc::downgrade(&self.held),
        )))
    }

    /// Has the agent that asked carry the order out. A leave needs the proof that its line is on the
    /// disk. Waits a few seconds for one that does not take it.
    pub fn answer_ask(&self, order: Order<LineStands>) -> Arrived {
        self.host.answer(order)
    }

    /// To the agent of the terminal, once it is seen to stand in its input line. Waits up to two seconds.
    pub fn send(&self, terminal: &str, message: &OwnMessage) -> Result<Sent, NotTyped> {
        self.host.send(terminal, message)
    }

    /// Has the terminal's agent stop its turn, by one Escape. The agent goes on.
    pub fn stop_turn(&self, terminal: &str) -> Result<(), NotTyped> {
        self.host.stop(terminal)
    }

    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.held()
    }

    /// What Start would do with this text. It writes nothing, and asks Git once in a few seconds.
    pub fn preview(
        &self,
        repository: &Path,
        message: &str,
        branch: Option<&str>,
        own: &ForThisTask,
        report: ReportAsked,
    ) -> Preview {
        if terminals::all(&self.host).is_none() {
            return Preview::Refused {
                why: Refusal::NotSupportedHere,
            };
        }
        let (read, settled) = match self.recent_project(repository, own) {
            Ok(read) => read,
            Err(why) => return Preview::Refused { why },
        };
        let (project, left_out) = &*read;
        let reserved = self.held().being_made(&project.shared);
        let chosen = self.going_on(project, own).unwrap_or_else(|| {
            let branch = chosen_branch(project, &reserved, message, branch)?;
            Ok(Destination::new_branch(project, branch))
        });
        // What stands in the way is told beside the name it is about.
        let shown = match (&chosen, &own.goes_on_with, branch) {
            (Ok(destination), ..) => destination.clone(),
            (Err(why), Some(_), _) => return Preview::Refused { why: why.clone() },
            (Err(_), None, Some(typed)) => Destination::new_branch(project, typed.to_string()),
            (Err(_), None, None) => {
                Destination::new_branch(project, proposed_in(project, &reserved, message))
            }
        };
        let asks_for_a_report = own.opens == Opens::Agent;
        let uncommitted = (shown.makes == Makes::Nothing)
            .then(|| self.uncommitted(&shown.folder))
            .flatten();
        Preview::Would {
            folder: shown.folder,
            branch: shown.branch,
            from: Box::new(shown.from),
            base_gone: project
                .base_gone
                .clone()
                .filter(|_| shown.makes == Makes::BranchAndWorktree),
            makes: shown.makes,
            uncommitted,
            settings_file: settled.found.into(),
            unreadable: settled.unreadable,
            left_out: *left_out,
            report_request: request_behind(message).filter(|_| asks_for_a_report),
            agent_missing: self.is_program_missing(own, &project.top),
            problem: checked_for(own.opens, message, report)
                .err()
                .or_else(|| chosen.err()),
        }
    }

    /// Where a task goes on with a branch that is there. `None` where it gets one of its own.
    fn going_on(
        &self,
        project: &Project,
        own: &ForThisTask,
    ) -> Option<Result<Destination, Refusal>> {
        let reference = own.goes_on_with.as_ref()?.as_str();
        self.bring_back();
        let (reserved, occupied) = {
            let held = self.held();
            (held.being_made(&project.shared), held.occupied())
        };
        Some(Destination::existing_branch(
            project,
            reference,
            &reserved,
            &occupied,
            &self.settings,
        ))
    }

    fn uncommitted(&self, folder: &Path) -> Option<usize> {
        if let Some(recent) = &self.held().counted
            && recent.folder == folder
            && recent.at.elapsed() < PROJECT_KEPT
        {
            return recent.files;
        }
        let files = uncommitted_in(folder, &self.settings);
        self.held().counted = Some(RecentCount {
            folder: folder.to_path_buf(),
            at: Instant::now(),
            files,
        });
        files
    }

    /// What is kept for the project is read each time, so another choice reads the project anew.
    fn recent_project(
        &self,
        repository: &Path,
        own: &ForThisTask,
    ) -> Result<(Arc<(Project, LeftOut)>, Settled), Refusal> {
        let recent = self.held().read.as_ref().and_then(|read| {
            let is_recent = read.asked == repository && read.at.elapsed() < PROJECT_KEPT;
            is_recent.then(|| Arc::clone(&read.project))
        });
        if let Some(project) = recent
            && (self.settings.is_granted)(repository)
            && self.wanted(&project.0.shared, own)? == project.0.wanted
        {
            let settled = self.kept_for(&project.0.shared);
            return Ok((project, settled));
        }
        let project = Project::read(repository, &self.settings, |shared| {
            self.wanted(shared, own)
        })?;
        let settled = self.kept_for(&project.shared);
        let left_out = left_out(&project.top, &self.settings);
        let project = Arc::new((project, left_out));
        self.held().read = Some(RecentRead {
            asked: repository.to_path_buf(),
            at: Instant::now(),
            project: Arc::clone(&project),
        });
        Ok((project, settled))
    }

    /// Makes the folder and the branch as far as they are not there, runs the repository's own set-up and
    /// starts Claude Code there with the message, or the person's shell alone, once nobody else in `turns` changes the repository. It takes as long as
    /// they do; meanwhile the list holds a row.
    pub fn start(&self, turns: &Turns, ask: &Ask) -> StartAnswer {
        self.start_with(Some(turns), ask)
    }

    /// Without the right to change the repository: refused where a branch or a folder would be made.
    pub fn start_in_what_is_there(&self, ask: &Ask) -> StartAnswer {
        self.start_with(None, ask)
    }

    fn start_with(&self, turns: Option<&Turns>, ask: &Ask) -> StartAnswer {
        let begun = self.begin(ask);
        let (project, destination, making) = match begun {
            Ok(begun) => begun,
            Err(NotBegun::Refused(why)) => return StartAnswer::Refused { why },
            Err(NotBegun::Started) => {
                return self.answer(ask.id, |task| StartAnswer::AlreadyStarted { task });
            }
        };
        if turns.is_none() && destination.makes != Makes::Nothing {
            return StartAnswer::Refused {
                why: Refusal::FolderGone,
            };
        }
        let id = making.id;
        // Before the branch is made: a start cut short by a crash is then listed by the next run.
        self.keep(id);
        let is_broken_off = || self.held().is_broken_off(id);
        let made = match turns.filter(|_| destination.makes != Makes::Nothing) {
            None => Made::Ready {
                folder: destination.folder,
                set_up: None,
            },
            Some(turns) => {
                let turn = turns.wait_unless(claims(&project, &destination), &is_broken_off);
                self.make(turn, &project, &destination, &is_broken_off)
            }
        };
        let (folder, set_up) = match made {
            Made::Ready { folder, set_up } => (folder, set_up),
            Made::NotMade { ended, said, left } => {
                making.fail(Phase::Failed { ended, said, left });
                return self.answer(id, |task| StartAnswer::Failed { task });
            }
        };
        making.succeed(folder.clone(), set_up);
        // With Git's own spelling of the folder.
        self.keep(id);
        if !is_broken_off() {
            self.write_ticket(ask, &folder);
        }
        let opened = match ask.own.opens {
            Opens::Agent | Opens::Other(_) => self.open_first_agent(id, ask.size),
            Opens::Shell => self.open_first_shell(id, ask.size),
        };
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

    fn make(
        &self,
        turn: Result<Option<Turn>, DoorCode>,
        project: &Project,
        destination: &Destination,
        is_broken_off: &dyn Fn() -> bool,
    ) -> Made {
        match turn {
            Ok(Some(turn)) => make(
                turn,
                project,
                destination,
                self.most_time,
                &self.settings,
                is_broken_off,
            ),
            Ok(None) | Err(DoorCode::AppClosing) => Made::nothing(SetUpEnd::Stopped, Vec::new()),
            Err(DoorCode::Busy) => Made::nothing(SetUpEnd::Busy, Vec::new()),
            Err(refused) => Made::nothing(SetUpEnd::Failed, vec![refused.code().to_string()]),
        }
    }

    /// The repository's own set-up has run since the folder was made, and another may stand there.
    fn open_first_agent(&self, id: Uuid, size: Size) -> Result<String, UnopenedAgent> {
        if !self.held().is_broken_off(id) {
            self.check_folder(id).map_err(UnopenedAgent::Folder)?;
        }
        self.open_agent(id, None, size)
    }

    /// As [`Self::open_first_agent`], where the person wants none.
    fn open_first_shell(&self, id: Uuid, size: Size) -> Result<String, UnopenedAgent> {
        let _opening = Opening { work: self, id };
        if self.held().is_broken_off(id) {
            return Err(UnopenedAgent::Ended);
        }
        let terminal = self.open_terminal(id, size);
        let terminal = terminal.map_err(UnopenedAgent::Folder)?;
        if self.held().is_broken_off(id) {
            let _ = self.host.end(&terminal);
            return Err(UnopenedAgent::Ended);
        }
        Ok(terminal)
    }

    /// The answer about a task, unless the person took it off meanwhile.
    fn answer(&self, id: Uuid, about: impl FnOnce(StartedTask) -> StartAnswer) -> StartAnswer {
        let why = Refusal::Unknown;
        self.row(id).map_or(StartAnswer::Refused { why }, about)
    }

    /// Everything that can be refused before anything is made, and the row that reserves the name.
    fn begin(&self, ask: &Ask) -> Result<(Project, Destination, Making<'_>), NotBegun> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.held().check_box(ask.id)?;
        checked_for(ask.own.opens, &ask.message, ask.report)?;
        self.has_room_for_a_terminal()?;
        let program = self.settings.of(&ask.own);
        let account = self.account_to_open(program, ask)?;
        let project = Project::read(&ask.repository, &self.settings, |shared| {
            self.wanted(shared, &ask.own)
        })?;
        let going_on = self.going_on(&project, &ask.own).transpose()?;
        self.check_program(&ask.own, account.as_ref(), &project.top)?;
        // A program is started with no NUL in what it is given, and a person sees none.
        let message = ask.message.replace('\0', "");
        let mut held = self.held();
        if held.is_over {
            return Err(Refusal::Quitting.into());
        }
        // Another press in the same box may have come first meanwhile.
        held.check_box(ask.id)?;
        if held.is_making(&project.shared, &message) {
            return Err(Refusal::AlreadyStarting.into());
        }
        let reserved = held.being_made(&project.shared);
        let destination = if let Some(destination) = going_on {
            held.still_free(&reserved, destination)?
        } else {
            let branch = chosen_branch(&project, &reserved, &message, ask.branch.as_deref())?;
            Destination::new_branch(&project, branch)
        };
        let earlier = earlier_one(ask, &destination)?;
        let is_new = destination.makes == Makes::BranchAndWorktree;
        let runs_with = self.runs_with(&project.shared, &ask.own, destination.makes)?;
        let (branch, opens) = (destination.branch.clone(), ask.own.opens);
        let left_before = held.find(ask.id).map_or_else(Vec::new, Task::all_left);
        let work = kept_words(&message);
        let task = Task {
            id: ask.id,
            program,
            session: earlier.unwrap_or_else(Uuid::new_v4),
            named: earlier
                .filter(|_| program.names_its_conversations())
                .map(|id| NamedByAgent { id, file: None }),
            goes_on_only: earlier.is_some(),
            spare: None,
            begun: Vec::new(),
            is_of_earlier_run: false,
            is_agent_opened: earlier.is_some(),
            its_agent: ItsAgent::Gone,
            repository: project.top.clone(),
            shared: project.shared.clone(),
            title: title_of(&work, &branch),
            work,
            name: held.find(ask.id).and_then(|failed| failed.name.clone()),
            message: (opens != Opens::Shell).then_some(message),
            report_asked: report_asked_of(ask),
            opens,
            last_turn: None,
            came: None,
            checks: None,
            folder: destination.folder.clone(),
            branch,
            account,
            runs_with,
            rules_refused: None,
            is_cleared_of_rules: true,
            account_is_there: true,
            has_begun: earlier.is_some(),
            conversation: InTheAccount::NotSeen,
            account_check: None,
            // Where one that was there began is asked of its history.
            commit: is_new.then(|| destination.from.commit.clone()),
            base_gone: project.base_gone.clone().filter(|_| is_new),
            started_at: epoch_milliseconds(SystemTime::now()),
            phase: Phase::Making,
            looked: None,
            is_kept: false,
            was_taken_off: false,
            line_taken_out: None,
            tidied: None,
            let_go: None,
            is_folder_claimed: false,
            has_made_branch: is_new || destination.makes == Makes::FollowingBranchAndWorktree,
            left_before,
            set_up: None,
            terminals: Vec::new(),
            last_agent: None,
            may_have_sent: earlier.is_some(),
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
        };
        Ok((project, destination, making))
    }

    /// Claude Code again, in a new terminal of the task: its conversation where one is found, else a
    /// new one. That gets the message only where it is known that it was never sent: the person may
    /// have changed the folder Claude Code keeps its conversations in. Nothing starts where another
    /// account would open than the task's. Returns the terminal's id.
    ///
    /// The person's next `message`, where it is not empty, goes into the conversation the task shows. Where
    /// Claude Code does not find that one it leaves, and the message went nowhere. A first message that is
    /// known to be unsent goes before it.
    pub fn continue_with(&self, id: Uuid, message: &str, size: Size) -> Result<String, Refusal> {
        checked_message(message, ReportAsked::No)?;
        // A program is started with no NUL in what it is given, and a person sees none.
        let message = message.replace('\0', "");
        let says = Some(message.as_str()).filter(|message| !message.trim().is_empty());
        self.forget_sent_messages();
        self.check_folder(id)?;
        self.check_account(id)?;
        self.claim_agent(id)?;
        Ok(self.open_agent(id, says, size)?)
    }

    /// The person's own shell in the task's folder, on its account, even where the folder of that is gone:
    /// on another one the shell would only seem to be the task's. With the id of a [`ProjectFolder`], in that.
    pub fn open_terminal(&self, id: Uuid, size: Size) -> Result<String, Refusal> {
        if let Some(opened) = self.open_in_own_folder(id, size) {
            return opened;
        }
        let folder = self.check_folder(id)?;
        self.follow_accounts();
        let (program, account) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            (task.program, task.account.clone())
        };
        let at = At {
            folder: &folder,
            account: account.as_ref(),
        };
        let terminal = terminals::open_shell(program, &self.host, at, size)?;
        self.held().own(id, &terminal);
        Ok(terminal)
    }

    /// The conversation that [`Self::continue_with`] would open now. `None` where it would open none.
    pub fn conversation_to_go_on_with(&self, id: Uuid) -> Option<Uuid> {
        let mut held = self.held();
        let terminals = terminals::all(&self.host)?;
        let task = held.find(id)?;
        let is_open_to_it = !task.is_opening && task.row(&terminals).can_continue;
        is_open_to_it.then(|| task.live_conversation(&terminals))
    }

    /// The word that starts the agent of a task, and the task's folder, where that agent keeps no list of what
    /// it has open: only that it runs there can be seen.
    pub fn runs_unlisted_in(&self, id: Uuid) -> Option<(&'static str, PathBuf)> {
        let mut held = self.held();
        let task = held.find(id)?;
        let names_them = task.program.names_its_conversations();
        names_them.then(|| (task.program.command(), task.folder.clone()))
    }

    /// The place of the task's one agent, for [`Self::open_agent`] to fill: a second press finds it taken.
    fn claim_agent(&self, id: Uuid) -> Result<(), Refusal> {
        let mut held = self.held();
        // Listed under the lock: a terminal opened since would be missing from an older list.
        let terminals = terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        let task = held.find(id).ok_or(Refusal::Unknown)?;
        if task.is_opening || task.is_folder_claimed {
            return Err(Refusal::Busy);
        }
        if !task.row(&terminals).can_continue {
            return Err(Refusal::AgentRuns);
        }
        task.is_opening = true;
        Ok(())
    }

    /// How the agent is opened that opens now.
    ///
    /// A conversation cut off before Claude Code wrote anything of it can neither be resumed nor
    /// begun: Claude Code knows no such conversation and calls its id used. A broken settings file
    /// looks the same from here, so the spare never replaces the first one's id.
    fn choose_way(&self, id: Uuid, says: bool) -> Result<Way, UnopenedAgent> {
        let mut held = self.held();
        if held.is_broken_off(id) {
            return Err(UnopenedAgent::Ended);
        }
        let terminals = terminals::all(&self.host).unwrap_or_default();
        let task = held.find(id).ok_or(UnopenedAgent::Ended)?;
        let was_opened = std::mem::replace(&mut task.is_agent_opened, true);
        if task.conversation == InTheAccount::Removed {
            // The one that begins now was not seen yet.
            (task.has_begun, task.conversation) = (false, InTheAccount::NotSeen);
        }
        task.may_have_sent = task.may_have_sent(&terminals);
        let is_stuck = task
            .last_among(&terminals)
            .is_some_and(|one| terminals::is_stuck(one, task.program));
        // One that names its conversations itself can always begin another.
        let may_need_a_spare = is_stuck && !task.program.names_its_conversations();
        if may_need_a_spare && !task.begun.contains(&task.session) {
            task.spare.get_or_insert_with(Uuid::new_v4);
        }
        let sends_message = task.message.is_some() && !task.may_have_sent;
        let conversation = match task.spare {
            _ if !was_opened || task.has_no_name_yet() => Conversation::First,
            _ if task.goes_on_only || (says && !sends_message) => Conversation::With,
            Some(spare) => Conversation::OrSpare(spare),
            None => Conversation::Continue,
        };
        Ok(Way {
            conversation,
            sends_message,
        })
    }

    fn has_room_for_a_terminal(&self) -> Result<(), Refusal> {
        if self.host.is_full() {
            let most = self.host.limit_reached();
            return Err(Refusal::TooManyTerminals { most });
        }
        Ok(())
    }

    fn account_to_open(
        &self,
        program: &dyn TalkProgram,
        ask: &Ask,
    ) -> Result<Option<Account>, Refusal> {
        if ask.own.opens.other().is_some() {
            return Ok(None);
        }
        let on_the_terminals = OpensOn::Listed(AccountId::Terminal);
        let account = if program.account_variable().is_none() && ask.account != on_the_terminals {
            Err(AccountRefusal::NotListed)
        } else {
            self.accounts.to_open(&ask.account)
        };
        account.map_err(|why| Refusal::Account { why })
    }

    /// An agent that reports nothing, as where the person does not trust Atlas's hooks, leaves the conversation in
    /// its own files alone.
    fn looks_for_its_name(&self, id: Uuid) -> Option<()> {
        let (program, folder, since) = {
            let mut held = self.held();
            let task = held.find(id)?;
            let is_to_be_found = task.is_agent_opened && task.has_no_name_yet();
            is_to_be_found.then(|| (task.program, task.folder.clone(), task.started_at))?
        };
        let found = self.host.first_begun_in(program, &folder, since)?;
        let named = NamedByAgent::of(&found)?;
        self.held
            .change(id, |task, _| {
                task.named.get_or_insert(named);
            })
            .map(|_| ())
    }

    /// The conversation of a task whose agent names them itself, and where that keeps it.
    pub fn conversation_it_named(&self, id: Uuid) -> Option<KeptSession> {
        self.looks_for_its_name(id);
        self.held().find(id)?.named.as_ref()?.session()
    }

    /// Asked only where a conversation begins: one that goes on keeps the model that answered last. It may take
    /// seconds, and the person may end the task meanwhile.
    fn model_in_place_of_theirs(&self, id: Uuid) -> Option<ModelName> {
        let models = self.models.get()?;
        let (program, folder) = {
            let mut held = self.held();
            let task = held.find(id)?;
            let begins = !task.is_agent_opened || task.has_no_name_yet();
            if !begins || task.runs_with.model.is_some() {
                return None;
            }
            (task.program, task.folder.clone())
        };
        models.in_place_of_theirs(program, &folder)
    }

    /// Its caller claimed the place of the task's agent.
    fn open_agent(
        &self,
        id: Uuid,
        says: Option<&str>,
        size: Size,
    ) -> Result<String, UnopenedAgent> {
        let _opening = Opening { work: self, id };
        let other = self.held().find(id).and_then(|task| task.opens.other());
        if let Some(agent) = other {
            return self.open_other_agent(id, agent, says, size);
        }
        let with = self.check_who_is_signed_in(id)?;
        let other_rules = self.lays_rules(id)?;
        let shown = terminals::all(&self.host).unwrap_or_default();
        self.looks_for_its_name(id);
        let stands_in = self.model_in_place_of_theirs(id);
        let way = self.choose_way(id, says.is_some())?;
        // Its conversations are on the disk before Claude Code begins one.
        self.keep(id);
        let (program, folder, account, model, session, message, before) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(UnopenedAgent::Ended)?;
            let message = task.message.as_deref().filter(|_| way.sends_message);
            let message = message.map(|message| with_request(message, task.report_asked));
            (
                task.program,
                task.folder.clone(),
                task.account.clone(),
                task.runs_with.model.clone().or(stands_in),
                match way.conversation {
                    Conversation::With => task.live_conversation(&shown),
                    _ => task.first_conversation(),
                },
                message,
                task.newest_turn(),
            )
        };
        let message: Vec<&str> = message.as_deref().into_iter().chain(says).collect();
        let was_told = !message.is_empty();
        let message = message.join("\n\n");
        let opened_at = epoch_milliseconds(SystemTime::now());
        let at = At {
            folder: &folder,
            account: account.as_ref(),
        };
        let status_line = match with {
            OpensWith::TheAccount if program.draws_a_status_line() => {
                self.status_line(at, opened_at)
            }
            OpensWith::TheAccount | OpensWith::ASignInToCome => None,
        };
        let terminal = terminals::open_agent(
            program,
            &self.host,
            at,
            size,
            way.conversation.start(session, message),
            Told {
                status_line,
                talk: self.talk_of(id, program.command(), &folder),
                model,
                other_rules,
                judge: self
                    .watch
                    .get()
                    .map(|watch| watch.of_task(id, program.command(), &folder)),
            },
        )?;
        self.has_opened(
            id,
            LastAgent {
                terminal: terminal.clone(),
                opened_at,
                was_told,
                way,
                with,
            },
            before,
        )?;
        Ok(terminal)
    }

    /// As [`Self::open_agent`] does, for an agent that Atlas only starts.
    fn open_other_agent(
        &self,
        id: Uuid,
        agent: &'static PlainAgent,
        says: Option<&str>,
        size: Size,
    ) -> Result<String, UnopenedAgent> {
        let (folder, start, way) = {
            let mut held = self.held();
            if held.is_broken_off(id) {
                return Err(UnopenedAgent::Ended);
            }
            let terminals = terminals::all(&self.host).unwrap_or_default();
            let task = held.find(id).ok_or(UnopenedAgent::Ended)?;
            let was_opened = std::mem::replace(&mut task.is_agent_opened, true);
            task.may_have_sent = task.may_have_sent(&terminals);
            let unsent = task.message.as_deref().filter(|_| !task.may_have_sent);
            let way = Way {
                conversation: Conversation::Continue,
                sends_message: unsent.is_some(),
            };
            let message: Vec<&str> = unsent.into_iter().chain(says).collect();
            let start = PlainStart {
                session: task.session,
                goes_on: was_opened && !way.sends_message,
                message: message.join("\n\n"),
            };
            (task.folder.clone(), start, way)
        };
        self.keep(id);
        let was_told = !start.message.is_empty();
        let opened_at = epoch_milliseconds(SystemTime::now());
        let terminal = terminals::open_other_agent(agent, &self.host, &folder, size, start)?;
        let last = LastAgent {
            terminal: terminal.clone(),
            opened_at,
            was_told,
            way,
            with: OpensWith::ASignInToCome,
        };
        self.has_opened(id, last, None)?;
        Ok(terminal)
    }

    /// The task's agent stands in the terminal of `last`, behind the turn `before`.
    fn has_opened(
        &self,
        id: Uuid,
        last: LastAgent,
        before: Option<u64>,
    ) -> Result<(), UnopenedAgent> {
        let (terminal, was_told) = (last.terminal.clone(), last.was_told);
        let mut held = self.held();
        held.own(id, &terminal);
        if let Some(task) = held.find(id) {
            task.last_agent = Some(last);
        }
        if held.is_broken_off(id) {
            drop(held);
            let _ = self.host.end(&terminal);
            return Err(UnopenedAgent::Ended);
        }
        if let Some(task) = held.find(id) {
            task.has_its_agent_open(before, was_told);
        }
        drop(held);
        self.keep_on(id);
        Ok(())
    }

    /// The folder of a task that can go on, by what Git and the disk say now.
    fn check_folder(&self, id: Uuid) -> Result<PathBuf, Refusal> {
        let (phase, is_claimed) = {
            let mut held = self.held();
            let task = held.find(id).ok_or(Refusal::Unknown)?;
            (task.phase.clone(), task.is_folder_claimed)
        };
        match phase {
            Phase::Ready if is_claimed => return Err(Refusal::Busy),
            Phase::Ready => {}
            Phase::Making => return Err(Refusal::Busy),
            Phase::Failed { .. } => return Err(Refusal::FolderGone),
        }
        match self.place_now(id)? {
            Place::There => {
                let mut held = self.held();
                Ok(held.find(id).ok_or(Refusal::Unknown)?.folder.clone())
            }
            other => Err(refused_for(other)),
        }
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
        // One Atlas had cut off is ended by the person now, also while it opened.
        let _ = self.let_cut_off_be(id);
        if is_stopping {
            return Ok(EndAnswer::Stopping);
        }
        Ok(EndAnswer::Over { still_run })
    }

    /// The task as memory has it: neither Git nor the disk is asked. `None` for one that is not listed.
    pub fn task(&self, id: Uuid) -> Option<StartedTask> {
        self.row(id)
    }

    /// The programs that run in this terminal now, by their numbers.
    pub fn programs_in(&self, terminal: &str) -> Vec<u32> {
        self.host.programs_in(terminal)
    }

    /// Has `on_told` called as the agent of a task tells its terminal another state. See [`Terminals::when_told`].
    pub fn when_told(&self, on_told: OnTold) {
        self.host.when_told(on_told);
    }

    /// How the agents stand that only their terminals hear, by the newest one of each task. It looks at no folder.
    pub fn told_now(&self) -> Vec<ToldNow> {
        let terminals = terminals::all(&self.host).unwrap_or_default();
        let held = self.held();
        let told = held.tasks.iter().filter_map(|task| {
            task.opens.other()?;
            let last = &task.last_agent.as_ref()?.terminal;
            let terminal = terminals.iter().find(|one| one.id == *last)?;
            Some(ToldNow {
                task: task.id,
                terminal: terminal.id.clone(),
                told: terminal.told?,
            })
        });
        told.collect()
    }

    /// The tasks, the first started first, those of earlier runs as stopped. `Err` where Atlas runs no terminals.
    pub fn list(&self) -> Result<Vec<StartedTask>, Refusal> {
        terminals::all(&self.host).ok_or(Refusal::NotSupportedHere)?;
        self.bring_back();
        self.see_what_is_kept();
        self.see_who_left();
        self.forget_sent_messages();
        self.follow_accounts();
        self.look_at_folders();
        self.clear_left_rules();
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
        self.forget_what_others_work_on();
        let waiting: Vec<(PathBuf, Vec<Uuid>)> = {
            let held = self.held();
            let ready = held
                .tasks
                .iter()
                .filter(|task| task.phase == Phase::Ready && task.opens.other().is_none());
            let waiting = |task: &Task| {
                let not_seen = task.conversations().filter(|one| !task.begun.contains(one));
                (task.folder.clone(), not_seen.collect::<Vec<_>>())
            };
            ready
                .map(waiting)
                .filter(|(_, conversations)| !conversations.is_empty())
                .collect()
        };
        if waiting.is_empty() {
            return;
        }
        let begun: Vec<Uuid> = waiting
            .iter()
            .flat_map(|(folder, conversations)| (self.settings.have_begun)(folder, conversations))
            .collect();
        let mut first_seen = Vec::new();
        for task in &mut self.held().tasks {
            let seen: Vec<Uuid> = task
                .conversations()
                .filter(|one| begun.contains(one))
                .collect();
            if !seen.is_empty() {
                let is_first = !task.has_begun;
                task.began_in(seen);
                if is_first {
                    first_seen.push(task.id);
                }
            }
        }
        for id in first_seen {
            self.keep_on(id);
        }
    }

    /// Nobody looks for the conversation of another agent, which says itself that it worked on what it was given.
    fn forget_what_others_work_on(&self) {
        let mut held = self.held();
        let waits = |task: &Task| task.opens.other().is_some() && task.message.is_some();
        if !held.tasks.iter().any(waits) {
            return;
        }
        let terminals = terminals::all(&self.host).unwrap_or_default();
        let mut begun = Vec::new();
        for task in held.tasks.iter_mut().filter(|task| waits(task)) {
            let sent = task
                .last_agent
                .as_ref()
                .is_some_and(|it| it.way.sends_message);
            let last = task.last_among(&terminals);
            if sent && last.is_some_and(terminals::has_worked) {
                task.began_in([task.session]);
                begun.push(task.id);
            }
        }
        drop(held);
        for id in begun {
            self.keep_on(id);
        }
    }

    /// The app ends: no start begins, and one that is being made is stopped, which clears what it
    /// made. A folder whose set-up was running stays, since Git lists it.
    pub fn stop(&self) {
        self.see_who_left();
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
    reserved: &Reserved,
    message: &str,
    own: Option<&str>,
) -> Result<String, Refusal> {
    let Some(own) = own else {
        return Ok(proposed_in(project, reserved, message));
    };
    let name = typed(own).ok_or(Refusal::NameInvalid)?;
    if project.is_taken(&name, reserved) {
        return Err(Refusal::NameTaken {
            free: project.free_name("", &name, reserved),
        });
    }
    Ok(name)
}

/// The name Atlas makes, behind what the person had stand before every one of the project.
fn proposed_in(project: &Project, reserved: &Reserved, message: &str) -> String {
    let prefix = project.wanted.prefix.as_deref().unwrap_or_default();
    project.free_name(prefix, &proposed(message), reserved)
}

/// The conversation to go on with. Claude Code finds it by the folder it ran in, so none goes on in another one.
fn earlier_one(ask: &Ask, destination: &Destination) -> Result<Option<Uuid>, Refusal> {
    let Some(earlier) = &ask.conversation else {
        return Ok(None);
    };
    let is_there =
        destination.makes == Makes::Nothing && is_same_folder(&destination.folder, &earlier.ran_in);
    is_there
        .then_some(Some(earlier.id))
        .ok_or(Refusal::FolderGone)
}

/// A shell is given no message, so none is too long for it.
fn checked_for(opens: Opens, message: &str, report: ReportAsked) -> Result<(), Refusal> {
    match opens {
        Opens::Agent | Opens::Other(_) => checked_message(message, report),
        Opens::Shell => Ok(()),
    }
}

fn checked_message(message: &str, report: ReportAsked) -> Result<(), Refusal> {
    let added = length_of_request(message, report);
    let count = message.chars().count();
    let is_carried = |(at, letter): &(usize, char)| {
        at + letter.len_utf8() + added <= terminal_host::LONGEST_FIRST_MESSAGE
    };
    let carried = message.char_indices().take_while(is_carried).count();
    let most = (LONGEST_MESSAGE - added).min(carried);
    if count > most {
        return Err(Refusal::TooLong { most, count });
    }
    Ok(())
}

/// The name of a work nobody named, from what its line keeps, so a restart changes nothing of it.
fn title_of(work: &str, branch: &str) -> String {
    let words = work.trim_end_matches(['.', '\u{3002}', ' ']);
    if words.is_empty() { branch } else { words }.to_string()
}

/// A row while its folder is made. One that is dropped without an end takes its row away, so a
/// start that broke off keeps no name reserved.
struct Making<'a> {
    work: &'a StartedWork,
    id: Uuid,
}

impl Making<'_> {
    fn succeed(self, folder: PathBuf, set_up: Option<SetUp>) {
        let mut held = self.work.held();
        if let Some(task) = held.find(self.id) {
            task.phase = Phase::Ready;
            task.folder = folder;
            task.set_up = set_up;
            // Its first agent comes next.
            task.is_opening = true;
        }
    }

    /// The row stays with its message, which exists nowhere else. It names what is left, so its line
    /// goes, unless Atlas ends before anyone can read the row.
    fn fail(self, phase: Phase) {
        let is_told = !self.work.held().is_over
            || matches!(&phase, Phase::Failed { left, .. } if left.is_nothing());
        if is_told {
            self.work.forget_line(self.id);
        }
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

impl Shared {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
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

    /// Another start may have taken the branch or the folder while Git was asked about them.
    fn still_free(
        &self,
        reserved: &Reserved,
        destination: Destination,
    ) -> Result<Destination, Refusal> {
        let Destination { branch, folder, .. } = &destination;
        let mut occupied = self.occupied().into_iter();
        if let Some(taken) = occupied.find(|one| one.folder == *folder) {
            return Err(Refusal::BranchHasTask { task: taken.task });
        }
        if reserved.branches.contains(branch) || reserved.folders.contains(folder) {
            return Err(Refusal::AlreadyStarting);
        }
        Ok(destination)
    }

    fn occupied(&self) -> Vec<Occupied> {
        let listed = self.tasks.iter().filter(|task| task.phase == Phase::Ready);
        let occupied = listed.map(|task| Occupied {
            task: task.id,
            folder: task.folder.clone(),
        });
        occupied.collect()
    }

    /// Whether the same ask is under way, as after a second press in another box.
    fn is_making(&self, shared: &Path, message: &str) -> bool {
        self.tasks.iter().any(|task| {
            task.phase == Phase::Making
                && task.shared == shared
                && task.message.as_deref() == Some(message)
        })
    }

    fn being_made(&self, shared: &Path) -> Reserved {
        let tasks = self.tasks.iter();
        let making = tasks.filter(|task| task.phase == Phase::Making);
        let of_it = making.clone().filter(|task| task.shared == shared);
        Reserved {
            branches: of_it.map(|task| task.branch.clone()).collect(),
            folders: making.map(|task| task.folder.clone()).collect(),
        }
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

    fn is_without_agent(&self) -> bool {
        self.opens == Opens::Shell && !self.is_agent_opened
    }

    /// By the names its agent knows them by.
    fn conversations(&self) -> impl Iterator<Item = Uuid> {
        let first = (!self.has_no_name_yet()).then(|| self.first_conversation());
        first.into_iter().chain(self.spare)
    }

    fn first_conversation(&self) -> Uuid {
        self.named.as_ref().map_or(self.session, |named| named.id)
    }

    /// The one word that says who works on it, in its line and to the page.
    fn names_its_agent(&self) -> &'static str {
        match self.opens.other() {
            Some(agent) => agent.id,
            None => self.program.command(),
        }
    }

    /// Its agent names its conversations itself and was not heard to name this one, so none can be gone on with.
    fn has_no_name_yet(&self) -> bool {
        self.program.names_its_conversations() && self.named.is_none()
    }

    /// These hold an answer, so what the person wrote first was read.
    fn began_in(&mut self, conversations: impl IntoIterator<Item = Uuid>) {
        self.begun.extend(conversations);
        self.message = None;
        self.has_begun = true;
    }

    /// The one its last agent was started for.
    fn live_conversation(&self, all: &[TaskTerminal]) -> Uuid {
        let is_spare = self.last_among(all).is_some_and(|last| last.is_spare);
        let first = self.first_conversation();
        self.spare.filter(|_| is_spare).unwrap_or(first)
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

    /// Continue was given no message, and Claude Code did not go on with the first conversation.
    fn found_no_conversation(&self, all: &[TaskTerminal]) -> bool {
        let was_given_it = self
            .last_agent
            .as_ref()
            .is_some_and(|it| it.way.sends_message);
        let last = self.last_among(all);
        !was_given_it && last.is_some_and(|last| last.began_anew || last.is_spare)
    }

    fn model_told(&self) -> Option<String> {
        let model = self.runs_with.model.as_ref()?;
        Some(model.as_str().to_owned())
    }

    fn rules_told(&self, all: &[TaskTerminal]) -> Option<TaskRules> {
        let last = self.last_among(all);
        let is_another = last.is_some_and(|one| one.agent == Some(Agent::TakesNoOtherRules));
        Some(TaskRules {
            version: self.runs_with.rules.as_ref()?.version.get(),
            refused: self
                .rules_refused
                .or_else(|| is_another.then_some(RulesUnusable::OtherProgram)),
        })
    }

    fn row(&self, all: &[TaskTerminal]) -> StartedTask {
        let own = |id: &String| {
            let terminal = all.iter().find(|terminal| terminal.id == *id)?;
            let is_closed = terminal.kind == TerminalKind::Shell && !terminal.is_running;
            (!is_closed).then(|| terminal.clone())
        };
        let terminals: Vec<TaskTerminal> = self.terminals.iter().filter_map(own).collect();
        let is_elsewhere = matches!(&self.looked, Some(looked) if looked.place != Place::There);
        let conversation_not_found = self.found_no_conversation(all);
        let runs_agent = self.is_opening || terminals.iter().any(terminals::holds_agent);
        let may_be_unsent = !runs_agent && self.may_have_sent(all);
        let is_unsent = conversation_not_found
            || may_be_unsent
            || matches!(self.phase, Phase::Failed { .. })
            || may_have_dropped_it(&terminals);
        StartedTask {
            id: self.id,
            program: self.names_its_agent(),
            session: self.live_conversation(all),
            repository: self.repository.clone(),
            title: self.title.clone(),
            name: self.name.clone(),
            branch: self.branch.clone(),
            folder: self.folder.clone(),
            account: self.account.as_ref().map(|account| TaskAccount {
                id: account.id,
                name: account.name.clone(),
                folder: account.folder.clone(),
                folder_is_there: self.account_is_there,
                conversation: self.conversation,
                check: self.account_check.clone(),
            }),
            other_agent: self.opens.other().map(|agent| OtherAgent {
                opened: self.last_agent.as_ref().map(|last| OtherAgentOpened {
                    at: last.opened_at,
                    has_words: last.was_told,
                }),
                ..agent.into()
            }),
            model: self.model_told(),
            rules: self.rules_told(all),
            commit: self.commit.clone(),
            base_gone: self.base_gone.clone(),
            started_at: self.started_at,
            phase: self.phase.clone(),
            from_earlier_run: self.is_of_earlier_run.then_some(if self.is_agent_opened {
                EarlierRun::AgentOpened
            } else {
                EarlierRun::NoAgentOpened
            }),
            cut_off: self.its_agent.cut_off(),
            place: self.looked.as_ref().map(|looked| looked.place.clone()),
            tidied: self.told_as_tidied(),
            is_kept: self.is_kept,
            left_before: self.left_before.clone(),
            set_up: self.set_up.clone(),
            other_conversation: self.other_conversation(all),
            is_without_agent: self.is_without_agent(),
            can_continue: self.phase == Phase::Ready
                && !runs_agent
                && !is_elsewhere
                && self.account_is_there
                && self.conversation != InTheAccount::OtherFolder,
            holds_message: self.message.is_some() && !self.may_have_sent(all),
            conversation_not_found,
            unsent: self.message.clone().filter(|_| is_unsent),
            terminals,
        }
    }
}

/// Some agents drop the message they were started with while nobody is signed in, and rest once somebody is.
fn may_have_dropped_it(terminals: &[TaskTerminal]) -> bool {
    terminals.iter().any(|terminal| {
        terminal.told.is_some_and(|told| told.asked_to_sign_in) && !terminals::has_worked(terminal)
    })
}

#[cfg(test)]
#[cfg(unix)]
mod tests;
