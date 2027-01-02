//! The one thread of a terminal. It waits for the program and for Atlas at once, so a flood of
//! output holds back nothing that is typed, a full page holds back nothing but its own program, and
//! a quiet terminal costs no processor time.

use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::OwnedFd;
use std::process::Child;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use machine_calls::process_key::ProcessKey;
use machine_calls::signal::exit_uncollected;
use rustix::event::{PollFd, PollFlags, Timespec, poll};
use rustix::io::Errno;

use crate::agent_marks::AgentMarks;
use crate::flow::{Flow, Life, Turn};
use crate::opening::Agent;
use crate::pseudo_terminal::{AtlasSide, resize};

const READ_AT_ONCE: usize = 64 * 1024;

/// A program that closed its terminal and runs on is looked at this often. Nothing else is polled.
const LOOK_FOR_THE_EXIT: Duration = Duration::from_millis(50);

/// How long a close reads what the program drew before it. A flood never ends, and End waits for this.
const LAST_READ: Duration = Duration::from_millis(100);

/// What the commands and a terminal's thread share.
pub(crate) struct Carried {
    flow: Mutex<Flow>,
    /// Rung when a program's terminal is closed.
    closed: Condvar,
    bell: OwnedFd,
}

/// The end of the bell a terminal's thread listens at.
pub(crate) struct Listener(OwnedFd);

impl Carried {
    /// `marks` are those of Atlas's line, for a shell that was given one.
    pub(crate) fn new(marks: Option<AgentMarks>) -> io::Result<(Self, Listener)> {
        Self::with(Flow::with(marks))
    }

    pub(crate) fn with(flow: Flow) -> io::Result<(Self, Listener)> {
        let (heard, bell) = rustix::pipe::pipe()?;
        for end in [&heard, &bell] {
            rustix::io::fcntl_setfd(end, rustix::io::FdFlags::CLOEXEC)?;
            rustix::io::ioctl_fionbio(end, true)?;
        }
        let carried = Self {
            flow: Mutex::new(flow),
            closed: Condvar::new(),
            bell,
        };
        Ok((carried, Listener(heard)))
    }

    pub(crate) fn flow(&self) -> MutexGuard<'_, Flow> {
        self.flow.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Changes the flow and has the thread look at it.
    pub(crate) fn change<T>(&self, change: impl FnOnce(&mut Flow) -> T) -> T {
        let answer = change(&mut self.flow());
        // A bell that is full of rings was not heard yet, and one is enough.
        let _ = rustix::io::write(&self.bell, &[1]);
        answer
    }

    /// Waits until the program's terminal is closed, no longer than `limit`.
    pub(crate) fn wait_until_closed(&self, limit: Duration) {
        let is_open = |flow: &mut Flow| matches!(flow.life(), Life::Running | Life::Closing);
        drop(self.closed.wait_timeout_while(self.flow(), limit, is_open));
    }

    /// The thread reads the terminal no more, and whoever has it open may hand it to another program. No where
    /// that took longer than `limit`, or the program ended.
    pub(crate) fn leaves(&self, limit: Duration) -> bool {
        if !self.change(Flow::leaves) {
            return false;
        }
        let is_leaving = |flow: &mut Flow| flow.life() == Life::Leaving;
        let waited = self
            .closed
            .wait_timeout_while(self.flow(), limit, is_leaving);
        let (flow, _) = waited.unwrap_or_else(PoisonError::into_inner);
        flow.life() == Life::Left
    }

    fn changed_life(&self, change: impl FnOnce(&mut Flow)) {
        change(&mut self.flow());
        self.closed.notify_all();
    }
}

/// What a terminal's thread does once something ended.
pub(crate) struct After<Agent, Program> {
    /// The agent left the person in the shell. Called for each output from then on.
    pub(crate) the_agent: Agent,
    /// Before the end is told.
    pub(crate) the_program: Program,
}

/// The first program of a terminal.
pub(crate) enum Carries {
    Started(Child),
    /// An Atlas before this started it, and the system tells its end to another one.
    Found(ProcessKey),
}

impl Carries {
    fn has_exited(&self) -> bool {
        match self {
            Self::Started(program) => !matches!(exit_uncollected(program), Ok(None)),
            Self::Found(program) => !program.is_running(),
        }
    }

    fn collect(self) {
        if let Self::Started(mut program) = self {
            let _ = program.wait();
        }
    }
}

