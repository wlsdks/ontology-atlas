//! The thread of one door: it lets one caller in at a time, and hands each call to a thread of its own, so
//! a call that waits for the person holds nothing else up.

use std::io::{self, BufRead as _, BufReader, ErrorKind, Read as _, Write as _};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::Duration;

use machine_calls::macos::peers::Peer;
use rustix::event::{PollFd, PollFlags, poll};
use serde_json::Value;

use crate::ToolAnswer;
use crate::on_macos::protocol::{self, Asked, Called};
use crate::on_macos::turns::{CallKey, Entered, Turns};

/// The door opens before the agent starts, and is told whose it is once that runs.
const UNTIL_ITS_OWNER_IS_KNOWN: Duration = Duration::from_secs(5);
/// An agent that reads nothing for this long is gone.
const LONGEST_WRITE: Duration = Duration::from_secs(10);
/// Far more than the arguments of any tool.
const LONGEST_LINE: u64 = 1024 * 1024;

pub(crate) struct Serving {
    pub(crate) socket: PathBuf,
    pub(crate) turns: Arc<Turns>,
    /// Closed by the door, which ends the wait for a caller.
    pub(crate) until: UnixStream,
    pub(crate) connected: Arc<Connected>,
}

/// The one caller, while there is one.
#[derive(Default)]
pub(crate) struct Connected(Mutex<Option<UnixStream>>);

impl Connected {
    fn holds(&self, stream: Option<UnixStream>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = stream;
    }

    pub(crate) fn hang_up(&self) {
        let stream = self.0.lock().unwrap_or_else(PoisonError::into_inner).take();
        if let Some(stream) = stream {
            let _ = stream.shutdown(Shutdown::Both);
        }
    }
}

