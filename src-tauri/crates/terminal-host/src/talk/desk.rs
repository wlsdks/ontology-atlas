//! Where the hooks of every terminal are heard: one thread for all of them, which rests while nobody
//! reports.
//!
//! Whenever this end closes without an answer, a hook that asks ends and says nothing, and its question
//! goes on standing on the terminal.

mod typing;

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read as _, Write as _};
use std::net::Shutdown;
use std::os::fd::AsFd as _;
use std::os::unix::fs::OpenOptionsExt as _;
use std::os::unix::net::{UnixListener, UnixStream};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::{ItemKey, Order, SaidAt, Sending, WhyMissed};
use rustix::event::{PollFd, PollFlags, Timespec, poll};
use serde_json::{Map, Value};
use uuid::Uuid;

use super::hook::{NOT_HEARD, SHELL, SOCKET, hooks};
use super::report::{Named, Report, Request};
use super::request::AnswerForm;
use super::runner::{Reply, Runner, Stands, Waits};
use super::steps::OfRun;
use crate::opening::{Arrived, HearsTalk};
use crate::work_folder::WorkFolder;
pub(crate) use typing::Hand;
use typing::{LineWatch, Typing};

/// Two hooks that run at once may connect in either order. The time each began at sorts them, once both
/// are here.
const HELD_FOR_AN_EARLIER_ONE: Duration = Duration::from_millis(50);
/// And no longer than this for one that is on its way, however many are.
const HELD_AT_MOST: Duration = Duration::from_secs(1);
/// A hook has its report as it connects, so one that is silent has none.
const SILENT_FOR: Duration = Duration::from_secs(1);
const REPORTED_BY: Duration = Duration::from_secs(5);
const TAKEN_BY: Duration = Duration::from_secs(5);
/// A file that is written whole stands in its report.
const LONGEST_REPORT: usize = 8 * 1024 * 1024;
/// Of every terminal together, until they are told. One more is let go, and shows as a gap.
const REPORTS_BYTES: usize = 32 * 1024 * 1024;
/// What a report takes beside its text.
const HELD_FOR_ONE: usize = 256;
/// Of one terminal at once. More wait at the socket, for a second at most.
const MOST_COMING: usize = 64;
/// Of one terminal. Claude Code asks for a few at once at most, as for two web pages.
const MOST_ASKS: usize = 16;
const READ_AT_ONCE: usize = 64 * 1024;
const LONGEST_MISSED: u64 = 64 * 1024;
const AFTER_A_FAILURE: Duration = Duration::from_millis(200);
/// A terminal that faults its reader once more is heard no longer.
const MOST_FAULTS: usize = 8;

