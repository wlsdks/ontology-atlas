//! Where the hooks of every terminal are heard: one thread for all of them, which rests while nobody
//! reports.
//!
//! Whenever this end closes without an answer, a hook that asks ends and says nothing, and its question
//! goes on standing on the terminal.

mod calls;
mod coming;
mod faults;
mod held_to;
mod keeping;
mod limits;
mod of_what;
mod reading_back;
mod typing;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read as _, Write as _};
use std::net::Shutdown;
use std::os::fd::AsFd as _;
use std::os::unix::fs::OpenOptionsExt as _;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::program::{IsJudged, Report, Request, TalkProgram};
use agent_talk::{ItemKey, Order, SaidAt, Sending, TurnUndo, WhyHeldBack, WhyMissed, WriteNote};
use rustix::event::{PollFd, PollFlags, Timespec, poll};
use serde_json::{Map, Value};
use uuid::Uuid;

use super::answer_form::AnswerForm;
use super::hook::{NOT_HEARD, SHELL, SOCKET, hooks};
use super::runner::{Reply, Runner, Stands, Waits};
use super::steps::OfRun;
use crate::judging::AskedOf;
use crate::opening::{Arrived, HearsTalk};
use calls::Calls;
use coming::{Come, Coming, HELD_FOR_ONE, Progress, Reading, Way, read_time};
use faults::IsHeard;
use limits::Limits;
pub(crate) use of_what::OfWhat;
pub(crate) use typing::Hand;
#[cfg(test)]
pub(crate) use typing::STANDS_FOR;
use typing::{LineWatch, Typing};

/// Two hooks that run at once may connect in either order. The time each began at sorts them, once both
/// are here.
const HELD_FOR_AN_EARLIER_ONE: Duration = Duration::from_millis(50);
/// And no longer than this for one that is on its way, however many are.
const HELD_AT_MOST: Duration = Duration::from_secs(1);
const TAKEN_BY: Duration = Duration::from_secs(5);
/// Of one terminal at once. More wait at the socket, for a second at most.
const MOST_COMING: usize = 64;
/// Of one terminal. An agent asks for a few at once at most, as for two web pages.
const MOST_ASKS: usize = 16;
const READ_AT_ONCE: usize = 64 * 1024;
const LONGEST_MISSED: u64 = 64 * 1024;
const AFTER_A_FAILURE: Duration = Duration::from_millis(200);

/// Ends its thread as it is dropped.
pub(crate) struct HookDesk {
    shared: Arc<Shared>,
}

#[derive(Default)]
struct ToDo {
    opened: Vec<Listening>,
    is_heard: bool,
    is_over: bool,
}

struct Shared {
    to_do: Mutex<ToDo>,
    /// A byte into it wakes the thread.
    wake: UnixStream,
    woken: UnixStream,
}

impl Shared {
    fn to_do(&self) -> MutexGuard<'_, ToDo> {
        self.to_do.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn wake(&self) {
        // Full, it wakes the thread as well.
        let _ = (&self.wake).write(&[0]);
    }
}

impl HookDesk {
    pub(crate) fn new() -> io::Result<Self> {
        let (wake, woken) = UnixStream::pair()?;
        wake.set_nonblocking(true)?;
        woken.set_nonblocking(true)?;
        Ok(Self {
            shared: Arc::new(Shared {
                to_do: Mutex::default(),
                wake,
                woken,
            }),
        })
    }

