//! The threads of a terminal. A pipe of a console is read and written by waiting, so each has a thread of its own
//! that does nothing else, and one more waits for the program. A fourth has the flow, as on the other systems,
//! and rests until one of them or Atlas rings.

use std::io::{self, PipeReader, PipeWriter, Read as _, Write as _};
use std::path::PathBuf;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use super::pseudo_terminal::{AtlasSide, Carries, Console, Ends, Running};
use super::steps::{Becomes, Left, Steps};
use crate::agent_marks::AgentMarks;
use crate::flow::{Flow, Life};
use crate::opening::{Agent, Size};

const READ_AT_ONCE: usize = 64 * 1024;
/// Of what is typed, so a long paste waits in the flow and not behind a pipe.
const TYPED_AT_ONCE: usize = 4 * 1024;
/// How long a close reads what the program drew before it. A flood never ends, and End waits for this.
const LAST_READ: Duration = Duration::from_millis(100);
/// The console draws what a program wrote a moment later. So long nothing comes once all of it is here.
const DRAWN_WITHIN: Duration = Duration::from_millis(40);
/// A console that ended with its program writes the last of it as it closes.
const CLOSED_WITHIN: Duration = Duration::from_secs(1);

/// What the commands and a terminal's threads share.
pub(crate) struct Carried {
    flow: Mutex<Flow>,
    /// Rung when a program's terminal is closed.
    closed: Condvar,
    ways: Arc<Ways>,
}

/// The end of the bell a terminal's thread listens at.
pub(crate) struct Listener(Arc<Ways>);

/// What passes between the threads.
#[derive(Default)]
struct Ways {
    passing: Mutex<Passing>,
    changed: Condvar,
}

#[expect(
    clippy::struct_excessive_bools,
    reason = "each is told by another thread, and none rules another out"
)]
#[derive(Default)]
struct Passing {
    /// Which of the terminal's consoles all but the bell and the end is of.
    console: usize,
    is_rung: bool,
    /// Read, and not yet in the flow. The next waits for it.
    drawn: Option<Vec<u8>>,
    /// Nothing more will be drawn.
    is_drawn: bool,
    /// Whatever is drawn from now on goes nowhere.
    drops_what_is_drawn: bool,
    /// Taken from the flow, and not yet in the pipe.
    typed: Option<Vec<u8>>,
    /// Nothing reads it any more.
    is_typed_to_nobody: bool,
    /// What the program that ran last left with.
    left_with: Option<u32>,
}

impl Passing {
    /// Whether nothing passes from or to the console of this number any more.
    fn is_done_with(&self, console: usize) -> bool {
        self.drops_what_is_drawn || self.console != console
    }
}

impl Ways {
    fn passing(&self) -> MutexGuard<'_, Passing> {
        self.passing.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn change(&self, change: impl FnOnce(&mut Passing)) {
        change(&mut self.passing());
        self.changed.notify_all();
    }

