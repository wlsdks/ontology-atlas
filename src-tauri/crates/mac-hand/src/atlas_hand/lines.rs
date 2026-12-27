use std::io::{self, Read as _};
use std::os::unix::net::UnixStream;

use hand_rules::wire::HelperLine;

/// A look of a large app is some hundred thousand bytes. One without an end would fill the memory.
const LONGEST_LINE: usize = 16 * 1024 * 1024;
const READ_AT_ONCE: usize = 64 * 1024;

/// Whether what was just read came from the program that was let in, and from none it shares the socket
/// with.
pub(crate) trait Vouches: Send {
    fn sent_this(&self, socket: &UnixStream) -> bool;
}

/// The lines a helper sends.
pub(crate) struct Lines {
    pub(crate) socket: UnixStream,
    peer: Box<dyn Vouches>,
    held: Vec<u8>,
}

impl Lines {
    pub(crate) fn of(socket: UnixStream, peer: Box<dyn Vouches>) -> Self {
        Self {
            socket,
            peer,
            held: Vec::new(),
        }
    }

    /// `None` once the talk is over: it closed, or somebody else wrote, or a line is none of the helper's.
    pub(crate) fn next(&mut self) -> Option<HelperLine> {
        self.read_line().ok().flatten()
    }

    fn read_line(&mut self) -> io::Result<Option<HelperLine>> {
        let mut looked = 0;
        loop {
            let fresh = self.held.get(looked..).unwrap_or_default();
            if let Some(end) = fresh.iter().position(|byte| *byte == b'\n') {
                let line: Vec<u8> = self.held.drain(..=looked + end).collect();
                return Ok(Some(serde_json::from_slice(&line)?));
            }
            looked = self.held.len();
            let mut read = vec![0; READ_AT_ONCE];
            let count = self.socket.read(&mut read)?;
            if count == 0 || looked > LONGEST_LINE || !self.peer.sent_this(&self.socket) {
                return Ok(None);
            }
            self.held
                .extend_from_slice(read.get(..count).unwrap_or_default());
        }
    }
}