    /// `folder` is the terminal's own, which only this account can open. An error as well where the
    /// computer has no zsh, as many of Linux: a hook that cannot start would be told to the person as
    /// one that failed.
    pub(crate) fn open(
        &self,
        folder: &Path,
        of: OfWhat,
        talk: Arc<dyn HearsTalk>,
    ) -> io::Result<HookDoor> {
        fs::metadata(SHELL)?;
        let judging = if of.judge.is_some() {
            IsJudged::Yes
        } else {
            IsJudged::No
        };
        let hooks = hooks(of.program, folder, judging).ok_or(io::ErrorKind::InvalidFilename)?;
        let listener = UnixListener::bind(folder.join(SOCKET))?;
        listener.set_nonblocking(true)?;
        let limits = Limits::of(of.program, of.limit_of_talk);
        let door = Arc::new(Mutex::new(Door::with(limits)));
        locked(&door).mark_limits(folder)?;
        let tells = Tells {
            door: Arc::clone(&door),
            shared: Arc::clone(&self.shared),
        };
        let calls = of.judge.map(|judge| Calls::start(of.program, judge, tells));
        let calls = calls.transpose()?;
        talk.opened(&of.terminal);
        let hook_door = HookDoor {
            program: of.program,
            door,
            keeper: calls.as_ref().and_then(Calls::keeper).cloned(),
            is_judged: calls.is_some(),
            shared: Arc::clone(&self.shared),
            hooks,
            folder: folder.to_path_buf(),
            terminal: of.terminal.clone(),
            talk: Arc::clone(&talk),
        };
        let mut to_do = self.shared.to_do();
        if !to_do.is_heard {
            let shared = Arc::clone(&self.shared);
            thread::Builder::new()
                .name("agent hooks".into())
                .spawn(move || listen(&shared))?;
            to_do.is_heard = true;
        }
        let run = OfRun {
            program: of.program,
            folder: of.work,
            atlas_server: of.atlas_server,
            begins: of.begins,
            offers: of.offers,
        };
        to_do.opened.push(Listening {
            program: of.program,
            listener,
            folder: folder.to_path_buf(),
            terminal: of.terminal,
            runner: Runner::new(run, of.first_message),
            talk,
            looks_at: None,
            door: Arc::clone(&hook_door.door),
            coming: Vec::new(),
            held: Vec::new(),
            asking: Vec::new(),
            line_watch: None,
            looks_at_line: None,
            calls,
            faults: 0,
        });
        drop(to_do);
        self.shared.wake();
        Ok(hook_door)
    }
}

impl Drop for HookDesk {
    fn drop(&mut self) {
        self.shared.to_do().is_over = true;
        self.shared.wake();
    }
}

/// A question whose hook waits for the answer.
struct Asking {
    id: ItemKey,
    form: AnswerForm,
    /// The same connection as the one the thread listens on.
    connection: UnixStream,
}

/// What the thread and whoever answers or types share of one terminal.
struct Door {
    /// Whoever takes one out answers it, so it is answered once.
    waiting: Vec<Asking>,
    /// The questions that stand in the terminal alone, until the person's next key there.
    asked_there: Vec<ItemKey>,
    /// When the person last typed or clicked in the terminal, or its agent left. It answers there every
    /// question whose hook began before, and not all of those are heard by then.
    touched: Option<SaidAt>,
    typing: Typing,
    limits: Limits,
    /// Whether the file of the limits is there, once it was looked at.
    is_marked: Option<bool>,
    news: News,
    end: Option<End>,
    /// The status its agent left with.
    left_with: Option<u8>,
}

/// What the thread has not taken yet.
#[derive(Default)]
struct News {
    replied: Vec<(ItemKey, Reply)>,
    left_to_the_terminal: Vec<ItemKey>,
    sending: Vec<(ItemKey, Sending)>,
    /// To see when the words that were left in the input line are gone.
    line_watch: Option<LineWatch>,
    has_typed: bool,
    is_stopped: bool,
    told: Vec<(SaidAt, Told)>,
    end: Option<End>,
}

/// What is told of something that a report told of before, as of the same moment.
enum Told {
    Judged {
        call: ItemKey,
        held_back: Option<WhyHeldBack>,
        notes: Vec<WriteNote>,
    },
    Undo(TurnUndo),
    /// Its agent stands at its input line, and no hook told a thing.
    Nothing,
}

