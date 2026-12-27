//! What the hooks of a terminal look at before they let a tool go: a file of the terminal's own folder, which is
//! there as long as a limit holds.

use std::fs;
use std::io;
use std::path::Path;

use agent_talk::TurnLimit;

use super::{Door, HookDoor, locked};
use crate::own_folder::options_of_an_own_file;
use crate::sending::HeldFrom;
use crate::talk::hook::LIMIT;

impl HookDoor {
    /// Holds the conversation to `limit` from here on, in the place of the one before. `None` where nothing does.
    pub(crate) fn hold(&self, limit: TurnLimit) -> Option<HeldFrom> {
        let mut door = locked(&self.door);
        let held_from = door.limits.hold(limit);
        let is_marked = door.end.is_none() && door.mark_limits(&self.folder).is_ok();
        is_marked.then_some(held_from)
    }
}

impl Door {
    /// After each change of what the agent is held to.
    pub(super) fn mark_limits(&mut self, folder: &Path) -> io::Result<()> {
        self.turns.is_held_to(self.limits.now());
        let holds = self.limits.may_hold();
        if self.is_marked != Some(holds) {
            mark(folder, holds)?;
            self.is_marked = Some(holds);
        }
        Ok(())
    }
}

fn mark(folder: &Path, holds: bool) -> io::Result<()> {
    let file = folder.join(LIMIT);
    if !holds {
        return match fs::remove_file(&file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        };
    }
    let mut options = options_of_an_own_file();
    options.write(true).create(true).truncate(false);
    options.open(file).map(|_| ())
}
