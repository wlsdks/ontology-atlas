//! The one question that nobody is asked: whether a run whose every command asks may look around in its own
//! folder.

use std::net::Shutdown;
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::time::{Duration, Instant};

use agent_talk::{ItemKey, SaidAt};
use uuid::Uuid;

use super::{Listening, write_by};
use crate::talk::report::Request;
use crate::talk::request::lets_go_once;

/// The hook reads as it waits, so its answer is taken at once. Every terminal waits for this.
const TAKEN_BY: Duration = Duration::from_millis(500);
/// What a command is given beside itself that changes nothing of what it may do.
const HARMLESS_FIELDS: [&str; 3] = ["command", "description", "timeout"];

impl Listening {
    /// Whether the rule of the run answered. What it does not know for certain is asked as ever, and so is a
    /// question that a helper asks: its hook waits for nobody.
    pub(super) fn answers_a_lookup(
        &mut self,
        at: SaidAt,
        request: &Request,
        connection: &UnixStream,
    ) -> bool {
        let asked = self.lets_go.as_ref().zip(plain_command(request));
        if !asked.is_some_and(|(lets_go, (command, folder))| lets_go(command, folder)) {
            return false;
        }
        let line = lets_go_once();
        if write_by(Instant::now() + TAKEN_BY, connection, line.as_bytes()).is_none() {
            return false;
        }
        let _ = connection.shutdown(Shutdown::Both);
        let id = ItemKey::new(Uuid::new_v4().to_string());
        self.runner.let_go_by_rule(at, id, request);
        true
    }
}

/// The command and the folder the agent names with it, which it may have moved to since it was started.
fn plain_command(request: &Request) -> Option<(&str, &Path)> {
    let mut fields = request.tool_input.keys();
    let is_plain = request.tool_name == "Bash"
        && request.by.agent_id.is_none()
        && fields.all(|name| HARMLESS_FIELDS.contains(&name.as_str()));
    let command = request.tool_input.get("command")?.as_str()?;
    let folder = Path::new(request.cwd.as_deref()?);
    (is_plain && folder.is_absolute()).then_some((command, folder))
}