/// For another thread, to have the one that hears every terminal tell it.
#[derive(Clone)]
struct Tells {
    door: Arc<Mutex<Door>>,
    shared: Arc<Shared>,
}

impl Tells {
    fn tell(&self, at: SaidAt, told: Told) {
        locked(&self.door).news.told.push((at, told));
        self.shared.wake();
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum End {
    AgentLeft,
    Closed,
}

impl Door {
    fn with(limits: Limits) -> Self {
        Self {
            waiting: Vec::new(),
            asked_there: Vec::new(),
            touched: None,
            typing: Typing::default(),
            limits,
            is_marked: None,
            news: News::default(),
            end: None,
            left_with: None,
        }
    }

    /// Something was pressed in the terminal.
    fn touch(&mut self) {
        self.touched = Some(SaidAt::from(SystemTime::now()));
    }

    fn is_asked_there(&mut self, question: ItemKey) {
        self.asked_there.push(question);
        let over = self.asked_there.len().saturating_sub(MOST_ASKS);
        self.asked_there.drain(..over);
    }
}

/// The hooks of one terminal, which holds it as long as itself, and with it its conversation.
pub(crate) struct HookDoor {
    program: &'static dyn TalkProgram,
    door: Arc<Mutex<Door>>,
    keeper: Option<keeping::Keeper>,
    /// Whether anything holds a call back.
    is_judged: bool,
    shared: Arc<Shared>,
    hooks: Map<String, Value>,
    /// The terminal's own.
    folder: PathBuf,
    terminal: String,
    talk: Arc<dyn HearsTalk>,
}

fn locked(door: &Mutex<Door>) -> MutexGuard<'_, Door> {
    door.lock().unwrap_or_else(PoisonError::into_inner)
}

impl HookDoor {
    /// The `hooks` of the settings file for the run.
    pub(crate) const fn hooks(&self) -> &Map<String, Value> {
        &self.hooks
    }

    /// Waits up to [`TAKEN_BY`] for a hook that does not read, so no thread that draws may call it. The
    /// order is used up, and with it the right to answer and the proof that a leave was noted.
    #[expect(
        clippy::needless_pass_by_value,
        reason = "an order is carried out once"
    )]
    pub(crate) fn answer<Noted>(&self, order: Order<Noted>) -> Arrived {
        let (ask, reply) = match &order {
            Order::LetGo { right, .. } => (right.ask(), Reply::LetGo),
            Order::Refuse { right, .. } => (right.ask(), Reply::Refused),
        };
        let Some(asking) = self.take(ask) else {
            return Arrived::NotTaken;
        };
        let line = asking.form.line(self.program, &order);
        if let (Order::LetGo { .. }, Some(keeper)) = (&order, &self.keeper) {
            keeper.before_they_are_let_go(vec![asking.id.clone()]);
        }
        let until = Instant::now() + TAKEN_BY;
        let sent = line.and_then(|line| write_by(until, &asking.connection, line.as_bytes()));
        let _ = asking.connection.shutdown(Shutdown::Both);
        let (reply, arrived) = match sent {
            Some(()) => (reply, Arrived::Sent),
            None => (Reply::NotTaken, Arrived::NotTaken),
        };
        if let (Reply::Refused, Some(keeper)) = (reply, &self.keeper) {
            keeper.is_refused(asking.id.clone());
        }
        let mut door = locked(&self.door);
        if reply == Reply::NotTaken {
            door.is_asked_there(asking.id.clone());
        }
        door.news.replied.push((asking.id, reply));
        drop(door);
        self.shared.wake();
        arrived
    }

    fn take(&self, ask: &ItemKey) -> Option<Asking> {
        let mut door = locked(&self.door);
        let place = door.waiting.iter().position(|one| one.id == *ask)?;
        Some(door.waiting.remove(place))
    }

    /// The person goes on in the terminal, where the agent takes the answer and leaves the hook
    /// waiting: nothing here could tell that it was given. One that still reports is left as well.
    pub(crate) fn leave_to_the_terminal(&self) {
        let questions = self.leave();
        if let Some(keeper) = &self.keeper {
            keeper.before_they_are_let_go(questions);
        }
    }

    /// Returns the questions that the person may answer there with their next key.
    fn leave(&self) -> Vec<ItemKey> {
        let (left, mut questions) = {
            let mut door = locked(&self.door);
            door.touch();
            let left = std::mem::take(&mut door.waiting);
            let ids = left.iter().map(|one| one.id.clone());
            door.news.left_to_the_terminal.extend(ids);
            (left, std::mem::take(&mut door.asked_there))
        };
        if left.is_empty() {
            return questions;
        }
        for asking in left {
            let _ = asking.connection.shutdown(Shutdown::Both);
            questions.push(asking.id);
        }
        self.shared.wake();
        questions
    }

    pub(crate) fn waits(&self, ask: &ItemKey) -> bool {
        let door = locked(&self.door);
        door.waiting.iter().any(|one| one.id == *ask)
    }

    /// The program ended, whether it reported that or not. Said again, it is told once.
    pub(crate) fn agent_left(&self, status: Option<u8>) {
        locked(&self.door).left_with = status;
        self.end(End::AgentLeft);
    }

    /// What was reported before is still told, and then that the agent is gone.
    pub(crate) fn close(&self) {
        self.end(End::Closed);
    }

    fn end(&self, end: End) {
        {
            let mut door = locked(&self.door);
            if door.end >= Some(end) {
                return;
            }
            door.end = Some(end);
            door.news.end = Some(end);
        }
        self.leave();
        self.shared.wake();
    }
}

