use std::io;
use std::path::Path;
use std::sync::Arc;

use machine_calls::process_key::ProcessKey;

#[cfg(not(target_os = "macos"))]
use crate::nowhere::{Folders, Served};
#[cfg(target_os = "macos")]
use crate::on_macos::{Folders, Served};
use crate::{AllowedCall, AnswersTurn, Reach, Turn};

/// Opens a door for each agent process.
#[derive(Clone, Debug, Default)]
pub struct Door(Folders);

impl Door {
    pub fn open(&self, tools: Arc<dyn AnswersTurn>) -> io::Result<OpenDoor> {
        Served::begin(&self.0, tools).map(OpenDoor)
    }

    /// Removes the sockets of an Atlas that ended without closing its doors.
    pub fn clear_what_a_crash_left() {
        Folders::clear_left(&std::env::temp_dir());
    }
}

/// Closed on drop, which ends its turn.
#[derive(Debug)]
pub struct OpenDoor(Served);

impl OpenDoor {
    pub fn socket(&self) -> &Path {
        self.0.socket()
    }

    /// The agent, whose own processes alone may come in.
    pub fn belongs_to(&self, root: ProcessKey) {
        self.0.belongs_to(root);
    }

    /// Ends the turn before it, and returns once the desk knows both.
    pub fn turn_begins(&self, turn: Turn) {
        self.0.turn_begins(turn);
    }

    /// Lets this very call through once, in the turn that is open and that asks for each.
    pub fn allow_once(&self, allowed: AllowedCall) {
        self.0.allow_once(allowed);
    }

    /// Holds the rest of the open turn to `may` where that is the stricter. No turn goes further than it did.
    pub fn narrows(&self, may: Reach) {
        self.0.narrows(may);
    }

    pub fn turn_over(&self) {
        self.0.turn_over();
    }
}
