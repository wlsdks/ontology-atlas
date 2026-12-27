mod begins_ruled;
mod on_hold;

use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, OnceLock, PoisonError, Weak};
use std::thread;
use std::time::{Duration, Instant};

use agent_talk::program::{Look, OnAccount, TalkProgram};
use agent_talk::{Order, TurnLimit};
use machine_calls::process_key::ProcessKey;
use machine_calls::processes::{KernelProcesses, Processes, Unlisted};
use uuid::Uuid;

pub use on_hold::{AgentInTerminal, StartsOnHold};

use crate::account::Account;
use crate::agent_line::{account_variables, agent_line};
use crate::agent_marks::AgentMarks;
use crate::beside_shell::{BeforeTheFirstLine, programs_in, put_in_front, runs_beside_the_shell};
use crate::carrier::{After, Carried, carry};
use crate::end_rule::{Ending, Root, terminate};
use crate::environment::environment;
use crate::flow::Life;
use crate::hand_over::{HandedOver, clear_left};
use crate::pseudo_terminal::{AtlasSide, Start, start};
use crate::ruled_line::ruled_line;
use crate::ruled_run::RuledRun;
use crate::sending::{HeldFrom, NotTyped, OwnMessage, Sent};
use crate::talk::{Hand, HookDesk, HookDoor, OfWhat, Offers};
use crate::work_folder::WorkFolder;
use crate::{
    Agent, Arrived, Kind, Listed, MOST_TERMINALS, Opening, Page, Program, Refusal, Size, State,
};

/// Terminals whose program ended are kept with their last output, the newest this many.
const MOST_ENDED: usize = MOST_TERMINALS;

/// How long an end waits for the programs it signalled.
const END_LIMIT: Duration = Duration::from_secs(2);
const LOOK_GAP: Duration = Duration::from_millis(20);

/// How long a program must be there to be more than a helper of the prompt.
const PROMPT_LIMIT: Duration = Duration::from_millis(300);

/// The terminals of the app. A clone is the same terminals.
#[derive(Clone, Default)]
pub struct Terminals {
    held: Arc<Mutex<Held>>,
    /// A start is over, or a hold on starts is.
    may_start: Arc<Condvar>,
    /// Where the hooks of all of them are heard, from the first agent on.
    hooks: Arc<OnceLock<HookDesk>>,
    #[cfg(any(test, feature = "test-hooks"))]
    account: Option<Arc<Account>>,
}

#[derive(Default)]
struct Held {
    /// In the order they were opened.
    terminals: Vec<Arc<Terminal>>,
    /// The agent of each terminal that is starting now, by its command. `None` for a plain shell.
    starting: Vec<Option<&'static str>>,
    /// The agents that are being removed, by their commands.
    on_hold: Vec<String>,
    /// The app is ending: nothing starts any more.
    is_over: bool,
}

struct Terminal {
    id: String,
    folder: PathBuf,
    /// `None` for a plain shell.
    agent: Option<&'static dyn TalkProgram>,
    root: ProcessKey,
    /// The terminal's own thread closes it, and nobody keeps it open longer than a listing takes.
    side: Weak<AtlasSide>,
    before_the_first_line: OnceLock<BeforeTheFirstLine>,
    /// A line went to the shell that the agent left behind.
    typed_since_the_agent: AtomicBool,
    /// What the program was last told its place is, which it draws for.
    size: Mutex<Size>,
    carried: Carried,
    handed_over: Option<HandedOver>,
}

impl Terminal {
    /// Its program ended: the last figures are told, and what it was handed is removed.
    fn finish(&self) {
        // Both may have come at once.
        if self.has_ended_agent() {
            self.agent_left();
        }
        if let Some(handed_over) = &self.handed_over {
            handed_over.finish();
        }
    }

    fn hooks(&self) -> Option<&HookDoor> {
        self.handed_over.as_ref()?.hooks()
    }