impl Drop for HookDoor {
    fn drop(&mut self) {
        self.close();
        self.talk.forgotten(&self.terminal);
    }
}

struct Held {
    at: SaidAt,
    /// When all of it was here.
    since: Instant,
    what: Come,
}

impl Held {
    /// One that began before it may be on its way, and is waited for a second at most.
    fn due_at(&self, first_coming: Option<SaidAt>) -> Instant {
        let is_next = first_coming.is_none_or(|coming| self.at <= coming);
        let holds_for = if is_next {
            HELD_FOR_AN_EARLIER_ONE
        } else {
            HELD_AT_MOST
        };
        self.since + holds_for
    }

    fn bytes(&self) -> usize {
        HELD_FOR_ONE
            + match &self.what {
                Come::Report(written) | Come::Ask(written, _) => written.len(),
                Come::Told(_) | Come::Missed(_) | Come::NotSeen(_) | Come::AskNotSeen => 0,
            }
    }
}

/// One terminal as the thread hears it.
struct Listening {
    program: &'static dyn TalkProgram,
    listener: UnixListener,
    folder: PathBuf,
    terminal: String,
    runner: Runner,
    talk: Arc<dyn HearsTalk>,
    /// When the conversation wants to be called again.
    looks_at: Option<Instant>,
    door: Arc<Mutex<Door>>,
    coming: Vec<Coming>,
    held: Vec<Held>,
    /// The connection of each question that waits, to hear its hook end.
    asking: Vec<(ItemKey, UnixStream)>,
    line_watch: Option<LineWatch>,
    /// When the input line is looked at again, after a key of the person's.
    looks_at_line: Option<Instant>,
    /// Of a run whose calls are judged.
    calls: Option<Calls>,
    /// How often hearing it was cut off by a fault of Atlas.
    faults: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stays {
    Yes,
    No,
}

impl Listening {
    /// Takes in what is there now, without a wait, and tells what is due.
    fn hear(&mut self, reading: &mut Reading) -> Stays {
        let news = std::mem::take(&mut locked(&self.door).news);
        self.accept();
        self.read_on(reading);
        let since = Instant::now();
        let told = news.told.into_iter().map(|(at, told)| Held {
            at,
            since,
            what: Come::Told(told),
        });
        self.held.extend(told);
        let now = SaidAt::from(SystemTime::now());
        self.hear_what_was_typed(now, news.sending, news.is_stopped);
        self.watch_the_line(now, news.line_watch, news.has_typed);
        for (ask, reply) in news.replied {
            self.runner.answered(now, &ask, reply);
        }
        let left = news.left_to_the_terminal;
        self.runner.left_to_the_terminal(now, &left);
        self.hear_hooks_that_ended(now);
        self.tell_what_is_due(news.end);
        if news.end.is_some() {
            let left_with = locked(&self.door).left_with;
            self.runner.not_begun(now, left_with);
            self.runner.gone(now);
        }
        self.end_hooks_of_what_is_over();
        self.tell_how_it_stands();
        let clock = Instant::now();
        let said = self.runner.said();
        if !said.is_empty() || self.looks_at.is_some_and(|at| at <= clock) {
            self.looks_at = self.talk.hear(&self.terminal, said, clock);
        }
        if news.end == Some(End::Closed) {
            Stays::No
        } else {
            Stays::Yes
        }
    }