    fn wait_while(&self, waits: impl FnMut(&mut Passing) -> bool) -> MutexGuard<'_, Passing> {
        let waited = self.changed.wait_while(self.passing(), waits);
        waited.unwrap_or_else(PoisonError::into_inner)
    }

    /// The same for no longer than `limit`.
    fn wait_for(
        &self,
        limit: Option<Duration>,
        waits: impl FnMut(&mut Passing) -> bool,
    ) -> MutexGuard<'_, Passing> {
        match limit {
            None => self.wait_while(waits),
            Some(limit) => {
                let waited = self
                    .changed
                    .wait_timeout_while(self.passing(), limit, waits);
                waited.unwrap_or_else(PoisonError::into_inner).0
            }
        }
    }

    fn carries(self: &Arc<Self>, ends: Ends, unread: &Arc<AtomicUsize>) -> io::Result<()> {
        let of = self.passing().console;
        let (reads, unread) = (Arc::clone(self), Arc::clone(unread));
        let types = Arc::clone(self);
        let named = |name: &str| thread::Builder::new().name(name.into());
        named("terminal draws").spawn(move || reads.reads(ends.drawn, of, &unread))?;
        named("terminal types").spawn(move || types.types(ends.typed, of))?;
        Ok(())
    }

    /// What was drawn by the console so far, and what was typed into it, goes nowhere any more.
    fn turns_to_the_next_console(&self, unread: &AtomicUsize) {
        self.change(|passing| {
            passing.console += 1;
            passing.is_drawn = false;
            passing.typed = None;
            passing.is_typed_to_nobody = false;
            if let Some(drawn) = passing.drawn.take() {
                unread.fetch_sub(drawn.len(), Ordering::Release);
            }
        });
    }

    fn reads(&self, mut console: PipeReader, of: usize, unread: &AtomicUsize) {
        let mut room = vec![0; READ_AT_ONCE];
        loop {
            let read: Vec<u8> = match console.read(&mut room) {
                Ok(read) if read > 0 => room.iter().take(read).copied().collect(),
                Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
                Ok(_) | Err(_) => break,
            };
            unread.fetch_add(read.len(), Ordering::Release);
            let is_held =
                |passing: &mut Passing| passing.drawn.is_some() && !passing.is_done_with(of);
            let mut passing = self.wait_while(is_held);
            if passing.is_done_with(of) {
                unread.fetch_sub(read.len(), Ordering::Release);
            } else {
                passing.drawn = Some(read);
                drop(passing);
                self.changed.notify_all();
            }
        }
        self.change(|passing| passing.is_drawn |= passing.console == of);
    }

    fn types(&self, mut console: PipeWriter, of: usize) {
        loop {
            let mut passing =
                self.wait_while(|passing| passing.typed.is_none() && !passing.is_done_with(of));
            if passing.is_done_with(of) {
                return;
            }
            let typed = passing.typed.take().unwrap_or_default();
            drop(passing);
            if console.write_all(&typed).is_err() {
                self.change(|passing| passing.is_typed_to_nobody |= passing.console == of);
                return;
            }
            self.change(|passing| passing.is_rung = true);
        }
    }

    fn outwaits(self: &Arc<Self>, program: Running) -> io::Result<()> {
        let ways = Arc::clone(self);
        let waits = move || {
            // One whose end cannot be waited for would hold its terminal for good.
            let left_with = program.outwait().unwrap_or(1);
            ways.change(|passing| passing.left_with = Some(left_with));
        };
        let named = thread::Builder::new().name("terminal's program".into());
        named.spawn(waits).map(drop)
    }
}

impl Carried {
    /// `marks` are of an agent, for a terminal that starts with one.
    #[expect(clippy::unnecessary_wraps, reason = "the bell of the others can fail")]
    pub(crate) fn new(marks: Option<AgentMarks>) -> io::Result<(Self, Listener)> {
        let ways = Arc::new(Ways::default());
        let carried = Self {
            flow: Mutex::new(Flow::with(marks)),
            closed: Condvar::new(),
            ways: Arc::clone(&ways),
        };
        Ok((carried, Listener(ways)))
    }