/// Carries a terminal's output, input and end until nobody will ask for it again, or another program has it.
pub(crate) fn carry(
    carried: &Carried,
    listener: &Listener,
    atlas_side: Arc<AtlasSide>,
    program: Carries,
    after: &After<impl Fn(), impl Fn()>,
) {
    let mut terminal = Some(atlas_side);
    let exit = exit_of(&program);
    let mut program = Some(program);
    let mut buffer = vec![0; READ_AT_ONCE];
    loop {
        let turn = carried.flow().turn(Instant::now());
        if let (Some(terminal), Some(size)) = (&terminal, turn.resize) {
            let _ = resize(&terminal.file, size);
        }
        if let Some(message) = turn.message {
            if !(message.page)(message.bytes) {
                carried.flow().leave(message.attach);
            }
            continue;
        }
        if turn.life == Life::Leaving {
            drop(terminal);
            return carried.changed_life(Flow::has_left);
        }
        if turn.life == Life::Closing {
            if let Some(terminal) = terminal.take() {
                read_the_rest(&terminal.file, carried, &mut buffer, LAST_READ);
            }
            carried.changed_life(Flow::has_closed);
            continue;
        }
        if terminal.is_none()
            && let Some(ended) = program.take_if(|program| program.has_exited())
        {
            ended.collect();
            buffer = Vec::new();
            (after.the_program)();
            carried.changed_life(Flow::has_ended);
            continue;
        }
        if turn.is_dismissed && program.is_none() {
            return;
        }
        let next_look = match (&terminal, &program) {
            (None, Some(_)) => Some(LOOK_FOR_THE_EXIT),
            _ => turn.next_look,
        };
        let Ok(happened) = wait(
            listener,
            terminal.as_deref(),
            exit.as_ref(),
            &turn,
            next_look,
        ) else {
            continue;
        };
        let Some(AtlasSide { file, .. }) = terminal.as_deref() else {
            continue;
        };
        match happened.typing {
            Typing::NotNow => {}
            Typing::Taken => type_into(file, carried),
            Typing::ReadByNobody => carried.flow().forget_input(),
        }
        if happened.has_exited {
            read_the_rest(file, carried, &mut buffer, LAST_READ);
            terminal = None;
            carried.changed_life(Flow::has_closed);
        } else if happened.readable {
            let left = read_from(file, carried, &mut buffer);
            let agent = carried.flow().agent();
            if matches!(agent, Some(Agent::Left(_))) {
                (after.the_agent)();
            }
            if left == Left::Closed {
                terminal = None;
                carried.changed_life(Flow::has_closed);
            }
        }
    }
}

/// What is readable once `program` has ended. macOS closes a terminal with its first program. Linux keeps
/// it for as long as anything has it open, so a server left behind would hold the ended shell's terminal;
/// a kernel before 5.3 tells no exit this way, and there it does.
#[cfg(target_os = "linux")]
fn exit_of(program: &Carries) -> Option<OwnedFd> {
    let number = match program {
        Carries::Started(program) => rustix::process::Pid::from_child(program),
        Carries::Found(key) => rustix::process::Pid::from_raw(key.pid().cast_signed())?,
    };
    let exit = rustix::process::pidfd_open(number, rustix::process::PidfdFlags::empty()).ok()?;
    // Opened before this look, so it is of the program itself and of no later one with its number.
    let is_its_own = matches!(program, Carries::Started(_)) || !program.has_exited();
    is_its_own.then_some(exit)
}

#[cfg(not(target_os = "linux"))]
const fn exit_of(_program: &Carries) -> Option<OwnedFd> {
    None
}

#[derive(Default)]
struct Happened {
    readable: bool,
    typing: Typing,
    has_exited: bool,
}

/// What becomes of the text that waits to be typed.
#[derive(Default)]
enum Typing {
    #[default]
    NotNow,
    Taken,
    /// No program has the terminal open. Writing would tell it on macOS alone: Linux says that the text
    /// is taken later.
    ReadByNobody,
}

fn wait(
    Listener(heard): &Listener,
    terminal: Option<&AtlasSide>,
    exit: Option<&OwnedFd>,
    turn: &Turn,
    next_look: Option<Duration>,
) -> io::Result<Happened> {
    let limit = next_look.map(|look| Timespec {
        tv_sec: look.as_secs().cast_signed(),
        tv_nsec: look.subsec_nanos().into(),
    });
    let mut wanted = PollFlags::empty();
    wanted.set(PollFlags::IN, turn.reads);
    wanted.set(PollFlags::OUT, turn.has_input);
    let mut sources = vec![PollFd::new(heard, PollFlags::IN)];
    // A closed terminal is told whatever is asked, so one that is not to be read is left out.
    sources.extend(
        terminal
            .filter(|_| !wanted.is_empty())
            .map(|terminal| PollFd::new(&terminal.file, wanted)),
    );
    let of_the_exit = sources.len();
    // With a full page the end waits, as what was drawn before it does.
    let looks_for_the_exit = terminal.is_some() && turn.reads;
    sources.extend(
        exit.filter(|_| looks_for_the_exit)
            .map(|exit| PollFd::new(exit, PollFlags::IN)),
    );
    match poll(&mut sources, limit.as_ref()) {
        Ok(_) | Err(Errno::INTR) => {}
        Err(error) => return Err(error.into()),
    }
    let told = |index: usize| {
        sources
            .get(index)
            .map_or(PollFlags::empty(), PollFd::revents)
    };
    if !told(0).is_empty() {
        let mut rings = [0; 256];
        while rustix::io::read(heard, &mut rings).is_ok_and(|read| read == rings.len()) {}
    }
    let of_the_terminal = if of_the_exit > 1 {
        told(1)
    } else {
        PollFlags::empty()
    };
    let is_over = of_the_terminal.intersects(PollFlags::HUP | PollFlags::ERR);
    Ok(Happened {
        readable: turn.reads && (is_over || of_the_terminal.contains(PollFlags::IN)),
        typing: match turn.has_input {
            true if is_over => Typing::ReadByNobody,
            true if of_the_terminal.contains(PollFlags::OUT) => Typing::Taken,
            _ => Typing::NotNow,
        },
        has_exited: !told(of_the_exit).is_empty(),
    })
}