    fn accept(&mut self) {
        while self.coming.len() < MOST_COMING {
            match self.listener.accept() {
                Ok((connection, _)) => self.coming.extend(Coming::new(self.program, connection)),
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => return,
                // As where every file number of Atlas is taken: the same would come at once again.
                Err(_) => return thread::sleep(AFTER_A_FAILURE),
            }
        }
    }

    fn read_on(&mut self, reading: &mut Reading) {
        for mut coming in std::mem::take(&mut self.coming) {
            let what = match coming.read_on(reading) {
                Progress::More if !coming.is_over(Instant::now()) => {
                    self.coming.push(coming);
                    continue;
                }
                Progress::More => Come::Missed(WhyMissed::Lost),
                Progress::Whole(what) => what,
            };
            let is_asked = coming.head.is_some_and(|head| head.way == Way::Asks);
            let what = match what {
                Come::Missed(_) | Come::NotSeen(_) if is_asked => Come::AskNotSeen,
                what => what,
            };
            let what = match coming.head {
                Some(head) => self.arrived(head, what, &coming.connection),
                None => what,
            };
            self.held.push(Held {
                at: coming.at(),
                since: Instant::now(),
                what,
            });
        }
    }

    /// Its question was answered where the agent asks, so nobody may answer it here any more.
    fn end_hooks_of_what_is_over(&mut self) {
        for id in self.runner.withdrawn() {
            let mut door = locked(&self.door);
            let over = door.waiting.extract_if(.., |one| one.id == id).next();
            drop(door);
            if let Some(over) = over {
                let _ = over.connection.shutdown(Shutdown::Both);
            }
        }
    }

    fn hear_hooks_that_ended(&mut self, now: SaidAt) {
        let ended = self.asking.extract_if(.., |(_, connection)| {
            let read = (&*connection).read(&mut [0]);
            !matches!(read, Err(error) if error.kind() == io::ErrorKind::WouldBlock)
        });
        for (id, _) in ended.collect::<Vec<_>>() {
            let mut door = locked(&self.door);
            let waited = door.waiting.extract_if(.., |one| one.id == id).count();
            drop(door);
            // Whoever took it out before tells how it ended.
            if waited > 0 {
                self.runner.taken_back(now, &id);
            }
        }
    }

    fn first_coming(&self) -> Option<SaidAt> {
        let heads = self.coming.iter().filter_map(|one| one.head);
        heads.map(|head| head.at).min()
    }

