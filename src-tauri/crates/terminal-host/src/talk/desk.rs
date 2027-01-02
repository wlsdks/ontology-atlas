//! Where the hooks of every terminal are heard: one thread for all of them, which rests while nobody
//! reports.
//!
//! Whenever this end closes without an answer, a hook that asks ends and says nothing, and its question
//! goes on standing on the terminal.

mod calls;
mod coming;
mod faults;
mod following;
pub(super) mod held_to;
mod keeping;
mod limits;
mod of_what;
mod reading_back;
mod turns_told;
mod typing;

use std::fs;
use std::io::{self, Read as _};
use std::net::Shutdown;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::program::{IsJudged, Report, Request, TalkProgram};
use agent_talk::{
    FirstQuestion, ItemKey, Order, SaidAt, Sending, TurnUndo, WhyHeldBack, WhyMissed, WriteNote,
};
use serde_json::{Map, Value};
use uuid::Uuid;

use super::answer_form::AnswerForm;
use super::channel::{Connection, Listener, Sources, Wakes, accept, listen_in, write_by};
use super::hook::{NOT_HEARD, Reporter, hooks};
use super::runner::{Reply, Runner, Stands, Waits};
use super::steps::OfRun;
use crate::opening::{Arrived, HearsTalk};
use crate::own_folder::open_as_it_stands;
use calls::{Calls, for_the_agent};
use coming::{Come, Coming, HELD_FOR_ONE, Progress, Reading, Way, read_time};
use faults::IsHeard;
use following::Followed;
use keeping::Keeper;
use limits::Limits;
pub(crate) use of_what::OfWhat;
use turns_told::TurnsTold;
pub(crate) use typing::Hand;
#[cfg(all(test, unix))]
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
    wakes: Wakes,
}

impl Shared {
    fn to_do(&self) -> MutexGuard<'_, ToDo> {
        self.to_do.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn wake(&self) {
        self.wakes.wake();
    }
}

impl HookDesk {
    pub(crate) fn new() -> io::Result<Self> {
        Ok(Self {
            shared: Arc::new(Shared {
                to_do: Mutex::default(),
                wakes: Wakes::new()?,
            }),
        })
    }

