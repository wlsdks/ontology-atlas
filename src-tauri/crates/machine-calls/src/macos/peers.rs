//! Whether the process at the other end of a local socket was started by one, or started this one.

use std::os::fd::AsFd as _;
use std::os::unix::net::UnixStream;

use crate::macos::peer_token::{AuditToken, peer_token};
use crate::macos::processes::{own_uid, record_of};
use crate::process_key::ProcessKey;

unsafe extern "C" {
    fn proc_pidpath_audittoken(
        token: *mut AuditToken,
        path: *mut libc::c_void,
        size: u32,
    ) -> libc::c_int;
}

/// An agent starts a tool server at most a few programs below its own.
const LONGEST_CHAIN: usize = 32;

/// The process at the other end, whichever end that is.
pub struct Peer(AuditToken);

impl Peer {
    /// `None` once it is gone.
    pub fn of(socket: &UnixStream) -> Option<Self> {
        peer_token(socket.as_fd()).map(Self)
    }

    /// Whether this process still runs, for this user, and `root` started it, itself or through others that
    /// all still run for this user. What was found is looked at a second time, for a number passes to
    /// another process once its own has ended.
    pub fn descends_from(&self, root: ProcessKey) -> bool {
        self.stands_with(|| chain(self.0.pid(), |key| key == root))
    }

    /// The other way round: whether this process still runs, for this user, and started the one that asks,
    /// itself or through others that all still run for this user.
    pub fn started_this_one(&self) -> bool {
        self.stands_with(|| chain(std::process::id(), |key| key.pid() == self.0.pid()))
    }

    /// Whether what is found holds before and after this process is seen to run, so its number was its own.
    fn stands_with(&self, found: impl Fn() -> Option<Vec<ProcessKey>>) -> bool {
        let first = found();
        first.is_some() && self.is_running() && found() == first
    }

    /// The kernel answers only while the very process of the token runs.
    fn is_running(&self) -> bool {
        let mut token = self.0;
        let mut path = [0_u8; 4 * 1024];
        let size = u32::try_from(path.len()).unwrap_or_default();
        // SAFETY: the token is a copy of its own, and the buffer holds `size` bytes.
        let written =
            unsafe { proc_pidpath_audittoken(&raw mut token, path.as_mut_ptr().cast(), size) };
        written > 0
    }
}

/// The process `pid` and those above it, up to the one that `is_end`.
fn chain(mut pid: u32, is_end: impl Fn(ProcessKey) -> bool) -> Option<Vec<ProcessKey>> {
    let mut chain = Vec::new();
    while chain.len() < LONGEST_CHAIN {
        let record = record_of(pid, own_uid())?;
        chain.push(record.key);
        if is_end(record.key) {
            return Some(chain);
        }
        pid = record.parent;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use std::path::Path;
    use std::process::{Child, Command, Stdio};

    struct Ended(Child);

    impl Ended {
        fn key(&self) -> ProcessKey {
            ProcessKey::of_child(&self.0).expect("a child of this test")
        }
    }

    impl Drop for Ended {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    /// A shell that starts the program which connects, and waits for it.
    fn connects_below_a_shell(socket: &Path) -> Ended {
        let mut shell = Command::new("/bin/sh");
        shell
            .args(["-c", "/usr/bin/nc -U \"$0\"; true"])
            .arg(socket)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        Ended(shell.spawn().expect("a shell"))
    }

    #[test]
    fn a_process_is_known_by_what_started_it_and_by_nothing_beside_it() {
        let folder = tempfile::tempdir().expect("a folder");
        let socket = folder.path().join("s");
        let listener = UnixListener::bind(&socket).expect("a socket");

        let shell = connects_below_a_shell(&socket);
        let (stream, _) = listener.accept().expect("its program connects");
        let below = Peer::of(&stream).expect("a peer");
        assert!(below.descends_from(shell.key()));

        let beside = connects_below_a_shell(&socket);
        assert!(!below.descends_from(beside.key()));
        listener.accept().expect("the one beside connects");
        let _own = UnixStream::connect(&socket).expect("this test connects");
        let (stream, _) = listener.accept().expect("this test connects");
        let above = Peer::of(&stream).expect("a peer");
        assert!(!above.descends_from(shell.key()));
        assert!(!below.started_this_one(), "this test started it");
        assert!(above.started_this_one(), "the test at both ends");

        let root = shell.key();
        drop(shell);
        assert!(!below.descends_from(root), "what started it is gone");
    }
}
