//! One talk between an Atlas and the holder: who is at the other end, and by when it is over, however slowly the
//! other side says its words.

use std::io::{self, Read, Write};
use std::os::unix::net::UnixStream;
use std::time::{Duration, Instant};

/// Who this program is, by which it knows the other one. On a Mac that is its signature; elsewhere, and in a build
/// without a certificate, nobody is known, and the folder of the socket alone keeps others out.
pub(crate) struct Own {
    #[cfg(target_os = "macos")]
    signature: Option<machine_calls::signed_by::OwnSignature>,
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum Other {
    Atlas,
    Holder,
}

impl Own {
    pub(crate) fn read() -> Self {
        Self {
            #[cfg(target_os = "macos")]
            signature: machine_calls::signed_by::OwnSignature::read(),
        }
    }

    /// # Errors
    /// [`io::ErrorKind::PermissionDenied`] where it is somebody else.
    #[cfg(target_os = "macos")]
    fn knows(&self, socket: &UnixStream, other: Other) -> io::Result<Known> {
        use machine_calls::signed_by::Side;
        let denied = || io::Error::from(io::ErrorKind::PermissionDenied);
        let own = self.signature.as_ref().ok_or_else(denied)?;
        if !own.has_a_certificate() {
            return Ok(Known { peer: None });
        }
        let side = match other {
            Other::Atlas => Side::Atlas,
            Other::Holder => Side::Holder,
        };
        let peer = own.knows(socket, side).map_err(|_| denied())?;
        Ok(Known { peer: Some(peer) })
    }

    #[cfg(not(target_os = "macos"))]
    #[expect(
        clippy::unused_self,
        clippy::unnecessary_wraps,
        reason = "as on a Mac, where there are signatures"
    )]
    const fn knows(&self, _: &UnixStream, _: Other) -> io::Result<Known> {
        Ok(Known {})
    }
}

struct Known {
    /// `None` where this program has no certificate.
    #[cfg(target_os = "macos")]
    peer: Option<machine_calls::signed_by::SignedPeer>,
}

impl Known {
    #[cfg(target_os = "macos")]
    fn sent_this(&self, socket: &UnixStream) -> bool {
        (self.peer.as_ref()).is_none_or(|peer| peer.sent_this(socket))
    }

    #[cfg(not(target_os = "macos"))]
    #[expect(
        clippy::unused_self,
        reason = "as on a Mac, where there are signatures"
    )]
    const fn sent_this(&self, _: &UnixStream) -> bool {
        true
    }
}

pub(crate) struct Talk {
    pub(crate) socket: UnixStream,
    over_at: Instant,
    /// `None` while anybody may be there.
    known: Option<Known>,
}

impl Talk {
    pub(crate) fn within(socket: UnixStream, limit: Duration) -> Self {
        Self {
            socket,
            over_at: Instant::now() + limit,
            known: None,
        }
    }

    /// What is heard from here on is `other`'s, or an error. What it said before may be anybody's, so it has to
    /// say again something it is told only now.
    pub(crate) fn is_with(&mut self, other: Other, own: &Own) -> io::Result<()> {
        self.known = Some(own.knows(&self.socket, other)?);
        Ok(())
    }

    pub(crate) fn goes_on_for(&mut self, limit: Duration) {
        self.over_at = Instant::now() + limit;
    }

    fn has_left(&self) -> io::Result<Duration> {
        let left = self.over_at.checked_duration_since(Instant::now());
        left.filter(|left| !left.is_zero())
            .ok_or_else(|| io::ErrorKind::TimedOut.into())
    }

    /// Before each read. macOS refuses a limit on a socket whose other end is gone, and a read of that one ends
    /// at once.
    pub(crate) fn may_wait_to_read(&self) -> io::Result<()> {
        let _ = self.socket.set_read_timeout(Some(self.has_left()?));
        Ok(())
    }

    pub(crate) fn may_wait_to_write(&self) -> io::Result<()> {
        let _ = self.socket.set_write_timeout(Some(self.has_left()?));
        Ok(())
    }

    /// After each read.
    pub(crate) fn heard_the_one_it_knows(&self) -> io::Result<()> {
        let known = self.known.as_ref();
        let is_its = known.is_none_or(|known| known.sent_this(&self.socket));
        is_its
            .then_some(())
            .ok_or_else(|| io::ErrorKind::PermissionDenied.into())
    }
}

impl Read for &Talk {
    fn read(&mut self, into: &mut [u8]) -> io::Result<usize> {
        self.may_wait_to_read()?;
        let read = (&self.socket).read(into)?;
        // What had said all may be gone, and then nobody is named any more.
        if read > 0 {
            self.heard_the_one_it_knows()?;
        }
        Ok(read)
    }
}

impl Write for &Talk {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.may_wait_to_write()?;
        (&self.socket).write(bytes)
    }

    fn flush(&mut self) -> io::Result<()> {
        (&self.socket).flush()
    }
}