    /// `folder` is the terminal's own, which only this account can open.
    pub(crate) fn open(
        &self,
        folder: &Path,
        reporter: &Reporter,
        of: OfWhat,
        talk: Arc<dyn HearsTalk>,
    ) -> io::Result<HookDoor> {
        let judging = match &of.judge {
            None => IsJudged::No,
            Some(judge) if judge.may_hold_back() => IsJudged::Yes,
            Some(_) => IsJudged::WaitsAlone,
        };
        let hooks = hooks(of.program, reporter, folder, judging);
        let hooks = hooks.ok_or(io::ErrorKind::InvalidFilename)?;
        let hears = Arc::clone(&self.shared);
        let listener = listen_in(folder, Arc::new(move || hears.wake()))?;
        let limits = Limits::of(of.program, of.limit_of_talk, of.called_with);
        let first = of.first_message.as_deref().zip(of.first_written_by);
        let turns = TurnsTold::to(of.judge.clone(), first);
        let door = Arc::new(Mutex::new(Door::with(limits, turns)));
        locked(&door).mark_limits(folder)?;
        let tells = Tells {
            door: Arc::clone(&door),
            shared: Arc::clone(&self.shared),
        };
        let calls = of.judge.map(|judge| Calls::start(of.program, judge, tells));
        let calls = calls.transpose()?;
        locked(&door).keeper = calls.as_ref().and_then(Calls::keeper).cloned();
        talk.opened(&of.terminal);
        let hook_door = HookDoor {
            program: of.program,
            door,
            is_judged: judging == IsJudged::Yes,
            shared: Arc::clone(&self.shared),
            hooks,
            folder: folder.to_path_buf(),
            terminal: of.terminal.clone(),
            talk: Arc::clone(&talk),
            passing: Mutex::default(),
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
        let mut runner = Runner::new(run, of.first_message, SaidAt::from(SystemTime::now()));
        runner.goes_on_from(of.before);
        let listening = Listening {
            program: of.program,
            listener,
            folder: folder.to_path_buf(),
            terminal: of.terminal,
            runner,
            talk,
            looks_at: Some(Instant::now()),
            door: Arc::clone(&hook_door.door),
            coming: Vec::new(),
            held: Vec::new(),
            asking: Vec::new(),
            line_watch: None,
            looks_at_line: None,
            calls,
            record: None,
            faults: 0,
        };
        listening.tell_how_it_stands();
        to_do.opened.push(listening);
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
    connection: Connection,
}

/// What the thread and whoever answers or types share of one terminal.
struct Door {
    /// Whoever takes one out answers it, so it is answered once.
    waiting: Vec<Asking>,
    /// When the person last typed or clicked in the terminal, or its agent left. It answers there every
    /// question whose hook began before, and not all of those are heard by then.
    touched: Option<SaidAt>,
    typing: Typing,
    limits: Limits,
    turns: TurnsTold,
    /// Whether the file of the limits is there, once it was looked at.
    is_marked: Option<bool>,
    news: News,
    end: Option<End>,
    /// The status its agent left with.
    left_with: Option<u8>,
    /// Of a run whose changes are kept, until it ends.
    keeper: Option<Keeper>,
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
    /// The same of a program that tells nothing before a message.
    AtItsLine,
    AsksFirst(Option<FirstQuestion>),
    /// A question or a menu stands in its terminal, which an earlier Atlas may have been told of.
    Asks,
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
    fn with(limits: Limits, turns: TurnsTold) -> Self {
        Self {
            waiting: Vec::new(),
            touched: None,
            typing: Typing::default(),
            limits,
            turns,
            is_marked: None,
            news: News::default(),
            end: None,
            left_with: None,
            keeper: None,
        }
    }

    /// Something was pressed in the terminal.
    fn touch(&mut self) {
        self.touched = Some(SaidAt::from(SystemTime::now()));
    }
}

/// The hooks of one terminal, which holds it as long as itself, and with it its conversation.
pub(crate) struct HookDoor {
    program: &'static dyn TalkProgram,
    door: Arc<Mutex<Door>>,
    /// Whether anything holds a call back.
    is_judged: bool,
    shared: Arc<Shared>,
    hooks: Map<String, Value>,
    /// The terminal's own.
    folder: PathBuf,
    terminal: String,
    talk: Arc<dyn HearsTalk>,
    /// Held while something typed is on its way to the program.
    passing: Mutex<()>,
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
    pub(crate) fn answer<Noted>(&self, order: Order<Noted>) -> Arrived {
        let is_a_yes = matches!(order, Order::LetGo { .. });
        let order = self.unless_all_is_refused(order);
        let (ask, reply) = match &order {
            Order::LetGo { right, .. } => (right.ask(), Reply::LetGo),
            Order::Refuse { right, .. } => (right.ask(), Reply::Refused),
        };
        let Some(asking) = self.take(ask) else {
            return Arrived::NotTaken;
        };
        let line = asking.form.line(self.program, &order);
        if let (Some(_), Reply::LetGo, Some(call)) = (&line, reply, &asking.form.call) {
            let judge = locked(&self.door).turns.judge();
            if let Some(judge) = judge {
                judge.is_let_go(call);
            }
        }
        let keeper = locked(&self.door).keeper.clone();
        let kept = keeper.as_ref().zip(asking.form.asked.clone());
        if let (Some(_), Reply::LetGo, Some((keeper, call))) = (&line, reply, &kept) {
            keeper.is_let_go(call);
        }
        let until = Instant::now() + TAKEN_BY;
        let sent = line.and_then(|line| write_by(until, &asking.connection, line.as_bytes()));
        let _ = asking.connection.shutdown(Shutdown::Both);
        let (reply, arrived) = match sent {
            Some(()) => (reply, Arrived::Sent),
            None => (Reply::NotTaken, Arrived::NotTaken),
        };
        match (reply, kept) {
            (Reply::Refused, Some((keeper, call))) => keeper.never_ran(call),
            // The agent goes on with its question in the terminal.
            (Reply::NotTaken, Some((keeper, call))) => keeper.asks(Some(call)),
            _ => {}
        }
        let mut door = locked(&self.door);
        door.news.replied.push((asking.id, reply));
        if arrived == Arrived::Sent {
            door.typing.is_answered_from_here();
        }
        drop(door);
        self.shared.wake();
        match reply {
            Reply::Refused if is_a_yes => Arrived::NotTaken,
            _ => arrived,
        }
    }

    /// The question may have stood on the screen since before every call was refused.
    fn unless_all_is_refused<Noted>(&self, order: Order<Noted>) -> Order<Noted> {
        let judge = locked(&self.door).turns.judge();
        match (order, judge.and_then(|judge| judge.refuses_all())) {
            (Order::LetGo { right, .. }, Some(why)) => Order::Refuse {
                right,
                reason: for_the_agent(&why),
            },
            (order, _) => order,
        }
    }

    fn take(&self, ask: &ItemKey) -> Option<Asking> {
        let mut door = locked(&self.door);
        let place = door.waiting.iter().position(|one| one.id == *ask)?;
        Some(door.waiting.remove(place))
    }

    /// The person goes on in the terminal, where the agent takes the answer and leaves the hook
    /// waiting: nothing here could tell that it was given. One that still reports is left as well.
    pub(crate) fn leave_to_the_terminal(&self) {
        self.leave();
    }

    /// Of an agent that began before this Atlas.
    #[cfg(unix)]
    pub(crate) fn a_question_stands(&self) {
        let now = SaidAt::from(SystemTime::now());
        locked(&self.door).news.told.push((now, Told::Asks));
        self.shared.wake();
    }

    fn leave(&self) {
        let left = {
            let mut door = locked(&self.door);
            door.touch();
            let left = std::mem::take(&mut door.waiting);
            let ids = left.iter().map(|one| one.id.clone());
            door.news.left_to_the_terminal.extend(ids);
            left
        };
        if left.is_empty() {
            return;
        }
        for asking in left {
            let _ = asking.connection.shutdown(Shutdown::Both);
        }
        self.shared.wake();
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
            door.keeper = None;
            door.turns.the_run_ended();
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
                Come::Recorded(report) => following::bytes(report),
                Come::Told(_) | Come::Missed(_) | Come::NotSeen(_) | Come::AskNotSeen => 0,
            }
    }
}

/// One terminal as the thread hears it.
struct Listening {
    program: &'static dyn TalkProgram,
    listener: Listener,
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
    asking: Vec<(ItemKey, Connection)>,
    line_watch: Option<LineWatch>,
    /// When the input line is looked at again, after a key of the person's.
    looks_at_line: Option<Instant>,
    /// Of a run whose calls are judged.
    calls: Option<Calls>,
    /// Where the program tells some of it there alone.
    record: Option<Followed>,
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
        self.read_the_record(news.end);
        self.tell_what_is_due(news.end);
        if news.end.is_some() {
            // It may be named only now.
            self.read_the_record(news.end);
            self.tell_what_is_due(news.end);
            self.leaves(now);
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
            match accept(&self.listener) {
                Ok(connection) => self.coming.push(Coming::new(self.program, connection)),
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
        let latest = due.iter().map(|held| held.at).max();
        let is_before = |held: &mut Held| Some(held.at) <= latest;
        due.extend(self.held.extract_if(.., is_before));
        due.sort_by_key(|held| held.at);
        if locked(&self.door).touched.is_some() {
            self.runner.typed_in_the_terminal();
        }
        for Held { at, what, .. } in due {
            if let Come::Report(written) | Come::Ask(written, _) = &what {
                let named = self.program.named(written);
                self.follow(at, named.session.as_ref());
                self.runner.named(at, named);
            }
            match what {
                Come::Report(written) => match self.program.report(&written) {
                    Some(Report::Asks(request)) => {
                        self.keeper_hears_of(&request);
                        self.runner.hear(at, Report::Asks(request));
                    }
                    Some(report) => {
                        if matches!(report, Report::Ends) {
                            self.leaves(at);
                        }
                        self.runner.hear(at, report);
                    }
                    None => self.runner.missed(at, WhyMissed::Unreadable),
                },
                Come::Ask(written, connection) => match self.program.report(&written) {
                    Some(Report::Asks(request)) => self.ask(at, request, connection),
                    Some(report) => self.runner.hear(at, report),
                    None => self.ask_not_seen(at),
                },
                Come::Recorded(report) => self.runner.hear(at, *report),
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
                Come::Told(Told::AtItsLine) => self.runner.at_its_line(at),
                Come::Told(Told::AsksFirst(asks)) => self.runner.asks_first(at, asks),
                Come::Told(Told::Asks) => self.runner.hear(at, Report::AsksInTheTerminal),
                Come::Missed(why) => self.runner.missed(at, why),
            }
        }
    }

    /// What the person writes until they answer is not the agent's.
    fn keeper_hears_of(&self, request: &Request) {
        if let Some(keeper) = self.calls.as_ref().and_then(Calls::keeper) {
            keeper.asks(self.runner.call_asked_for(request));
        }
    }

    fn ask(&mut self, at: SaidAt, request: Request, connection: Connection) {
        self.keeper_hears_of(&request);
        let id = ItemKey::new(Uuid::new_v4().to_string());
        // Held until the question stands among those that wait, so a key comes before it or after it.
        let mut door = locked(&self.door);
        let is_taken = self.asking.len() < MOST_ASKS
            && request.by.agent_id.is_none()
            && door.touched < Some(at);
        let ours = connection.try_clone().ok().filter(|_| is_taken);
        let Some(ours) = ours else {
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
        }
    }

    fn ask_not_seen(&mut self, at: SaidAt) {
        if let Some(keeper) = self.calls.as_ref().and_then(Calls::keeper) {
            keeper.asks(None);
        }
        self.runner.ask_not_seen(at);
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
        let looks = looks.chain(self.looks_at_the_record());
        held.chain(coming).chain(looks).min()
    }

    fn bytes(&self) -> usize {
        let coming = self.coming.iter().map(Coming::bytes);
        let held = self.held.iter().map(Held::bytes);
        coming.chain(held).sum()
    }

    fn sources<'a>(&'a self, sources: &mut Sources<'a>) {
        if self.coming.len() < MOST_COMING {
            sources.listener(&self.listener);
        }
        let coming = self.coming.iter().map(|one| &one.connection);
        let asking = self.asking.iter().map(|(_, one)| one);
        coming.chain(asking).for_each(|one| sources.connection(one));
    }
}

/// A program in the terminal may have put anything there, a pipe that never ends among it.
fn read_missed(file: &Path) -> String {
    let mut times = String::new();
    if let Ok(opened) = open_as_it_stands(file) {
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
        shared.wakes.is_awake(&mut reading.room);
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
        let mut sources = Sources::default();
        for door in &doors {
            door.sources(&mut sources);
        }
        if shared.wakes.wait(sources, wait).is_err() {
            thread::sleep(AFTER_A_FAILURE);
        }
    }
}

#[cfg(test)]
#[cfg(unix)]
mod judging_tests;
#[cfg(test)]
#[cfg(unix)]
mod tests;