    const fn hand(&self) -> Hand<'_> {
        Hand {
            program: self.agent,
            carried: &self.carried,
            terminal: &self.side,
            size: &self.size,
        }
    }

    fn send(self: &Arc<Self>, hooks: &HookDoor, message: &OwnMessage) -> Result<Sent, NotTyped> {
        let later = Arc::downgrade(self);
        let is_clear = move || {
            let terminal = later.upgrade();
            terminal.is_some_and(|one| one.hand().drawn().look() == Look::EmptyLine)
        };
        hooks.send(message, &self.hand(), Box::new(is_clear))
    }

    /// An agent that was killed reports no end, and leaves its hook waiting.
    fn agent_left(&self) {
        if let Some(hooks) = self.hooks() {
            let status = match self.carried.flow().agent() {
                Some(Agent::Left(status)) => Some(status),
                _ => None,
            };
            hooks.agent_left(status);
        }
    }

    fn has_ended(&self) -> bool {
        self.carried.flow().life() == Life::Ended
    }

    fn has_ended_agent(&self) -> bool {
        matches!(self.carried.flow().agent(), Some(Agent::Left(_)))
    }

    /// Words of theirs stand in its input line, or something is open there that an end would close.
    fn has_the_person(&self) -> bool {
        matches!(self.hand().drawn().look(), Look::Words(_) | Look::Menu)
    }

    fn note_a_first_line(&self, text: &str) {
        if !text.contains(['\r', '\n']) {
            return;
        }
        if self.agent.is_some() {
            if self.has_ended_agent() {
                self.typed_since_the_agent.store(true, Ordering::Relaxed);
            }
            return;
        }
        if let Some(side) = self.side.upgrade() {
            self.before_the_first_line
                .get_or_init(|| BeforeTheFirstLine::now(&KernelProcesses, &side, self.root));
        }
    }

    /// The agent itself, for whoever lets nobody else in: its shell runs what stands in the person's own files too.
    fn agent_process(&self) -> Option<ProcessKey> {
        let runs = || self.carried.flow().agent() == Some(Agent::Running);
        if !runs() {
            return None;
        }
        let side = self.side.upgrade()?;
        let agent = put_in_front(&KernelProcesses, &side, self.root)?;
        runs().then_some(agent)
    }

    fn runs_beside_the_shell(&self) -> Option<bool> {
        if self.has_ended() {
            return Some(false);
        }
        let side = self.side.upgrade()?;
        let before = self.before_the_first_line.get();
        runs_beside_the_shell(&KernelProcesses, &side, self.root, before)
    }
}