/// The program may have drawn what a slow page kept waiting, a mark of Atlas's line among it.
fn read_the_rest(terminal: &File, carried: &Carried, buffer: &mut [u8], limit: Duration) {
    let until = Instant::now() + limit;
    while read_from(terminal, carried, buffer) == Left::More {
        if Instant::now() >= until {
            carried.flow().leaves_output_unread();
            return;
        }
    }
}

/// What is left to read after a read.
#[derive(PartialEq, Eq)]
enum Left {
    /// The buffer was full.
    More,
    Nothing,
    /// The program's terminal is closed.
    Closed,
}

/// Reads what the program drew, no more than a page may wait for. What is read is held before the flow is
/// free again, so whoever has the flow and finds nothing to read knows all that was drawn.
fn read_from(mut terminal: &File, carried: &Carried, buffer: &mut [u8]) -> Left {
    let mut flow = carried.flow();
    let mut filled = 0;
    let left = loop {
        let Some(room) = buffer.get_mut(filled..).filter(|room| !room.is_empty()) else {
            break Left::More;
        };
        match terminal.read(room) {
            Ok(0) => break Left::Closed,
            Ok(read) => filled += read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => break Left::Nothing,
            Err(_) => break Left::Closed,
        }
    };
    flow.drew(buffer.get(..filled).unwrap_or_default());
    left
}

fn type_into(mut terminal: &File, carried: &Carried) {
    let mut flow = carried.flow();
    while !flow.input().is_empty() {
        match terminal.write(flow.input()) {
            Ok(taken) if taken > 0 => flow.has_taken(taken),
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => return,
            // Nothing will read it: the program closed its terminal.
            Ok(_) | Err(_) => flow.forget_input(),
        }
    }
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;
    use std::thread;

    use super::*;
    use crate::Size;
    use crate::pseudo_terminal::{Start, start};

    /// How the agent stands when `close` comes before anything of `line` was read.
    fn unread(
        line: impl FnOnce(&AgentMarks) -> String,
        close: impl FnOnce(&Carried, &Listener, AtlasSide, Child),
    ) -> Option<Agent> {
        let folder = tempfile::tempdir().unwrap();
        let marks = AgentMarks::new();
        let line = format!("{}; : > drawn; exec sleep 60", line(&marks));
        let started = start(Start {
            program: Path::new("/bin/bash"),
            called: "bash".into(),
            arguments: ["-c", &line].map(AsRef::as_ref).into(),
            environment: vec![("PATH", "/usr/bin:/bin".into())],
            folder: folder.path(),
            size: Size { cols: 80, rows: 24 },
        })
        .unwrap();
        let limit = Instant::now() + Duration::from_secs(20);
        while fs::metadata(folder.path().join("drawn")).is_err() {
            assert!(Instant::now() < limit, "nothing was drawn");
            thread::sleep(Duration::from_millis(5));
        }
        let (carried, listener) = Carried::new(Some(marks)).unwrap();
        close(&carried, &listener, started.atlas_side, started.program);
        carried.flow().agent()
    }

    #[test]
    fn what_was_drawn_before_a_close_is_read() {
        let closed = |line: fn(&AgentMarks) -> String| {
            unread(line, |carried, listener, side, program| {
                carried.flow().close();
                carried.flow().dismiss();
                let nothing = || {};
                let after = After {
                    the_agent: nothing,
                    the_program: nothing,
                };
                let program = Carries::Started(program);
                carry(carried, listener, Arc::new(side), program, &after);
            })
        };
        assert_eq!(closed(AgentMarks::runs), Some(Agent::Running));
        assert_eq!(closed(|marks| marks.left("0")), Some(Agent::Left(0)));
        assert_eq!(closed(|_| "echo hello".into()), Some(Agent::Starting));
    }

    #[test]
    fn output_left_unread_at_the_limit_never_says_that_nothing_was_started() {
        let read_for = |limit| {
            unread(
                |_| "echo a line that is longer than one read".into(),
                |carried, _, side, mut program| {
                    read_the_rest(&side.file, carried, &mut [0; 16], limit);
                    drop(side);
                    program.wait().unwrap();
                },
            )
        };
        assert_eq!(read_for(Duration::ZERO), Some(Agent::Running));
        assert_eq!(read_for(Duration::from_secs(20)), Some(Agent::Starting));
    }
}