    pub(crate) fn flow(&self) -> MutexGuard<'_, Flow> {
        self.flow.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Changes the flow and has the thread look at it.
    pub(crate) fn change<T>(&self, change: impl FnOnce(&mut Flow) -> T) -> T {
        let answer = change(&mut self.flow());
        self.ways.change(|passing| passing.is_rung = true);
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

/// What a terminal's thread does once something ended.
pub(crate) struct After<Heard, Agent, Program> {
    /// Whether the agent told a thing by now.
    pub(crate) is_heard: Heard,
    /// The agent left the person in the shell.
    pub(crate) the_agent: Agent,
    /// Before the end is told.
    pub(crate) the_program: Program,
}

/// Carries a terminal's output, input and end until nobody will ask for it again.
pub(crate) fn carry(
    carried: &Carried,
    Listener(ways): &Listener,
    atlas_side: Arc<AtlasSide>,
    started: Carries,
    after: &After<impl Fn() -> bool, impl Fn(), impl Fn()>,
) {
    let unread = Arc::clone(&atlas_side.unread);
    let (folder, size) = (started.folder.clone(), started.size);
    carried.flow().agent_stands(started.agent);
    let Ok(steps) = begins(ways, started, &unread) else {
        // Atlas has no thread left to carry it, so it ends as one that was closed.
        ends_the_console(ways, atlas_side);
        (after.the_program)();
        carried.changed_life(Flow::has_closed);
        carried.changed_life(Flow::has_ended);
        return;
    };
    let mut terminal = Some(Open {
        side: atlas_side,
        steps,
        since: Instant::now(),
        folder,
        size,
    });
    let mut has_left = false;
    loop {
        let turn = carried.flow().turn(Instant::now());
        if let (Some(open), Some(size)) = (&mut terminal, turn.resize) {
            open.size = size;
            open.side.resize(size);
        }
        if let Some(message) = turn.message {
            if !(message.page)(message.bytes) {
                carried.flow().leave(message.attach);
            }
            continue;
        }
        if turn.life == Life::Closing {
            if let Some(open) = terminal.take() {
                reads_the_rest(carried, ways, &unread, DRAWN_WITHIN, LAST_READ);
                ends_the_console(ways, open.side);
            }
            carried.changed_life(Flow::has_closed);
            continue;
        }
        if terminal.is_none() && has_left {
            has_left = false;
            (after.the_program)();
            carried.changed_life(Flow::has_ended);
            continue;
        }
        if turn.is_dismissed && turn.life == Life::Ended {
            return;
        }
        if terminal.is_some() && turn.has_input {
            types_on(carried, ways);
        }
        let reads = turn.reads || terminal.is_none();
        let mut passing = ways.wait_for(turn.next_look, |passing| {
            let has_come = passing.drawn.is_some() || passing.left_with.is_some();
            let is_heard = passing.is_rung || passing.is_typed_to_nobody;
            let is_there = reads && has_come;
            !(is_heard || is_there)
        });
        passing.is_rung = false;
        if std::mem::take(&mut passing.is_typed_to_nobody) {
            drop(passing);
            carried.flow().forget_input();
            continue;
        }
        // With a full page the end waits, as what was drawn before it does.
        let left_with = passing.left_with.take_if(|_| reads);
        drop(passing);
        if reads {
            takes_in(carried, ways, &unread);
        }
        let Some(left_with) = left_with else {
            continue;
        };
        let Some(open) = terminal.as_mut() else {
            has_left = true;
            continue;
        };
        let left = Left {
            with: left_with,
            is_heard: (after.is_heard)(),
        };
        let goes_on = goes_on(carried, ways, open, left, &unread);
        if matches!(carried.flow().agent(), Some(Agent::Left(_))) {
            (after.the_agent)();
        }
        if !goes_on && let Some(open) = terminal.take() {
            has_left = true;
            drop_later(open.side);
            reads_the_rest(carried, ways, &unread, CLOSED_WITHIN, CLOSED_WITHIN);
            ways.change(|passing| passing.drops_what_is_drawn = true);
            carried.changed_life(Flow::has_closed);
        }
    }
}

/// A terminal whose console is open.
struct Open {
    side: Arc<AtlasSide>,
    steps: Steps,
    /// When the program that runs in it began.
    since: Instant,
    folder: PathBuf,
    size: Size,
}

fn begins(ways: &Arc<Ways>, started: Carries, unread: &Arc<AtomicUsize>) -> io::Result<Steps> {
    let Carries {
        first, steps, ends, ..
    } = started;
    ways.carries(ends, unread)?;
    ways.outwaits(first)?;
    Ok(steps)
}

/// Starts what comes after a program that ended. No where nothing does.
fn goes_on(
    carried: &Carried,
    ways: &Arc<Ways>,
    open: &mut Open,
    left: Left,
    unread: &Arc<AtomicUsize>,
) -> bool {
    let code = left.with;
    let stood = carried.flow().agent();
    let next = open.steps.after(left, open.since, stood);
    let Some(next) = next else {
        if stood == Some(Agent::Running) {
            let left = Agent::Left(Steps::left_alone_with(code));
            carried.flow().agent_stands(left);
        }
        return false;
    };
    {
        let mut flow = carried.flow();
        match next.becomes {
            Some(Becomes::BegunAnew) => flow.begins_anew(),
            Some(Becomes::TheSpare) => flow.turns_to_the_spare(),
            None => {}
        }
        flow.agent_stands(next.agent);
        if next.is_their_shell() {
            // From here on the flow takes only what is meant for it.
            flow.forget_input();
        }
    }
    let side = &open.side;
    if next.is_their_shell() && opens_anew(carried, ways, side, open.size, unread).is_err() {
        return false;
    }
    let started = side.runs(&next.line, next.environment, &open.folder);
    open.since = Instant::now();
    let Ok(program) = started else {
        if next.agent == Agent::Running {
            carried
                .flow()
                .agent_stands(Agent::Left(Steps::left_alone_with(code)));
        }
        return false;
    };
    ways.outwaits(program).is_ok()
}

/// What was typed for the agent may stand in its console unread, and their shell would run it line by line. So
/// it gets a console of its own, and that one closes with whatever it holds.
fn opens_anew(
    carried: &Carried,
    ways: &Arc<Ways>,
    atlas: &AtlasSide,
    size: Size,
    unread: &Arc<AtomicUsize>,
) -> io::Result<()> {
    reads_the_rest(carried, ways, unread, DRAWN_WITHIN, LAST_READ);
    let (console, ends) = Console::open(size)?;
    ways.turns_to_the_next_console(unread);
    drop_later(atlas.takes(console));
    // A console begins with an empty screen, so what the agent left there goes above it first.
    let above = "\r\n".repeat(size.rows.into());
    let scrolls = format!("\x1b[{};1H{above}", size.rows);
    carried.flow().drew(scrolls.as_bytes());
    ways.carries(ends, unread)
}

/// Hands on what is typed, a part at a time, once the part before it was read.
fn types_on(carried: &Carried, ways: &Ways) {
    let mut flow = carried.flow();
    let mut passing = ways.passing();
    if passing.typed.is_some() || flow.input().is_empty() {
        return;
    }
    let part: Vec<u8> = flow.input().iter().take(TYPED_AT_ONCE).copied().collect();
    flow.has_taken(part.len());
    passing.typed = Some(part);
    drop(passing);
    ways.changed.notify_all();
}

/// What is read is held before the flow is free again, so whoever has the flow and finds nothing unread knows
/// all that was drawn.
fn takes_in(carried: &Carried, ways: &Ways, unread: &AtomicUsize) -> bool {
    let mut flow = carried.flow();
    let mut passing = ways.passing();
    let Some(drawn) = passing.drawn.take() else {
        return false;
    };
    unread.fetch_sub(drawn.len(), Ordering::Release);
    drop(passing);
    ways.changed.notify_all();
    flow.drew(&drawn);
    true
}

/// Until nothing more was drawn for `quiet`, all of it was, or `limit` is over.
fn reads_the_rest(
    carried: &Carried,
    ways: &Ways,
    unread: &AtomicUsize,
    quiet: Duration,
    limit: Duration,
) {
    let until = Instant::now() + limit;
    loop {
        let left = until.saturating_duration_since(Instant::now()).min(quiet);
        let is_silent = |passing: &mut Passing| passing.drawn.is_none() && !passing.is_drawn;
        drop(ways.wait_for(Some(left), is_silent));
        if !takes_in(carried, ways, unread) || left.is_zero() {
            return;
        }
    }
}

fn ends_the_console(ways: &Ways, side: Arc<AtlasSide>) {
    ways.change(|passing| passing.drops_what_is_drawn = true);
    drop_later(side);
}

/// A close waits for the programs that draw in the console, so nobody else waits with it.
fn drop_later(closes: impl Send + 'static) {
    // Where no thread can be had, the closure is dropped here, and the console with it.
    let _ = thread::Builder::new()
        .name("terminal closes".into())
        .spawn(move || drop(closes));
}
