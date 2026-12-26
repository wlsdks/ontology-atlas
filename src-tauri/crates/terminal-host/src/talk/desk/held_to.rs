//! What the hooks of a terminal look at before they let a tool go: a file of the terminal's own folder, which is
//! there as long as a limit holds.

use std::fs::{self, OpenOptions};
use std::io;
use std::os::unix::fs::OpenOptionsExt as _;
use std::path::Path;

use agent_talk::TurnLimit;

use super::{HookDoor, locked};
use crate::talk::hook::LIMIT;

impl HookDoor {
    /// Holds the conversation to `limit` from here on, in the place of the one before. Says whether it does.
    pub(crate) fn hold(&self, limit: TurnLimit) -> bool {
        let door = locked(&self.door);
        door.end.is_none() && mark(&self.folder, limit).is_ok()
    }
}

fn mark(folder: &Path, limit: TurnLimit) -> io::Result<()> {
    let file = folder.join(LIMIT);
    if limit == TurnLimit::Follows {
        return match fs::remove_file(&file) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        };
    }
    let mut options = OpenOptions::new();
    let nofollow = rustix::fs::OFlags::NOFOLLOW.bits().cast_signed();
    options.write(true).create(true).truncate(false).mode(0o600);
    options.custom_flags(nofollow).open(file).map(|_| ())
}