/// A variable of the environment by which the line finds what it is handed.
type OfTheLine = (&'static str, OsString);

impl Terminals {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn find(&self, id: &str) -> Result<Arc<Terminal>, Refusal> {
        let held = self.held();
        let found = held.terminals.iter().find(|terminal| terminal.id == id);
        found.cloned().ok_or(Refusal::Unknown)
    }

    /// Starts `opening` in a terminal of its own and returns the terminal's id. Its output is held
    /// until a page [attaches](Self::attach).
    pub fn open(&self, opening: Opening) -> Result<String, Refusal> {
        #[cfg(any(test, feature = "test-hooks"))]
        if let Some(account) = &self.account {
            return self.open_as(account, opening);
        }
        let account = Account::of_this_person().ok_or_else(|| {
            Refusal::NotStarted(std::io::Error::other("this account has no record"))
        })?;
        self.open_as(&account, opening)
    }

    /// Opens in the home of `name`, so that a test reads no file of the person who runs it.
    #[cfg(any(test, feature = "test-hooks"))]
    pub fn for_account(name: &str, home: &Path, shell: &Path) -> Self {
        let account = Account {
            name: name.into(),
            home: home.to_path_buf(),
            shell: shell.to_path_buf(),
        };
        Self {
            account: Some(Arc::new(account)),
            ..Self::default()
        }
    }

    pub(crate) fn open_as(&self, account: &Account, opening: Opening) -> Result<String, Refusal> {
        let agent = opening.program.agent_command();
        {
            let mut held = self.once_not_on_hold(agent);
            let ended = |terminal: &&Arc<Terminal>| terminal.has_ended();
            let running = held.terminals.len() - held.terminals.iter().filter(ended).count();
            if held.is_over || running + held.starting.len() >= MOST_TERMINALS {
                return Err(Refusal::TooMany);
            }
            held.starting.push(agent);
        }
        let started = self.started(account, opening);
        let mut held = self.held();
        held.has_started(agent);
        self.may_start.notify_all();
        let terminal = started?;
        if held.is_over {
            drop(held);
            end_these(&[terminal]);
            return Err(Refusal::TooMany);
        }
        let id = terminal.id.clone();
        held.terminals.push(terminal);
        held.forget_the_oldest_ended();
        Ok(id)
    }

    fn started(&self, account: &Account, mut opening: Opening) -> Result<Arc<Terminal>, Refusal> {
        if !opening.folder.is_dir() {
            return Err(Refusal::NoFolder);
        }
        let mut environment = environment(account, &opening.folder, of_atlas);
        let marks = AgentMarks::new();
        let id = Uuid::new_v4().to_string();
        let handed_over = self.hands_over(account, &id, &mut opening)?;
        let (handed_over, of_the_line) = handed_over.unzip();
        let begins = match &opening.program {
            Program::Ruled(run) => Some(first_message(run)?),
            _ => None,
        };
        let (agent, shell, line) = match opening.program {
            Program::Shell => (None, account.shell.clone(), None),
            Program::Talk(program, start) => {
                let on = match opening.account {
                    Some(_) => OnAccount::OfTheList,
                    None => OnAccount::TheTerminals,
                };
                let told = agent_line(
                    &account.shell,
                    program,
                    &start,
                    on,
                    handed_over.is_some(),
                    &marks,
                )?;
                environment.extend(told.variable);
                environment.extend(of_the_line);
                (Some(program), told.shell, Some(told.line))
            }
            Program::Ruled(run) => {
                let told = ruled_line(&account.shell, &run, &marks)?;
                environment.extend(told.variable);
                environment.extend(of_the_line);
                (Some(run.program), told.shell, Some(told.line))
            }
        };
        environment.extend(account_variables(opening.account.as_ref(), line.is_some()));
        let arguments = line.as_ref().map(|line| ["-i", "-c", line].map(OsStr::new));
        let (carried, listener) =
            Carried::new(line.is_some().then_some(marks)).map_err(Refusal::NotStarted)?;
        let started = start(Start {
            program: &shell,
            called: login_name(&shell),
            arguments: arguments.into_iter().flatten().collect(),
            environment,
            folder: &opening.folder,
            size: opening.size,
        })
        .map_err(Refusal::NotStarted)?;
        // Not collected yet, so its number is its own whatever has become of it.
        let key = ProcessKey::of_child(&started.program)
            .map_err(|error| Refusal::NotStarted(std::io::Error::other(error.to_string())))?;
        let side = Arc::new(started.atlas_side);
        let terminal = Arc::new(Terminal {
            id,
            folder: opening.folder,
            agent,
            root: key,
            side: Arc::downgrade(&side),
            before_the_first_line: OnceLock::new(),
            typed_since_the_agent: AtomicBool::new(false),
            size: Mutex::new(opening.size),
            carried,
            handed_over,
        });
        let carrying = Arc::clone(&terminal);
        thread::Builder::new()
            .name("terminal".into())
            .spawn(move || {
                let after = After {
                    the_agent: || carrying.agent_left(),
                    the_program: || carrying.finish(),
                };
                carry(&carrying.carried, &listener, side, started.program, &after);
            })
            .map_err(Refusal::NotStarted)?;
        if let Some(first) = begins
            && let Err(error) = begins_ruled::watch(&terminal, first)
        {
            end_these(&[terminal]);
            return Err(Refusal::NotStarted(error));
        }
        Ok(terminal)
    }

    /// The files the agent of `opening` starts with, and what its line is told of them.
    fn hands_over(
        &self,
        account: &Account,
        id: &str,
        opening: &mut Opening,
    ) -> Result<Option<(HandedOver, OfTheLine)>, Refusal> {
        // Without it nothing is known of the plan and the conversation is on the terminal alone.
        Ok(match opening.program {
            Program::Shell => None,
            Program::Talk(program, ref start) => HandedOver::new(
                program,
                opening.status_line.as_ref(),
                opening.talk.take().map(|talk| {
                    let of = OfWhat {
                        program,
                        terminal: id.to_owned(),
                        work: WorkFolder::of(&opening.folder),
                        atlas_server: None,
                        first_message: start.message().map(str::to_owned),
                        first_written_by: None,
                        begins: None,
                        offers: Offers::AreLeftOut,
                        limit_of_talk: TurnLimit::Follows,
                        called_with: None,
                        judge: None,
                    };
                    |folder: &Path| self.hook_desk()?.open(folder, of, talk)
                }),
                opening.account.as_ref().map(|one| one.folder.as_path()),
                &account.home,
            )
            .ok(),
            // Its rules stand in what it is handed, so without that it does not start.
            Program::Ruled(ref run) => {
                let of = OfWhat::ruled(id, &opening.folder, run);
                let hear = |folder: &Path| {
                    let talk = opening.talk.take().ok_or(std::io::ErrorKind::NotFound)?;
                    self.hook_desk()?.open(folder, of, talk)
                };
                let line = opening.status_line.as_ref();
                let made = HandedOver::ruled(run, line, hear, &account.home);
                Some(made.map_err(Refusal::NotStarted)?)
            }
        })
    }

    /// Sends the terminal to `page`: what is held of it, then what it draws, then its end. A second
    /// page takes the place of the first. Returns the number to [detach](Self::detach) it by.
    pub fn attach(&self, id: &str, page: Page) -> Result<u32, Refusal> {
        let show = |flow: &mut crate::flow::Flow| flow.show_on(page, Instant::now());
        Ok(self.find(id)?.carried.change(show))
    }

    /// The size the program draws for, so that a page that comes draws what is held at that one: at
    /// another, a program that goes back over its own lines leaves them in pieces.
    pub fn size(&self, id: &str) -> Result<Size, Refusal> {
        Ok(*self
            .find(id)?
            .size
            .lock()
            .unwrap_or_else(PoisonError::into_inner))
    }

    /// The page of `attach` listens no more, and the program runs on without it. A page that was
    /// attached since stays.
    pub fn detach(&self, id: &str, attach: u32) -> Result<(), Refusal> {
        let leave = |flow: &mut crate::flow::Flow| flow.leave(attach);
        self.find(id)?.carried.change(leave);
        Ok(())
    }

    /// Types `text`, after all that was typed before. Never waits for the program.
    pub fn write(&self, id: &str, text: &str) -> Result<(), Refusal> {
        let terminal = self.find(id)?;
        terminal.note_a_first_line(text);
        let types = || terminal.carried.change(|flow| flow.type_in(text));
        match terminal.hooks() {
            Some(hooks) => hooks.passes(text, types),
            None => types(),
        }
    }

    /// Types `message` into the input line of the terminal's agent and enters it once it is seen to
    /// stand there. Waits up to two seconds for that, so not for a thread that draws.
    pub fn send(&self, id: &str, message: &OwnMessage) -> Result<Sent, NotTyped> {
        let terminal = self.find(id).map_err(|_| NotTyped::Gone)?;
        let hooks = terminal.hooks().ok_or(NotTyped::NotHeard)?;
        terminal.send(hooks, message)
    }

    /// Holds the terminal's agent to `limit`, for all it does from here on. `None` where nothing does.
    pub fn hold(&self, id: &str, limit: TurnLimit) -> Option<HeldFrom> {
        self.find(id).ok()?.hooks()?.hold(limit)
    }

    /// Has the terminal's agent stop its turn, by one Escape.
    pub fn stop(&self, id: &str) -> Result<(), NotTyped> {
        let terminal = self.find(id).map_err(|_| NotTyped::Gone)?;
        let hooks = terminal.hooks().ok_or(NotTyped::NotHeard)?;
        hooks.stop(&terminal.hand())
    }

    pub fn resize(&self, id: &str, size: Size) -> Result<(), Refusal> {
        // A pane that is folded away has no size, and its program keeps the last one.
        if size.cols == 0 || size.rows == 0 {
            return Ok(());
        }
        let terminal = self.find(id)?;
        *terminal.size.lock().unwrap_or_else(PoisonError::into_inner) = size;
        terminal.carried.change(|flow| flow.resize(size));
        Ok(())
    }

    /// The page has drawn `bytes` more of what it was sent.
    pub fn drawn(&self, id: &str, bytes: usize) -> Result<(), Refusal> {
        let confirm = |flow: &mut crate::flow::Flow| flow.confirm(bytes, Instant::now());
        self.find(id)?.carried.change(confirm);
        Ok(())
    }

    /// Ends the terminal and every program that started under it. Returns how many still run after
    /// [`END_LIMIT`]: a program may take its time, and none is killed. None when the system would
    /// not list them, so none was signalled and some may run.
    pub fn end(&self, id: &str) -> Result<Option<usize>, Refusal> {
        Ok(end_these(&[self.find(id)?]))
    }

    /// The shell of the terminal, under which everything in it runs. `None` where it has ended.
    pub fn shell_of(&self, id: &str) -> Option<ProcessKey> {
        let terminal = self.find(id).ok()?;
        (!terminal.has_ended()).then_some(terminal.root)
    }

    /// Ends the terminal of an agent that waits for a message, unless the person is at it: words of theirs
    /// stand in its input line, or something is open there that an end would close. Nor is it ended where
    /// `is_needed`. `ended` is told whether it did, later and on a thread of its own on which `is_needed` is
    /// asked as well, so whoever hears every terminal can ask for it.
    pub fn end_unless_in_use(
        &self,
        id: &str,
        is_needed: impl FnOnce() -> bool + Send + 'static,
        ended: impl FnOnce(bool) + Send + 'static,
    ) {
        let is_in_use = |terminal: &Terminal| {
            !terminal.has_ended() && (is_needed() || terminal.has_the_person())
        };
        self.end_later(id, is_in_use, ended);
    }

    /// The same whatever stands in the terminal, for one that nobody sees.
    pub fn end_unseen(&self, id: &str, ended: impl FnOnce(bool) + Send + 'static) {
        self.end_later(id, |_| false, ended);
    }

    fn end_later(
        &self,
        id: &str,
        is_in_use: impl FnOnce(&Terminal) -> bool + Send + 'static,
        ended: impl FnOnce(bool) + Send + 'static,
    ) {
        let Ok(terminal) = self.find(id) else {
            return ended(true);
        };
        let ended = Arc::new(Mutex::new(Some(ended)));
        let tell = {
            let ended = Arc::clone(&ended);
            move |has_ended| {
                let ended = ended.lock().unwrap_or_else(PoisonError::into_inner).take();
                if let Some(ended) = ended {
                    ended(has_ended);
                }
            }
        };
        let began = thread::Builder::new().name("idle terminal".into()).spawn({
            let tell = tell.clone();
            move || {
                let is_in_use = is_in_use(&terminal);
                if !is_in_use {
                    end_these(&[terminal]);
                }
                tell(!is_in_use);
            }
        });
        if began.is_err() {
            tell(false);
        }
    }

    /// Whether a program runs in a plain terminal beside the person's shell: in front, behind or
    /// paused. A shell they started inside it is one, as from here it looks like a script. None when
    /// it cannot be told. An agent's own terminal says no once it ended and nobody typed a line
    /// there since; what else it does is [`Listed::agent`]. A no is answered at once; anything else after [`PROMPT_LIMIT`], as a prompt may run a helper.
    pub fn runs_a_program(&self, id: &str) -> Result<Option<bool>, Refusal> {
        self.runs_a_program_for(id, PROMPT_LIMIT)
    }

    fn runs_a_program_for(&self, id: &str, limit: Duration) -> Result<Option<bool>, Refusal> {
        let terminal = self.find(id)?;
        if terminal.agent.is_some() {
            let is_left = terminal.has_ended_agent()
                && !terminal.typed_since_the_agent.load(Ordering::Relaxed);
            return Ok((is_left || terminal.has_ended()).then_some(false));
        }
        let until = Instant::now() + limit;
        // A loop may stand between two of its programs at any one look.
        let mut seen = None;
        loop {
            match terminal.runs_beside_the_shell() {
                Some(false) => return Ok(Some(false)),
                Some(true) => seen = Some(true),
                None => {}
            }
            if Instant::now() >= until {
                return Ok(seen);
            }
            thread::sleep(LOOK_GAP);
        }
    }

    /// The programs that run in this terminal now, by their numbers. Empty where Atlas cannot ask.
    pub fn programs_in(&self, id: &str) -> Vec<u32> {
        let terminal = self.find(id).ok();
        let programs = terminal.and_then(|one| {
            let side = one.side.upgrade()?;
            Some(programs_in(&KernelProcesses, &side, one.root))
        });
        programs.unwrap_or_default()
    }

    fn program_files_in(&self, id: &str) -> Vec<PathBuf> {
        let programs = self.programs_in(id).into_iter();
        let files = programs.filter_map(|pid| KernelProcesses.executable(pid));
        files.collect()
    }

    pub fn list(&self) -> Result<Vec<Listed>, Refusal> {
        let held = self.held();
        let listed = held.terminals.iter().map(|terminal| {
            // Taken once: a second lock in the same expression would wait for the first.
            let flow = terminal.carried.flow();
            Listed {
                id: terminal.id.clone(),
                kind: match terminal.agent {
                    Some(_) => Kind::Agent,
                    None => Kind::Shell,
                },
                state: if flow.life() == Life::Ended {
                    State::Ended
                } else {
                    State::Running
                },
                agent: flow.agent(),
                began_anew: flow.began_anew(),
                is_spare: flow.is_spare(),
            }
        });
        Ok(listed.collect())
    }

    /// Has the order carried out by the hook that asked, whichever terminal it is of. Waits a few
    /// seconds for a hook that does not read, so not for a thread that draws.
    pub fn answer<Noted>(&self, order: Order<Noted>) -> Arrived {
        let (Order::LetGo { right, .. } | Order::Refuse { right, .. }) = &order;
        let terminals = self.held().terminals.clone();
        let mut hooks = terminals.iter().filter_map(|one| one.hooks());
        let asks = hooks.find(|hooks| hooks.waits(right.ask()));
        asks.map_or(Arrived::NotTaken, |hooks| hooks.answer(order))
    }

    fn hook_desk(&self) -> std::io::Result<&HookDesk> {
        if self.hooks.get().is_none() {
            // Another start may have made one meanwhile, and that one stays.
            let _ = self.hooks.set(HookDesk::new()?);
        }
        self.hooks
            .get()
            .ok_or_else(|| std::io::ErrorKind::NotFound.into())
    }

    /// Tells each [`StatusLine::tell`](crate::StatusLine) what its agent said last of the plan. Returns
    /// the terminals of agents that never said a thing, as where hooks are switched off.
    pub fn hear_usage(&self) -> Vec<String> {
        let terminals = self.held().terminals.clone();
        let mut silent = Vec::new();
        for terminal in &terminals {
            let is_silent = match &terminal.handed_over {
                Some(handed_over) => {
                    handed_over.hear();
                    handed_over.is_silent()
                }
                None => terminal.agent.is_some(),
            };
            if is_silent {
                silent.push(terminal.id.clone());
            }
        }
        silent
    }

    /// Removes what a run of Atlas that was cut off left in the temporary folder.
    pub fn clear_what_a_crash_left() {
        clear_left(&std::env::temp_dir());
    }

    /// The window loads its page anew: every terminal runs on, and is held for the next page.
    pub fn detach_pages(&self) {
        for terminal in &self.held().terminals {
            terminal.carried.change(crate::flow::Flow::leave_the_page);
        }
    }

    /// Ends every terminal with the app, and lets none start after. Answers as
    /// [`Self::end`] does.
    pub fn end_all(&self) -> Option<usize> {
        let terminals = {
            let mut held = self.held();
            held.is_over = true;
            self.may_start.notify_all();
            std::mem::take(&mut held.terminals)
        };
        let still_run = end_these(&terminals);
        for terminal in terminals {
            terminal.finish();
            terminal.carried.change(crate::flow::Flow::dismiss);
        }
        still_run
    }
}

/// The first message of a run where that is typed once its hooks are heard.
fn first_message(run: &RuledRun) -> Result<Option<OwnMessage>, Refusal> {
    if !run.waits_to_be_heard() {
        return Ok(None);
    }
    let message = OwnMessage::new(run.message_id, &run.message);
    let message = message.map_err(|_| Refusal::MessageNotCarried)?;
    Ok(Some(message.held_to(run.limit).written_by(run.written_by)))
}

impl Held {
    fn forget_the_oldest_ended(&mut self) {
        let ended = self.terminals.iter().filter(|one| one.has_ended()).count();
        let mut too_many = ended.saturating_sub(MOST_ENDED);
        self.terminals.retain(|terminal| {
            let forgets = too_many > 0 && terminal.has_ended();
            if forgets {
                too_many -= 1;
                terminal.carried.change(crate::flow::Flow::dismiss);
            }
            !forgets
        });
    }
}

/// What Atlas itself has in a variable.
pub(crate) fn of_atlas(name: &str) -> Option<OsString> {
    std::env::var_os(name)
}

/// A shell whose name starts with `-` reads the person's login files, whichever shell it is.
pub(crate) fn login_name(shell: &Path) -> OsString {
    let mut name = OsString::from("-");
    name.push(shell.file_name().unwrap_or(shell.as_os_str()));
    name
}

/// The end rule for `terminals` together: what runs in them is listed, each terminal is closed, and
/// each program is told to end. Returns how many still run, or None when nobody can say.
fn end_these(terminals: &[Arc<Terminal>]) -> Option<usize> {
    let running: Vec<&Arc<Terminal>> = terminals.iter().filter(|one| !one.has_ended()).collect();
    if running.is_empty() {
        return Some(0);
    }
    let until = Instant::now() + END_LIMIT;
    let mut ending = Ending::default();
    // Without a listing the closed terminal still hangs up its shell, and nothing is signalled.
    let is_listed = find_what_runs_in(&running, &mut ending).is_ok();
    for terminal in &running {
        terminal.carried.change(crate::flow::Flow::close);
    }
    for terminal in &running {
        let left = until.saturating_duration_since(Instant::now());
        terminal.carried.wait_until_closed(left);
    }
    loop {
        let still_run = is_listed
            .then(|| ending.signal(&KernelProcesses, terminate).ok())
            .flatten();
        let have_ended = running.iter().all(|terminal| terminal.has_ended());
        if (have_ended && (still_run == Some(0) || !is_listed)) || Instant::now() >= until {
            return still_run;
        }
        thread::sleep(LOOK_GAP);
    }
}

fn find_what_runs_in(terminals: &[&Arc<Terminal>], ending: &mut Ending) -> Result<(), Unlisted> {
    // Kept open until all are listed, so each number is still that terminal's.
    let open: Vec<Option<Arc<AtlasSide>>> = terminals
        .iter()
        .map(|terminal| terminal.side.upgrade())
        .collect();
    let roots: Vec<Root> = terminals
        .iter()
        .zip(&open)
        .map(|(terminal, side)| Root {
            key: terminal.root,
            device: side.as_ref().map(|side| side.device),
        })
        .collect();
    ending.find(&KernelProcesses, &roots)
}

#[cfg(test)]
mod tests;
