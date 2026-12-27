//! The place of the one helper this Atlas has: it is started when it is asked for, known by its hello, and
//! gone once its socket closes.

use std::collections::{BTreeMap, HashMap};
use std::io::Write as _;
use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::sync::mpsc::{SyncSender, sync_channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

use hand_rules::names::{BundleId, SERVER};
use hand_rules::wire::{Ask, AskOf, Hello, HelperLine, Note, VERSION};
use tokio::runtime::Handle;
use uuid::Uuid;

use super::lines::{Lines, Vouches};
use super::{Asked, HEARD_OF_ONE, Hand, Heard, Life};

pub(crate) const SAYS_HELLO_WITHIN: Duration = Duration::from_secs(10);
/// One that takes nothing for so long hangs.
const TAKES_WITHIN: Duration = Duration::from_secs(2);
const LINES_WAITING: usize = 64;
/// It puts the windows it moved back before it ends by itself.
const ENDS_WITHIN: Duration = Duration::from_secs(3);
/// The first, and once more where that one was left by an earlier build.
const STARTS: usize = 2;

/// A helper program that has connected and was let in.
pub(crate) struct Started {
    pub(crate) socket: UnixStream,
    pub(crate) peer: Box<dyn Vouches>,
    pub(crate) program: Box<dyn Program>,
}

pub(crate) trait Program: Send {
    fn has_ended(&mut self) -> bool;
    fn end_now(&mut self);
}

pub(crate) trait Starts: Send + Sync {
    fn start(&self) -> Option<Started>;
}

pub(crate) struct Seat {
    starts: Box<dyn Starts>,
    build: &'static str,
    /// Its blocking threads hear the helper.
    runtime: Handle,
    held: Arc<Mutex<Held>>,
    /// Held while one starts, so that two calls start one.
    starting: Mutex<()>,
}

#[derive(Default)]
struct Held {
    lives: u64,
    now: Option<Connected>,
}

struct Connected {
    life: Life,
    socket: UnixStream,
    /// Written by a thread of its own, one line after the other, so that no asker waits for the socket.
    outbox: SyncSender<Vec<u8>>,
    program: Box<dyn Program>,
    /// The number of the next ask.
    next: u64,
    /// By the number of each ask, which only grows.
    waiting: BTreeMap<u64, Waits>,
    in_front: HashMap<BundleId, bool>,
}

struct Waits {
    hears: SyncSender<Heard>,
    /// As a stop, which is answered while the helper has something at work.
    is_at_once: bool,
    has_begun: bool,
}

impl Connected {
    /// The first of those that are done in turn is what the helper does now.
    fn takes_up_the_next(&mut self) {
        let mut in_turn = self.waiting.values_mut().filter(|one| !one.is_at_once);
        if let Some(first) = in_turn.next().filter(|first| !first.has_begun) {
            first.has_begun = true;
            let _ = first.hears.try_send(Heard::IsTakenUp);
        }
    }
}

impl Seat {
    pub(crate) fn new(starts: Box<dyn Starts>, build: &'static str, runtime: Handle) -> Self {
        Self {
            starts,
            build,
            runtime,
            held: Arc::default(),
            starting: Mutex::default(),
        }
    }

    fn start(&self) -> Option<Life> {
        for _ in 0..STARTS {
            let Started {
                socket,
                peer,
                program,
            } = self.starts.start()?;
            let writes = socket.try_clone().ok()?;
            let mut lines = Lines::of(socket, peer);
            if self.says_hello(&mut lines) {
                return self.listen(lines, writes, program);
            }
            end(&self.runtime, &writes, program);
        }
        None
    }

    /// Nothing is written before it: the helper refuses whoever speaks first.
    fn says_hello(&self, lines: &mut Lines) -> bool {
        if lines
            .socket
            .set_read_timeout(Some(SAYS_HELLO_WITHIN))
            .is_err()
        {
            return false;
        }
        let hello = lines.next();
        let ours = Hello {
            v: VERSION,
            hello: SERVER.to_owned(),
            build: self.build.to_owned(),
        };
        hello == Some(HelperLine::Hello(ours)) && lines.socket.set_read_timeout(None).is_ok()
    }

    fn listen(
        &self,
        mut lines: Lines,
        socket: UnixStream,
        program: Box<dyn Program>,
    ) -> Option<Life> {
        socket.set_write_timeout(Some(TAKES_WITHIN)).ok()?;
        let mut writes = socket.try_clone().ok()?;
        let (outbox, lines_out) = sync_channel::<Vec<u8>>(LINES_WAITING);
        let mut held = locked(&self.held);
        held.lives += 1;
        let life = Life(held.lives);
        held.now = Some(Connected {
            life,
            socket,
            outbox,
            program,
            // Nobody can write an answer in advance to a number they cannot guess.
            next: u64::from(Uuid::new_v4().as_fields().0),
            waiting: BTreeMap::new(),
            in_front: HashMap::new(),
        });
        drop(held);
        let (held, runtime) = (Arc::clone(&self.held), self.runtime.clone());
        self.runtime.spawn_blocking(move || {
            // A line cut short is none to the helper, and one after it would be none either.
            while let Ok(line) = lines_out.recv() {
                if writes.write_all(&line).is_err() {
                    leave(&runtime, &held, life);
                }
            }
        });
        let (held, runtime) = (Arc::clone(&self.held), self.runtime.clone());
        self.runtime.spawn_blocking(move || {
            while let Some(line) = lines.next() {
                hear(&held, life, line);
            }
            leave(&runtime, &held, life);
        });
        Some(life)
    }
}

impl Hand for Seat {
    fn wake(&self) -> Option<Life> {
        let _one = self.starting.lock().unwrap_or_else(PoisonError::into_inner);
        self.living().or_else(|| self.start())
    }

    fn living(&self) -> Option<Life> {
        locked(&self.held).now.as_ref().map(|now| now.life)
    }

    fn send(&self, to: Life, what: AskOf) -> Option<Asked> {
        let mut held = locked(&self.held);
        let now = held.now.as_mut().filter(|now| now.life == to)?;
        let id = now.next;
        now.next += 1;
        let is_at_once = matches!(what, AskOf::Stop {} | AskOf::CallBack { .. });
        let mut line = serde_json::to_vec(&Ask { id, what }).ok()?;
        line.push(b'\n');
        // So many wait only for one that hangs.
        now.outbox.try_send(line).ok()?;
        let (hears, heard) = sync_channel(HEARD_OF_ONE);
        if is_at_once {
            let _ = hears.try_send(Heard::IsTakenUp);
        }
        let waits = Waits {
            hears,
            is_at_once,
            has_begun: is_at_once,
        };
        now.waiting.insert(id, waits);
        now.takes_up_the_next();
        Some(Asked::of(id, heard))
    }

    fn end(&self, life: Life) {
        leave(&self.runtime, &self.held, life);
    }

    fn is_in_front(&self, app: &BundleId) -> Option<bool> {
        let held = locked(&self.held);
        held.now.as_ref()?.in_front.get(app).copied()
    }
}

impl Drop for Seat {
    fn drop(&mut self) {
        if let Some(life) = self.living() {
            self.end(life);
        }
    }
}

fn hear(held: &Mutex<Held>, life: Life, said: HelperLine) {
    let mut held = locked(held);
    let Some(now) = held.now.as_mut().filter(|now| now.life == life) else {
        return;
    };
    match said {
        HelperLine::Told(told) => {
            if let Some(waits) = now.waiting.remove(&told.id) {
                let _ = waits.hears.try_send(Heard::Told(told.what));
                now.takes_up_the_next();
            }
        }
        HelperLine::Note(Note::InFront { app, is }) => {
            now.in_front.insert(app, is);
        }
        HelperLine::Hello(_) => {}
    }
}

/// Whoever still waits for that helper hears that nobody can tell.
fn leave(runtime: &Handle, held: &Mutex<Held>, life: Life) {
    let gone = locked(held).now.take_if(|now| now.life == life);
    if let Some(gone) = gone {
        end(runtime, &gone.socket, gone.program);
    }
}

fn end(runtime: &Handle, socket: &UnixStream, mut program: Box<dyn Program>) {
    let _ = socket.shutdown(Shutdown::Both);
    runtime.spawn_blocking(move || {
        const LOOKS_EVERY: Duration = Duration::from_millis(50);
        for _ in 0..ENDS_WITHIN.as_millis() / LOOKS_EVERY.as_millis() {
            if program.has_ended() {
                return;
            }
            thread::sleep(LOOKS_EVERY);
        }
        program.end_now();
    });
}

fn locked(held: &Mutex<Held>) -> MutexGuard<'_, Held> {
    held.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
#[path = "seat_tests.rs"]
mod tests;
