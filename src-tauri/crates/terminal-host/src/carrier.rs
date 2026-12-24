//! The one thread of a terminal. It waits for the program and for Atlas at once, so a flood of
//! output holds back nothing that is typed, a full page holds back nothing but its own program, and
//! a quiet terminal costs no processor time.

use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::OwnedFd;
use std::process::Child;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use machine_calls::signal::exit_uncollected;
use rustix::event::{PollFd, PollFlags, Timespec, poll};
use rustix::io::Errno;

use crate::agent_marks::AgentMarks;
use crate::flow::{Flow, Life, Turn};
use crate::pseudo_terminal::{AtlasSide, resize};

const READ_AT_ONCE: usize = 64 * 1024;

/// A program that closed its terminal and runs on is looked at this often. Nothing else is polled.
const LOOK_FOR_THE_EXIT: Duration = Duration::from_millis(50);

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
        let (heard, bell) = rustix::pipe::pipe()?;
        for end in [&heard, &bell] {
            rustix::io::fcntl_setfd(end, rustix::io::FdFlags::CLOEXEC)?;
            rustix::io::ioctl_fionbio(end, true)?;
        }
        let carried = Self {
            flow: Mutex::new(Flow::with(marks)),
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

    fn changed_life(&self, change: impl FnOnce(&mut Flow)) {
        change(&mut self.flow());
        self.closed.notify_all();
    }
}

/// Carries a terminal's output, input and end until nobody will ask for it again.
pub(crate) fn carry(
    carried: &Carried,
    listener: &Listener,
    atlas_side: Arc<AtlasSide>,
    program: Child,
) {
    let mut terminal = Some(atlas_side);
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
        if turn.life == Life::Closing {
            terminal = None;
            carried.changed_life(Flow::has_closed);
            continue;
        }
        if terminal.is_none()
            && let Some(mut ended) = program.take_if(|program| has_exited(program))
        {
            let _ = ended.wait();
            buffer = Vec::new();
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
        let Ok(happened) = wait(listener, terminal.as_deref(), &turn, next_look) else {
            continue;
        };
        let Some(AtlasSide { file, .. }) = terminal.as_deref() else {
            continue;
        };
        if happened.writable {
            type_into(file, carried);
        }
        if happened.readable && !read_from(file, carried, &mut buffer) {
            terminal = None;
            carried.changed_life(Flow::has_closed);
        }
    }
}

fn has_exited(program: &Child) -> bool {
    !matches!(exit_uncollected(program), Ok(None))
}

#[derive(Default)]
struct Happened {
    readable: bool,
    writable: bool,
}

fn wait(
    Listener(heard): &Listener,
    terminal: Option<&AtlasSide>,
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
    let of_the_terminal = told(1);
    let is_over = of_the_terminal.intersects(PollFlags::HUP | PollFlags::ERR);
    Ok(Happened {
        readable: turn.reads && (is_over || of_the_terminal.contains(PollFlags::IN)),
        // A terminal that is over takes nothing: the write that fails is what drops the text.
        writable: turn.has_input && (is_over || of_the_terminal.contains(PollFlags::OUT)),
    })
}

/// Reads what the program drew, no more than a page may wait for. `false` when its terminal is closed.
fn read_from(mut terminal: &File, carried: &Carried, buffer: &mut [u8]) -> bool {
    let mut filled = 0;
    let is_open = loop {
        let Some(room) = buffer.get_mut(filled..).filter(|room| !room.is_empty()) else {
            break true;
        };
        match terminal.read(room) {
            Ok(0) => break false,
            Ok(read) => filled += read,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) => break error.kind() == io::ErrorKind::WouldBlock,
        }
    };
    carried
        .flow()
        .drew(buffer.get(..filled).unwrap_or_default());
    is_open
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
