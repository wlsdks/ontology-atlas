//! A door as macOS keeps it: a socket in a folder of its own, and a thread that serves whoever may come in.

mod folder;
mod protocol;
mod serving;
#[cfg(test)]
mod tests;
mod turns;

use std::fmt;
use std::io;
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;

use machine_calls::process_key::ProcessKey;

use crate::{AllowedCall, AnswersTurn, Reach, Turn};
use folder::Folder;
pub(crate) use folder::Folders;
use serving::{Connected, Serving, listen};
use turns::Turns;

pub(crate) struct Served {
    socket: PathBuf,
    turns: Arc<Turns>,
    connected: Arc<Connected>,
    /// The thread waits at its other end.
    _until: UnixStream,
    /// Last: the socket is gone before its folder goes.
    _folder: Arc<Folder>,
}

impl Served {
    pub(crate) fn begin(folders: &Folders, desk: Arc<dyn AnswersTurn>) -> io::Result<Self> {
        let folder = folders.folder()?;
        let socket = folder.next_socket();
        let listener = listen(&socket)?;
        let (until, ends) = UnixStream::pair()?;
        let turns = Arc::new(Turns::new(desk));
        let connected = Arc::<Connected>::default();
        let serving = Serving {
            socket: socket.clone(),
            turns: Arc::clone(&turns),
            until: ends,
            connected: Arc::clone(&connected),
        };
        let served = Self {
            socket,
            turns,
            connected,
            _until: until,
            _folder: folder,
        };
        thread::Builder::new()
            .name("atlas-door".to_owned())
            .spawn(move || serving.run(listener))?;
        Ok(served)
    }

    pub(crate) fn socket(&self) -> &Path {
        &self.socket
    }

    pub(crate) fn belongs_to(&self, root: ProcessKey) {
        self.turns.belongs_to(root);
    }

    pub(crate) fn turn_begins(&self, turn: Turn) {
        self.turns.begins(turn);
    }

    pub(crate) fn allow_once(&self, allowed: AllowedCall) {
        self.turns.allow_once(allowed);
    }

    pub(crate) fn narrows(&self, may: Reach) {
        self.turns.narrows(may);
    }

    pub(crate) fn turn_over(&self) {
        self.turns.over();
    }
}

impl Drop for Served {
    fn drop(&mut self) {
        self.turns.close();
        self.connected.hang_up();
        let _ = std::fs::remove_file(&self.socket);
    }
}

impl fmt::Debug for Served {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Served")
            .field("socket", &self.socket)
            .finish_non_exhaustive()
    }
}
