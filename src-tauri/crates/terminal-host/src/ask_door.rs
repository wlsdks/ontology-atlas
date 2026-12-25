//! Where the hook of a request for leave reports it and waits for the answer: a socket in the folder of
//! the terminal's own, which only this account can open.
//!
//! The question stands on the terminal all the while. Whenever this end closes without an answer, the
//! hook ends and says nothing, and the question goes on standing there.

use std::io::{self, Read as _, Write as _};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::Path;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant, SystemTime};

use rustix::event::{PollFd, PollFlags, poll};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::asks::{Answer, Answered, Ask, AsksChanged};
use crate::request::Request;

const SOCKET: &str = "asks";
const HOOK_SHELL: &str = "/bin/zsh";

/// How long the hook waits, in seconds. Claude Code ends one of its own after ten minutes, and the
/// person may be away for longer; the question stands on the terminal meanwhile and after.
const HOOK_WAITS: u64 = 24 * 60 * 60;

/// Read by zsh, as it can speak to a socket itself: one program for each request, and Claude
/// Code's shell is not needed. It says nothing for a request of an agent beside the main conversation,
/// even while Atlas hangs: Claude Code draws that question only once every hook of it ended. The name
/// may stand in what a tool is given too, and then the question is on the terminal alone. It goes to the
/// folder first, as `zsocket` finds no name with a Korean letter in it. It ends well whatever happens, or
/// Claude Code would tell the person of a hook that failed.
const HOOK: &str = r#"exec 2>/dev/null; trap '' PIPE; zmodload zsh/net/socket || exit 0
atlas_asked=$(</dev/stdin); case $atlas_asked in (*'"agent_id":'*) exit 0 ;; esac
cd -q -- "$1" && zsocket asks || exit 0; print -rn -u $REPLY -- "$atlas_asked"; IFS= read -r -u $REPLY atlas_answer && print -r -- "$atlas_answer"; exit 0"#;

/// Of one terminal. Claude Code asks for a few at once at most, as for two web pages.
const MOST_ASKS: usize = 16;
/// A file that is written whole stands in its request. A longer one is answered on the terminal.
const LONGEST_REPORT: u64 = 8 * 1024 * 1024;
/// The hook has all of its report as it connects.
const REPORTED_BY: Duration = Duration::from_secs(5);
const TAKEN_BY: Duration = Duration::from_secs(5);
const WRITTEN_AT_ONCE: usize = 8 * 1024;
const AFTER_A_FAILURE: Duration = Duration::from_millis(200);

/// The entry of the settings file for one run.
pub(crate) fn hooks(folder: &Path) -> Option<Value> {
    // Without a matcher: one that names a tool would change how Claude Code plans.
    Some(json!({ "PermissionRequest": [{ "hooks": [{
        "type": "command",
        "command": HOOK_SHELL,
        "args": ["-fc", HOOK, "atlas", folder.to_str()?],
        "timeout": HOOK_WAITS,
    }] }] }))
}

/// One hook that connected.
struct Hook {
    id: Uuid,
    /// The same connection as the one its thread listens on.
    connection: UnixStream,
    /// None while it reports.
    asked: Option<(Ask, Request)>,
}

#[derive(Default)]
struct Held {
    /// Those nobody answered, and the terminal was not left to.
    hooks: Vec<Hook>,
    /// The threads that hear one.
    heard: usize,
    is_over: bool,
}

struct Door {
    held: Mutex<Held>,
    changed: AsksChanged,
}

impl Door {
    fn held(&self) -> MutexGuard<'_, Held> {
        self.held.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whoever takes a request out answers it, so it is answered once.
    fn take(&self, id: Uuid) -> Option<Hook> {
        let mut held = self.held();
        let at = held.hooks.iter().position(|one| one.id == id)?;
        Some(held.hooks.remove(at))
    }

    fn hear(&self, id: Uuid, connection: &UnixStream) {
        if self.take_in(id, connection).is_none() {
            self.take(id);
            return;
        }
        (self.changed)();
        // The hook says no more: this ends as it does, or as this end is closed.
        let _ = io::copy(&mut &*connection, &mut io::sink());
        self.take(id);
        // Told from here alone: whoever answered, or typed in the terminal, never waits for who is told.
        (self.changed)();
    }

    /// None as well for one that was left to the terminal while it reported.
    fn take_in(&self, id: Uuid, connection: &UnixStream) -> Option<()> {
        connection.set_read_timeout(Some(REPORTED_BY)).ok()?;
        let reported = io::BufReader::new(connection.take(LONGEST_REPORT));
        // One value, as the hook keeps its side open for the answer.
        let mut reported = serde_json::Deserializer::from_reader(reported).into_iter::<Value>();
        let request = Request::read(reported.next()?.ok()?)?;
        connection.set_read_timeout(None).ok()?;
        let ask = Ask {
            id,
            asked_at: SystemTime::now(),
            folder: request.folder.clone(),
            what: request.what.clone(),
        };
        let mut held = self.held();
        let hook = held.hooks.iter_mut().find(|one| one.id == id)?;
        hook.asked = Some((ask, request));
        Some(())
    }