/// Of which run the hooks report.
pub(crate) struct OfWhat {
    /// The id of its terminal.
    pub(crate) terminal: String,
    pub(crate) work: WorkFolder,
    /// The name of Atlas's own server in this run, if it was handed one.
    pub(crate) atlas_server: Option<String>,
    /// The message Claude Code is started with.
    pub(crate) first_message: Option<String>,
}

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
        let hooks = hooks(folder).ok_or(io::ErrorKind::InvalidFilename)?;
        let listener = UnixListener::bind(folder.join(SOCKET))?;
        listener.set_nonblocking(true)?;
        talk.opened(&of.terminal);
        let hook_door = HookDoor {
            door: Arc::default(),
            shared: Arc::clone(&self.shared),
            hooks,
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
            folder: of.work,
            atlas_server: of.atlas_server,
        };
        to_do.opened.push(Listening {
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
#[derive(Default)]
struct Door {
    /// Whoever takes one out answers it, so it is answered once.
    waiting: Vec<Asking>,
    /// When the person last typed or clicked in the terminal, or its agent left. It answers there every
    /// question whose hook began before, and not all of those are heard by then.
    touched: Option<SaidAt>,
    typing: Typing,
    news: News,
    end: Option<End>,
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
    end: Option<End>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum End {
    AgentLeft,
    Closed,
}

impl Door {
    /// Something was pressed in the terminal.
    fn touch(&mut self) {
        self.touched = Some(SaidAt::from(SystemTime::now()));
    }
}

/// The hooks of one terminal, which holds it as long as itself, and with it its conversation.
pub(crate) struct HookDoor {
    door: Arc<Mutex<Door>>,
    shared: Arc<Shared>,
    hooks: Map<String, Value>,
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
        let line = asking.form.line(&order);
        let until = Instant::now() + TAKEN_BY;
        let sent = line.and_then(|line| write_by(until, &asking.connection, line.as_bytes()));
        let _ = asking.connection.shutdown(Shutdown::Both);
        let (reply, arrived) = match sent {
            Some(()) => (reply, Arrived::Sent),
            None => (Reply::NotTaken, Arrived::NotTaken),
        };
        locked(&self.door).news.replied.push((asking.id, reply));
        self.shared.wake();
        arrived
    }

    fn take(&self, ask: &ItemKey) -> Option<Asking> {
        let mut door = locked(&self.door);
        let place = door.waiting.iter().position(|one| one.id == *ask)?;
        Some(door.waiting.remove(place))
    }

    /// The person goes on in the terminal, where Claude Code takes the answer and leaves the hook
    /// waiting: nothing here could tell that it was given. One that still reports is left as well.
    pub(crate) fn leave_to_the_terminal(&self) {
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
    pub(crate) fn agent_left(&self) {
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
        self.leave_to_the_terminal();
        self.shared.wake();
    }
}

impl Drop for HookDoor {
    fn drop(&mut self) {
        self.close();
        self.talk.forgotten(&self.terminal);
    }
}

/// A report that is on its way.
struct Coming {
    connection: UnixStream,
    since: Instant,
    /// When a byte of it last came.
    spoke: Instant,
    head: Option<Head>,
    /// What came after the head.
    written: Vec<u8>,
}

#[derive(Debug, Clone, Copy)]
struct Head {
    way: Way,
    at: SaidAt,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Way {
    Says,
    Asks,
}

struct Held {
    at: SaidAt,
    /// When all of it was here.
    since: Instant,
    what: Come,
}

/// As it was written, and read only as it is told: what is read can take many times the room.
enum Come {
    Report(Vec<u8>),
    /// With the connection its answer goes to.
    Ask(Vec<u8>, UnixStream),
    Missed(WhyMissed),
}

/// What the thread reads with, and how much of all reports is held as it does.
struct Reading {
    room: Vec<u8>,
    held: usize,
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
                Come::Missed(_) => 0,
            }
    }
}

enum Progress {
    More,
    Whole(Come),
}

impl Coming {
    fn new(connection: UnixStream) -> io::Result<Self> {
        connection.set_nonblocking(true)?;
        let since = Instant::now();
        Ok(Self {
            connection,
            since,
            spoke: since,
            head: None,
            written: Vec::new(),
        })
    }

    fn read_on(&mut self, reading: &mut Reading) -> Progress {
        loop {
            match (&self.connection).read(&mut reading.room) {
                Ok(0) => return Progress::Whole(Come::Missed(WhyMissed::Lost)),
                Ok(many) => {
                    self.spoke = Instant::now();
                    reading.held += many;
                    self.written.extend(reading.room.iter().take(many));
                }
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => return Progress::More,
                Err(_) => return Progress::Whole(Come::Missed(WhyMissed::Lost)),
            }
            if self.head.is_none()
                && let Some(end) = self.written.iter().position(|byte| *byte == b'\n')
            {
                let head: Vec<u8> = self.written.drain(..=end).collect();
                self.head = Head::read(&head);
            }
            if self.written.last() == Some(&0) {
                self.written.pop();
                return Progress::Whole(self.come());
            }
            if self.written.len() > LONGEST_REPORT || reading.held > REPORTS_BYTES {
                reading.held -= self.written.len().min(reading.held);
                return Progress::Whole(Come::Missed(WhyMissed::Lost));
            }
        }
    }

    fn come(&mut self) -> Come {
        let written = std::mem::take(&mut self.written);
        let is_asked = self.head.is_some_and(|head| head.way == Way::Asks);
        match self.connection.try_clone() {
            Ok(connection) if is_asked => Come::Ask(written, connection),
            _ => Come::Report(written),
        }
    }

    fn is_over(&self, now: Instant) -> bool {
        self.spoke + SILENT_FOR <= now || self.since + REPORTED_BY <= now
    }

    fn bytes(&self) -> usize {
        HELD_FOR_ONE + self.written.len()
    }

    fn at(&self) -> SaidAt {
        self.head
            .map_or_else(|| SaidAt::from(SystemTime::now()), |head| head.at)
    }
}

impl Head {
    fn read(line: &[u8]) -> Option<Self> {
        let line = str::from_utf8(line).ok()?.trim_end();
        let (way, at) = line.split_once(' ')?;
        let way = match way {
            "says" => Way::Says,
            "asks" => Way::Asks,
            _ => return None,
        };
        let at = read_time(at)?;
        Some(Self { way, at })
    }
}

/// Seconds since 1970 with a fraction, behind a point or, in some languages, a comma.
fn read_time(text: &str) -> Option<SaidAt> {
    let (seconds, fraction) = text.split_once(['.', ','])?;
    let seconds: u64 = seconds.parse().ok()?;
    let micros: u64 = format!("{fraction:0<6}").get(..6)?.parse().ok()?;
    let all = seconds.checked_mul(1_000_000)?.checked_add(micros)?;
    Some(SaidAt::epoch_micros(all))
}

/// One terminal as the thread hears it.
struct Listening {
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
    /// How often hearing it was cut off by a fault of Atlas.
    faults: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stays {
    Yes,
    No,
}

impl Listening {
    /// A fault ends the hearing of this moment, and of no other terminal. What was lost shows as a gap.
    fn hear_whatever_comes(&mut self, reading: &mut Reading) -> Stays {
        if let Ok(stays) = catch_unwind(AssertUnwindSafe(|| self.hear(reading))) {
            return stays;
        }
        self.faults += 1;
        self.held.push(Held {
            at: SaidAt::from(SystemTime::now()),
            since: Instant::now(),
            what: Come::Missed(WhyMissed::Lost),
        });
        if self.faults <= MOST_FAULTS {
            return Stays::Yes;
        }
        let mut door = locked(&self.door);
        door.typing.is_heard_no_more();
        door.waiting.clear();
        Stays::No
    }

    /// Takes in what is there now, without a wait, and tells what is due.
    fn hear(&mut self, reading: &mut Reading) -> Stays {
        let news = std::mem::take(&mut locked(&self.door).news);
        self.accept();
        self.read_on(reading);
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
                Ok((connection, _)) => self.coming.extend(Coming::new(connection)),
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
                self.runner.named(at, Named::read(written));
            }
            match what {
                Come::Report(written) => match Report::read(&written) {
                    Some(report) => self.runner.hear(at, report),
                    None => self.runner.missed(at, WhyMissed::Unreadable),
                },
                Come::Ask(written, connection) => match Report::read(&written) {
                    Some(Report::PermissionRequest(request)) => self.ask(at, request, connection),
                    Some(report) => self.runner.hear(at, report),
                    None => self.runner.missed(at, WhyMissed::Unreadable),
                },
                Come::Missed(why) => self.runner.missed(at, why),
            }
        }
    }

    fn ask(&mut self, at: SaidAt, request: Request, connection: UnixStream) {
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
        let coming = coming.map(|one| (one.spoke + SILENT_FOR).min(one.since + REPORTED_BY));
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

/// Says that nobody hears any more, whatever ended the thread, so the next terminal starts another.
struct IsHeard<'a>(&'a Shared);

impl Drop for IsHeard<'_> {
    fn drop(&mut self) {
        self.0.to_do().is_heard = false;
    }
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
                let left = until.checked_duration_since(Instant::now())?;
                let left = Timespec::try_from(left).ok()?;
                let mut room = [PollFd::new(hook, PollFlags::OUT)];
                let _ = poll(&mut room, Some(&left));
            }
            Err(_) => return None,
        }
    }
    Some(())
}

#[cfg(test)]
mod tests;