pub(crate) fn listen(socket: &Path) -> io::Result<UnixListener> {
    let listener = UnixListener::bind(socket)?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

impl Serving {
    /// Each round is one caller; the socket comes back once it has gone, for an agent may start its servers
    /// anew.
    pub(crate) fn run(self, mut listener: UnixListener) {
        for connection in 0.. {
            let Some(stream) = self.next_caller(listener) else {
                return;
            };
            self.serve(stream, connection);
            self.connected.holds(None);
            self.turns.cancel_all();
            match self.turns.unless_closed(|| listen(&self.socket)) {
                Some(Ok(again)) => listener = again,
                Some(Err(error)) => {
                    log::warn!("the door of a conversation did not open again: {error}");
                    return;
                }
                None => return,
            }
        }
    }

    /// The first caller that may come in. The socket goes with the listener, and whoever waits behind the
    /// caller is refused.
    fn next_caller(&self, listener: UnixListener) -> Option<UnixStream> {
        let caller = loop {
            let stream = self.wait_for_one(&listener)?;
            if self.is_the_agents(&stream) {
                break stream;
            }
            self.refuse(stream);
        };
        let _ = std::fs::remove_file(&self.socket);
        while let Ok((another, _)) = listener.accept() {
            self.refuse(another);
        }
        drop(listener);
        self.connected.holds(caller.try_clone().ok());
        // The door may have closed before it could hang up on this caller.
        (!self.turns.is_closed()).then_some(caller)
    }

    fn wait_for_one(&self, listener: &UnixListener) -> Option<UnixStream> {
        loop {
            let mut waits = [
                PollFd::new(listener, PollFlags::IN),
                PollFd::new(&self.until, PollFlags::IN),
            ];
            match poll(&mut waits, None) {
                Ok(_) | Err(rustix::io::Errno::INTR) => {}
                Err(_) => return None,
            }
            if self.turns.is_closed() {
                return None;
            }
            match listener.accept() {
                // It takes over that the listener does not wait.
                Ok((stream, _)) if stream.set_nonblocking(false).is_ok() => return Some(stream),
                Err(error) if !is_of_one_caller(&error) => {
                    log::warn!("the door of a conversation takes no caller: {error}");
                    return None;
                }
                Ok(_) | Err(_) => {}
            }
        }
    }

    fn is_the_agents(&self, stream: &UnixStream) -> bool {
        let root = self.turns.root_within(UNTIL_ITS_OWNER_IS_KNOWN);
        let peer = Peer::of(stream);
        matches!((root, peer), (Some(root), Some(peer)) if peer.descends_from(root))
    }

    fn refuse(&self, stream: UnixStream) {
        drop(stream);
        log::warn!("something other than its agent's own server tried the door of a conversation");
        self.turns.refused_another();
    }

    fn serve(&self, stream: UnixStream, connection: u64) {
        let Ok(answers) = stream.try_clone().and_then(Answers::to) else {
            return;
        };
        let answers = Arc::new(answers);
        let mut lines = BufReader::new(stream);
        let mut line = Vec::new();
        loop {
            line.clear();
            match (&mut lines).take(LONGEST_LINE).read_until(b'\n', &mut line) {
                Ok(1..) if line.ends_with(b"\n") => self.take(&line, connection, &answers),
                _ => return,
            }
        }
    }

    fn take(&self, line: &[u8], connection: u64, answers: &Arc<Answers>) {
        match Asked::read(line) {
            Asked::Now(answer) => answers.write(&answer),
            Asked::Tools(id) => answers.write(&protocol::listed(&id, self.turns.desk.tools())),
            Asked::Call(id, called) => self.answer(id, called, connection, answers),
            Asked::GiveUp(id) => self.turns.give_up(&(connection, id.to_string())),
            Asked::Nothing => {}
        }
    }

    fn answer(&self, id: Value, called: Called, connection: u64, answers: &Arc<Answers>) {
        let key = (connection, id.to_string());
        let (turn, cancelled) = match self.turns.enter(&key, &called) {
            Entered::Of(turn, cancelled) => (turn, cancelled),
            Entered::OutsideATurn => {
                return answers.write(&protocol::answered(&id, &ToolAnswer::outside_a_turn()));
            }
            Entered::NotAllowed => {
                return answers.write(&protocol::answered(&id, &ToolAnswer::not_allowed()));
            }
            Entered::TooMany => {
                return answers.write(&protocol::refused(&id, "too many calls wait already"));
            }
            Entered::Twice => {
                return answers.write(&protocol::refused(&id, "a call of this id still waits"));
            }
        };
        let owed = Owed {
            turns: Arc::clone(&self.turns),
            key,
            answer: protocol::refused(&id, "the call could not be answered"),
            to: Arc::clone(answers),
        };
        // One that does not start drops what it owes, which answers the agent.
        let _ = thread::Builder::new()
            .name("atlas-door-call".to_owned())
            .spawn(move || {
                let answer = owed.turns.desk.call(&turn, called.call, &cancelled);
                owed.give(protocol::answered(&id, &answer));
            });
    }
}

/// A caller that gave up before it was let in is no fault of the door.
fn is_of_one_caller(error: &io::Error) -> bool {
    matches!(
        error.kind(),
        ErrorKind::WouldBlock | ErrorKind::Interrupted | ErrorKind::ConnectionAborted
    )
}

/// The answer to one call, given when this is dropped: so also when what works on it panics.
struct Owed {
    turns: Arc<Turns>,
    key: CallKey,
    answer: Value,
    to: Arc<Answers>,
}

impl Owed {
    fn give(mut self, answer: Value) {
        self.answer = answer;
    }
}

impl Drop for Owed {
    fn drop(&mut self) {
        if self.turns.leave(&self.key) {
            self.to.write(&self.answer);
        }
    }
}

struct Answers(Mutex<UnixStream>);

impl Answers {
    fn to(stream: UnixStream) -> io::Result<Self> {
        stream.set_write_timeout(Some(LONGEST_WRITE))?;
        Ok(Self(Mutex::new(stream)))
    }

    /// A line cut short would run into the next one, so the connection ends with it.
    fn write(&self, message: &Value) {
        let mut line = message.to_string();
        line.push('\n');
        let mut stream = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if stream.write_all(line.as_bytes()).is_err() {
            let _ = stream.shutdown(Shutdown::Both);
        }
    }
}
