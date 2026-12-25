//! Where the hook of a request for leave reports it and waits for the answer: a socket in the folder of
//! the terminal's own, which only this account can open.
//!
//! The question stands on the terminal all the while. Whenever this end closes without an answer, the
//! hook ends and says nothing, and the question goes on standing there.

use std::io::{self, Read as _, Write as _};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};
use uuid::Uuid;

use crate::asks::{Answer, Answered, Ask, AsksChanged};
use crate::request::Request;

const SOCKET: &str = "asks";

/// How long the hook waits, in seconds. Claude Code ends one of its own after ten minutes, and the
/// person may be away for longer; the question stands on the terminal meanwhile and after.
const HOOK_WAITS: u64 = 24 * 60 * 60;

/// The system's own zsh, as it can speak to a socket itself: one program for each request, and Claude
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
const AFTER_A_FAILURE: Duration = Duration::from_millis(200);

/// The entry of the settings file for one run.
pub(crate) fn hooks(folder: &Path) -> Option<Value> {
    // Without a matcher: one that names a tool would change how Claude Code plans.
    Some(json!({ "PermissionRequest": [{ "hooks": [{
        "type": "command",
        "command": "/bin/zsh",
        "args": ["-fc", HOOK, "atlas", folder.to_str()?],
        "timeout": HOOK_WAITS,
    }] }] }))
}

struct Waiting {
    ask: Ask,
    request: Request,
    /// The same connection as the one its thread listens on.
    hook: UnixStream,
}

#[derive(Default)]
struct Held {
    waiting: Vec<Waiting>,
    /// Hooks that connected, those still reporting among them.
    connected: usize,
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
    fn take(&self, id: Uuid) -> Option<Waiting> {
        let mut held = self.held();
        let at = held.waiting.iter().position(|one| one.ask.id == id)?;
        Some(held.waiting.remove(at))
    }

    fn hear(&self, hook: &UnixStream) {
        let Some(id) = self.take_in(hook) else {
            return;
        };
        (self.changed)();
        // The hook says no more: this ends as it does, or as this end is closed.
        let _ = io::copy(&mut &*hook, &mut io::sink());
        self.take(id);
        // Told from here alone: whoever answered, or typed in the terminal, never waits for who is told.
        (self.changed)();
    }

    fn take_in(&self, hook: &UnixStream) -> Option<Uuid> {
        hook.set_read_timeout(Some(REPORTED_BY)).ok()?;
        hook.set_write_timeout(Some(TAKEN_BY)).ok()?;
        let reported = io::BufReader::new(hook.take(LONGEST_REPORT));
        // One value, as the hook keeps its side open for the answer.
        let mut reported = serde_json::Deserializer::from_reader(reported).into_iter::<Value>();
        let request = Request::read(reported.next()?.ok()?)?;
        hook.set_read_timeout(None).ok()?;
        let ask = Ask {
            id: Uuid::new_v4(),
            asked_at: SystemTime::now(),
            folder: request.folder.clone(),
            what: request.what.clone(),
        };
        let id = ask.id;
        let hook = hook.try_clone().ok()?;
        let mut held = self.held();
        if held.is_over {
            return None;
        }
        held.waiting.push(Waiting { ask, request, hook });
        Some(id)
    }
}

/// The requests of one terminal. Dropped, every hook of it ends without an answer.
pub(crate) struct AskDoor {
    door: Arc<Door>,
    socket: PathBuf,
}

impl AskDoor {
    pub(crate) fn open(folder: &Path, changed: AsksChanged) -> io::Result<Self> {
        let socket = folder.join(SOCKET);
        let listener = UnixListener::bind(&socket)?;
        let door = Arc::new(Door {
            held: Mutex::default(),
            changed,
        });
        let answers = Arc::clone(&door);
        thread::Builder::new()
            .name("agent asks".into())
            .spawn(move || listen(&answers, &listener))?;
        Ok(Self { door, socket })
    }

    pub(crate) fn asks(&self) -> Vec<Ask> {
        let held = self.door.held();
        held.waiting.iter().map(|one| one.ask.clone()).collect()
    }

    pub(crate) fn answer(&self, id: Uuid, answer: &Answer) -> Answered {
        let line = {
            let held = self.door.held();
            let waiting = held.waiting.iter().find(|one| one.ask.id == id);
            let Some(waiting) = waiting else {
                return Answered::NotWaiting;
            };
            waiting.request.line_for(answer)
        };
        let Some(line) = line else {
            return Answered::DoesNotFit;
        };
        let Some(taken) = self.door.take(id) else {
            return Answered::NotWaiting;
        };
        let was_sent = (&taken.hook).write_all(line.as_bytes()).is_ok();
        let _ = taken.hook.shutdown(Shutdown::Both);
        if was_sent {
            Answered::Sent
        } else {
            Answered::NotWaiting
        }
    }

    /// The person goes on in the terminal, where Claude Code takes the answer and leaves the hook
    /// waiting: nothing here could tell that it was given.
    pub(crate) fn leave_to_the_terminal(&self) {
        let left = std::mem::take(&mut self.door.held().waiting);
        close(&left);
    }
}

impl Drop for AskDoor {
    fn drop(&mut self) {
        let left = {
            let mut held = self.door.held();
            held.is_over = true;
            std::mem::take(&mut held.waiting)
        };
        close(&left);
        // Wakes the thread that listens, which then sees that it is over.
        let _ = UnixStream::connect(&self.socket);
    }
}

fn close(left: &[Waiting]) {
    for waiting in left {
        let _ = waiting.hook.shutdown(Shutdown::Both);
    }
}

fn listen(door: &Arc<Door>, listener: &UnixListener) {
    for hook in listener.incoming() {
        {
            // As where every file number of Atlas is taken: the same failure would come at once again.
            if hook.is_err() {
                thread::sleep(AFTER_A_FAILURE);
            }
            let mut held = door.held();
            if held.is_over {
                return;
            }
            if held.connected >= MOST_ASKS {
                continue;
            }
            held.connected += 1;
        }
        let answers = Arc::clone(door);
        let hears = thread::Builder::new()
            .name("agent ask".into())
            .spawn(move || {
                if let Ok(hook) = hook {
                    answers.hear(&hook);
                }
                answers.held().connected -= 1;
            });
        if hears.is_err() {
            door.held().connected -= 1;
        }
    }
}

#[cfg(test)]
mod tests;
