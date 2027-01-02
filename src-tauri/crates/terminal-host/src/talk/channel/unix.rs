use std::io::{self, Read as _, Write as _};
use std::os::fd::AsFd as _;
pub(in crate::talk) use std::os::unix::net::{UnixListener as Listener, UnixStream as Connection};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use rustix::event::{PollFd, PollFlags, Timespec, poll};

use crate::talk::hook::SOCKET;

/// Has the one thread that hears look again.
pub(in crate::talk) struct Wakes {
    /// A byte into it wakes the thread.
    wake: Connection,
    woken: Connection,
}

impl Wakes {
    pub(in crate::talk) fn new() -> io::Result<Self> {
        let (wake, woken) = Connection::pair()?;
        wake.set_nonblocking(true)?;
        woken.set_nonblocking(true)?;
        Ok(Self { wake, woken })
    }

    pub(in crate::talk) fn wake(&self) {
        // Full, it wakes the thread as well.
        let _ = (&self.wake).write(&[0]);
    }

    /// Whatever wakes the thread from now on is news.
    pub(in crate::talk) fn is_awake(&self, room: &mut [u8]) {
        let _ = (&self.woken).read(room);
    }

    /// Until it is woken, something comes from `sources`, or `limit` is over.
    pub(in crate::talk) fn wait(
        &self,
        Sources(mut sources): Sources<'_>,
        limit: Option<Duration>,
    ) -> io::Result<()> {
        let limit = limit.and_then(|limit| Timespec::try_from(limit).ok());
        sources.push(PollFd::new(&self.woken, PollFlags::IN));
        poll(&mut sources, limit.as_ref())?;
        Ok(())
    }
}

/// What a wait listens at.
#[derive(Default)]
pub(in crate::talk) struct Sources<'a>(Vec<PollFd<'a>>);

impl<'a> Sources<'a> {
    pub(in crate::talk) fn listener(&mut self, listener: &'a Listener) {
        self.0.push(PollFd::new(listener, PollFlags::IN));
    }

    pub(in crate::talk) fn connection(&mut self, hook: &'a Connection) {
        let hook = PollFd::from_borrowed_fd(hook.as_fd(), PollFlags::IN);
        self.0.push(hook);
    }
}

/// What it hears stands among the [`Sources`], so nothing has to be woken for it.
pub(in crate::talk) fn listen_in(
    folder: &Path,
    _wake: Arc<dyn Fn() + Send + Sync>,
) -> io::Result<Listener> {
    let socket = folder.join(SOCKET);
    // One that an Atlas before this left, which nobody hears any more.
    let _ = std::fs::remove_file(&socket);
    let listener = Listener::bind(socket)?;
    listener.set_nonblocking(true)?;
    Ok(listener)
}

pub(in crate::talk) fn accept(listener: &Listener) -> io::Result<Connection> {
    let (connection, _) = listener.accept()?;
    connection.set_nonblocking(true)?;
    Ok(connection)
}

/// Until one of them says something, or `limit` is over.
pub(in crate::talk) fn rest<'a>(
    hooks: impl Iterator<Item = &'a Connection>,
    limit: Duration,
) -> io::Result<()> {
    let mut sources = Sources::default();
    hooks.for_each(|hook| sources.connection(hook));
    poll(&mut sources.0, Timespec::try_from(limit).ok().as_ref())?;
    Ok(())
}

/// Writes all of `line`, or none of it counts: a hook prints a whole line alone.
pub(in crate::talk) fn write_by(until: Instant, mut hook: &Connection, line: &[u8]) -> Option<()> {
    let mut rest = line;
    while !rest.is_empty() {
        match hook.write(rest) {
            Ok(0) => return None,
            Ok(taken) => rest = rest.get(taken..)?,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                has_room(hook, until)?;
            }
            Err(_) => return None,
        }
    }
    Some(())
}

/// None once it is `until`.
fn has_room(hook: &Connection, until: Instant) -> Option<()> {
    let left = until.checked_duration_since(Instant::now())?;
    let left = Timespec::try_from(left).ok()?;
    let _ = poll(&mut [PollFd::new(hook, PollFlags::OUT)], Some(&left));
    Some(())
}