    /// None where it is not heard: too many are, or the terminal ended.
    fn admit(self: &Arc<Self>, connection: UnixStream) -> Option<()> {
        // It has that of the socket it came to, which never waits.
        connection.set_nonblocking(false).ok()?;
        let id = Uuid::new_v4();
        let hook = Hook {
            id,
            connection: connection.try_clone().ok()?,
            asked: None,
        };
        {
            let mut held = self.held();
            if held.is_over || held.heard >= MOST_ASKS {
                return None;
            }
            held.heard += 1;
            held.hooks.push(hook);
        }
        let hears = Arc::clone(self);
        let started = thread::Builder::new()
            .name("agent ask".into())
            .spawn(move || {
                hears.hear(id, &connection);
                hears.held().heard -= 1;
            });
        if started.is_err() {
            self.take(id);
            self.held().heard -= 1;
        }
        Some(())
    }
}

/// The requests of one terminal.
pub(crate) struct AskDoor {
    door: Arc<Door>,
    /// Shut, it wakes the thread that listens. Never the socket itself: a program in the terminal may
    /// have removed that.
    end: UnixStream,
}

impl AskDoor {
    /// An error as well where the computer has no zsh, as many of Linux: a hook that cannot start would
    /// be told to the person as one that failed.
    pub(crate) fn open(folder: &Path, changed: AsksChanged) -> io::Result<Self> {
        std::fs::metadata(HOOK_SHELL)?;
        let listener = UnixListener::bind(folder.join(SOCKET))?;
        listener.set_nonblocking(true)?;
        let (end, ended) = UnixStream::pair()?;
        let door = Arc::new(Door {
            held: Mutex::default(),
            changed,
        });
        let listens = Arc::clone(&door);
        thread::Builder::new()
            .name("agent asks".into())
            .spawn(move || listen(&listens, &listener, &ended))?;
        Ok(Self { door, end })
    }

    pub(crate) fn asks(&self) -> Vec<Ask> {
        let held = self.door.held();
        let asked = held.hooks.iter().filter_map(|one| one.asked.as_ref());
        asked.map(|(ask, _)| ask.clone()).collect()
    }

    /// Waits up to [`TAKEN_BY`] for a hook that does not read, so no thread that draws may call it.
    pub(crate) fn answer(&self, id: Uuid, answer: &Answer) -> Answered {
        let line = {
            let held = self.door.held();
            let mut asked = held.hooks.iter().filter_map(|one| one.asked.as_ref());
            let Some((_, request)) = asked.find(|(ask, _)| ask.id == id) else {
                return Answered::NotWaiting;
            };
            request.line_for(answer)
        };
        let Some(line) = line else {
            return Answered::DoesNotFit;
        };
        let Some(taken) = self.door.take(id) else {
            return Answered::NotWaiting;
        };
        let was_sent = write_by(
            Instant::now() + TAKEN_BY,
            &taken.connection,
            line.as_bytes(),
        );
        let _ = taken.connection.shutdown(Shutdown::Both);
        if was_sent.is_some() {
            Answered::Sent
        } else {
            Answered::NotWaiting
        }
    }

    /// The person goes on in the terminal, where Claude Code takes the answer and leaves the hook
    /// waiting: nothing here could tell that it was given. One that still reports is left as well.
    pub(crate) fn leave_to_the_terminal(&self) {
        let left = std::mem::take(&mut self.door.held().hooks);
        shut(&left);
    }

    /// Every hook ends without an answer, and none is heard after.
    pub(crate) fn close(&self) {
        let left = {
            let mut held = self.door.held();
            held.is_over = true;
            std::mem::take(&mut held.hooks)
        };
        shut(&left);
        let _ = self.end.shutdown(Shutdown::Both);
    }
}

impl Drop for AskDoor {
    fn drop(&mut self) {
        self.close();
    }
}

fn shut(left: &[Hook]) {
    for hook in left {
        let _ = hook.connection.shutdown(Shutdown::Both);
    }
}

/// Writes all of `line`, or none of it counts: a hook prints a whole line alone.
fn write_by(until: Instant, mut hook: &UnixStream, line: &[u8]) -> Option<()> {
    let mut rest = line;
    while !rest.is_empty() {
        let left = until.checked_duration_since(Instant::now())?;
        // A limit of nothing would be none at all.
        hook.set_write_timeout(Some(left.max(Duration::from_millis(1))))
            .ok()?;
        // The limit begins anew with each part that is taken, so no part is long.
        let part = rest.get(..WRITTEN_AT_ONCE).unwrap_or(rest);
        match hook.write(part) {
            Ok(0) => return None,
            Ok(taken) => rest = rest.get(taken..)?,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(_) => return None,
        }
    }
    Some(())
}

fn listen(door: &Arc<Door>, listener: &UnixListener, ended: &UnixStream) {
    loop {
        let mut sources = [
            PollFd::new(listener, PollFlags::IN),
            PollFd::new(ended, PollFlags::IN),
        ];
        let is_heard = poll(&mut sources, None).is_ok();
        if door.held().is_over {
            return;
        }
        match listener.accept() {
            Ok((connection, _)) => {
                door.admit(connection);
            }
            Err(error) if is_heard && error.kind() == io::ErrorKind::WouldBlock => {}
            // As where every file number of Atlas is taken: the same failure would come at once again.
            Err(_) => thread::sleep(AFTER_A_FAILURE),
        }
    }
}

#[cfg(test)]
mod tests;