    fn tell_what_is_due(&mut self, end: Option<End>) {
        let clock = Instant::now();
        let first_coming = self.first_coming();
        let is_due = |held: &mut Held| end.is_some() || held.due_at(first_coming) <= clock;
        let mut due: Vec<Held> = self.held.extract_if(.., is_due).collect();
        if !due.is_empty() || end.is_some() {
            due.extend(self.missed(clock));
        }
        due.sort_by_key(|held| held.at);
        for Held { at, what, .. } in due {
            if let Come::Report(written) | Come::Ask(written, _) = &what {
                self.runner.named(at, self.program.named(written));
            }
            match what {
                Come::Report(written) => match self.program.report(&written) {
                    Some(Report::Asks(request)) => {
                        let question = ItemKey::new(Uuid::new_v4().to_string());
                        self.keeper_hears_of(&question, &request);
                        locked(&self.door).is_asked_there(question);
                        self.runner.hear(at, Report::Asks(request));
                    }
                    Some(report) => self.runner.hear(at, report),
                    None => self.runner.missed(at, WhyMissed::Unreadable),
                },
                Come::Ask(written, connection) => match self.program.report(&written) {
                    Some(Report::Asks(request)) => self.ask(at, request, connection),
                    Some(report) => self.runner.hear(at, report),
                    None => self.ask_not_seen(at),
                },
                Come::AskNotSeen => self.ask_not_seen(at),
                Come::NotSeen(Some(call)) => self.runner.hear(at, Report::CallBegins(*call)),
                Come::NotSeen(None) => self.runner.missed(at, WhyMissed::Unreadable),
                Come::Told(Told::Judged {
                    call,
                    held_back,
                    notes,
                }) => self.runner.judged(at, &call, held_back, notes),
                Come::Told(Told::Undo(undo)) => self.runner.undo(at, undo),
                Come::Told(Told::Nothing) => self.runner.tells_nothing(at),
                Come::Missed(why) => self.runner.missed(at, why),
            }
        }
    }

    fn ask(&mut self, at: SaidAt, request: Request, connection: UnixStream) {
        let id = ItemKey::new(Uuid::new_v4().to_string());
        self.keeper_hears_of(&id, &request);
        // Held until the question stands among those that wait, so a key comes before it or after it.
        let mut door = locked(&self.door);
        let is_taken = self.asking.len() < MOST_ASKS
            && request.by.agent_id.is_none()
            && door.touched < Some(at);
        let ours = connection.try_clone().ok().filter(|_| is_taken);
        let Some(ours) = ours else {
            door.is_asked_there(id.clone());
            self.runner.ask(at, id, request, Waits::InTheTerminal);
            return;
        };
        if let Some(form) = self.runner.ask(at, id.clone(), request, Waits::ForUs) {
            self.asking.push((id.clone(), ours));
            door.waiting.push(Asking {
                id,
                form,
                connection,
            });
        } else {
            door.is_asked_there(id);
        }
    }

    fn ask_not_seen(&mut self, at: SaidAt) {
        let question = ItemKey::new(Uuid::new_v4().to_string());
        if let Some(keeper) = self.keeper() {
            keeper.is_asked(question.clone(), AskedOf::NotKnown);
        }
        locked(&self.door).is_asked_there(question);
        self.runner.ask_not_seen(at);
    }

    fn keeper(&self) -> Option<&keeping::Keeper> {
        self.calls.as_ref().and_then(Calls::keeper)
    }

    /// Before anybody can answer it.
    fn keeper_hears_of(&self, question: &ItemKey, request: &Request) {
        if let Some(keeper) = self.keeper() {
            keeper.is_asked(question.clone(), self.runner.calls_asked_for(request));
        }
    }

    /// What the hooks noted themselves, as they could not reach this end.
    fn missed(&self, clock: Instant) -> Vec<Held> {
        let file = self.folder.join(NOT_HEARD);
        let times = read_missed(&file);
        if times.is_empty() {
            return Vec::new();
        }
        let _ = fs::remove_file(&file);
        let times = times.lines().filter_map(read_time);
        let missed = times.map(|at| Held {
            at,
            since: clock,
            what: Come::Missed(WhyMissed::Lost),
        });
        missed.collect()
    }

