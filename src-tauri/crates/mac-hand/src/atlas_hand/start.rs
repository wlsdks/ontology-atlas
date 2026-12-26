//! Starting the bundle's own helper. LaunchServices starts it, so that macOS holds it answerable for itself
//! and its permission is not Atlas's; Atlas then knows it by its certificate.

use std::fs::Permissions;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::PathBuf;
use std::thread;
use std::time::{Duration, Instant};

use machine_calls::macos::processes::answerable_for;
use machine_calls::signed_by::{Side, SignedPeer};

use super::lines::Vouches;
use super::seat::{Program, SAYS_HELLO_WITHIN, Started, Starts};
use crate::system_calls::opening::{Opened, open_for_atlas_alone};

const BUNDLED: &str = "../Helpers/Atlas Hand.app";

pub(crate) struct Bundled;

impl Starts for Bundled {
    fn start(&self) -> Option<Started> {
        let app = bundled()?;
        let door = OneUse::open().ok()?;
        let mut opened = open_for_atlas_alone(&app, door.socket.to_str()?)?;
        let socket = door.first(|socket| {
            let peer = SignedPeer::of(socket, Side::Hand).ok()?;
            let is_the_one =
                Some(peer.pid()) == opened.pid() && answerable_for(peer.pid()) == Some(peer.pid());
            is_the_one.then_some(peer)
        });
        let Some((socket, peer)) = socket else {
            Program::end_now(&mut opened);
            return None;
        };
        Some(Started {
            socket,
            peer: Box::new(peer),
            program: Box::new(opened),
        })
    }
}

fn bundled() -> Option<PathBuf> {
    let own = std::env::current_exe().ok()?;
    let app = confined_files::real_path(&own.parent()?.join(BUNDLED)).ok()?;
    app.is_dir().then_some(app)
}

impl Vouches for SignedPeer {
    fn sent_this(&self, socket: &UnixStream) -> bool {
        Self::sent_this(self, socket)
    }
}

impl Program for Opened {
    fn has_ended(&mut self) -> bool {
        Self::has_ended(self)
    }

    fn end_now(&mut self) {
        Self::end_now(self);
    }
}

/// A socket one program connects to; its folder goes with it.
pub(super) struct OneUse {
    pub(super) socket: PathBuf,
    listener: UnixListener,
    _folder: tempfile::TempDir,
}

impl OneUse {
    pub(super) fn open() -> io::Result<Self> {
        let folder = tempfile::Builder::new()
            .prefix("atlas-hand-")
            .permissions(Permissions::from_mode(0o700))
            .tempdir()?;
        let socket = folder.path().join("s");
        let listener = UnixListener::bind(&socket)?;
        listener.set_nonblocking(true)?;
        Ok(Self {
            socket,
            listener,
            _folder: folder,
        })
    }

    /// The first that `lets_in`; whoever else connects is dropped.
    pub(super) fn first<Peer>(
        self,
        mut lets_in: impl FnMut(&UnixStream) -> Option<Peer>,
    ) -> Option<(UnixStream, Peer)> {
        const LOOKS_EVERY: Duration = Duration::from_millis(20);
        let until = Instant::now() + SAYS_HELLO_WITHIN;
        while Instant::now() < until {
            match self.listener.accept() {
                Ok((socket, _)) => {
                    socket.set_nonblocking(false).ok()?;
                    if let Some(peer) = lets_in(&socket) {
                        return Some((socket, peer));
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                    thread::sleep(LOOKS_EVERY);
                }
                Err(_) => return None,
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_stranger_that_connects_first_does_not_take_the_place_of_the_helper() {
        let door = OneUse::open().expect("a door");
        let folder = door.socket.parent().map(PathBuf::from).expect("its folder");
        let mode = std::fs::metadata(&folder)
            .expect("it is there")
            .permissions();
        assert_eq!(mode.mode() & 0o777, 0o700);
        let _both = [&door.socket; 2].map(|at| UnixStream::connect(at).expect("it connects"));
        let mut came = 0;
        let (_, second) = door
            .first(|_| {
                came += 1;
                (came == 2).then_some(came)
            })
            .expect("the second is let in");
        assert_eq!(second, 2);
        assert!(!folder.exists(), "nobody else can connect");
    }

    /// The stand-in is a plain child with the socket as its one argument.
    #[test]
    fn a_program_that_never_connects_is_no_helper() {
        assert!(
            super::super::stand_in::StandIn("/nowhere/at/all")
                .start()
                .is_none()
        );
    }
}