    /// When there is something to do though nobody reports.
    fn next(&self) -> Option<Instant> {
        let first_coming = self.first_coming();
        let held = self.held.iter().map(|held| held.due_at(first_coming));
        let coming = self.coming.iter();
        let coming = coming.map(Coming::over_at);
        let looks = self.looks_at.into_iter().chain(self.looks_at_line);
        held.chain(coming).chain(looks).min()
    }

    fn bytes(&self) -> usize {
        let coming = self.coming.iter().map(Coming::bytes);
        let held = self.held.iter().map(Held::bytes);
        coming.chain(held).sum()
    }

    fn sources<'a>(&'a self, sources: &mut Vec<PollFd<'a>>) {
        if self.coming.len() < MOST_COMING {
            sources.push(PollFd::new(&self.listener, PollFlags::IN));
        }
        let coming = self.coming.iter().map(|one| one.connection.as_fd());
        let asking = self.asking.iter().map(|(_, one)| one.as_fd());
        let connections = coming.chain(asking);
        sources.extend(connections.map(|one| PollFd::from_borrowed_fd(one, PollFlags::IN)));
    }
}

/// A program in the terminal may have put anything there, a pipe that never ends among it.
fn read_missed(file: &Path) -> String {
    let mut options = OpenOptions::new();
    let flags = rustix::fs::OFlags::NOFOLLOW | rustix::fs::OFlags::NONBLOCK;
    options.custom_flags(flags.bits().cast_signed());
    let mut times = String::new();
    let opened: io::Result<File> = options.read(true).open(file);
    if let Ok(opened) = opened {
        let _ = opened.take(LONGEST_MISSED).read_to_string(&mut times);
    }
    times
}

fn listen(shared: &Shared) {
    let _is_heard = IsHeard(shared);
    let mut doors: Vec<Listening> = Vec::new();
    let mut reading = Reading {
        room: vec![0; READ_AT_ONCE],
        held: 0,
    };
    loop {
        let _ = (&shared.woken).read(&mut reading.room);
        {
            let mut to_do = shared.to_do();
            if to_do.is_over {
                return;
            }
            doors.append(&mut to_do.opened);
        }
        reading.held = doors.iter().map(Listening::bytes).sum();
        doors.retain_mut(|door| door.hear_whatever_comes(&mut reading) == Stays::Yes);
        let now = Instant::now();
        let next = doors.iter().filter_map(Listening::next).min();
        let wait = next.map(|next| next.saturating_duration_since(now));
        let wait = wait.and_then(|wait| Timespec::try_from(wait).ok());
        let mut sources = vec![PollFd::new(&shared.woken, PollFlags::IN)];
        for door in &doors {
            door.sources(&mut sources);
        }
        if poll(&mut sources, wait.as_ref()).is_err() {
            thread::sleep(AFTER_A_FAILURE);
        }
    }
}

/// Writes all of `line`, or none of it counts: a hook prints a whole line alone.
fn write_by(until: Instant, mut hook: &UnixStream, line: &[u8]) -> Option<()> {
    let mut rest = line;
    while !rest.is_empty() {
        match hook.write(rest) {
            Ok(0) => return None,
            Ok(taken) => rest = rest.get(taken..)?,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                waits_for(hook, PollFlags::OUT, until)?;
            }
            Err(_) => return None,
        }
    }
    Some(())
}

/// None once it is `until`.
fn waits_for(hook: &UnixStream, what: PollFlags, until: Instant) -> Option<()> {
    let left = until.checked_duration_since(Instant::now())?;
    let left = Timespec::try_from(left).ok()?;
    let _ = poll(&mut [PollFd::new(hook, what)], Some(&left));
    Some(())
}

#[cfg(test)]
mod judging_tests;
#[cfg(test)]
mod tests;
